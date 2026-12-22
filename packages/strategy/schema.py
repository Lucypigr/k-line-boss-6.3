"""Closed, typed grammar. No dynamic property traversal or script evaluation."""

import hashlib
import json
from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator

from packages.data.quality import STEPS
from packages.indicators.registry import REGISTRY, validate
from packages.price_action.registry import META, Settings

Frame = Literal["1m", "5m", "15m", "1h", "4h", "1d"]
RAW = ("open", "high", "low", "close", "volume")
Number = Annotated[float, Field(ge=-1e12, le=1e12)]


class Strict(BaseModel, extra="forbid", strict=True, allow_inf_nan=False):
    pass


class Term(Strict):
    key: str
    output: str = "value"
    params: dict[str, int | float] = Field(default_factory=dict, max_length=8)
    frame: Frame | None = None
    lag: int = Field(0, ge=0, le=2000)
    window: int = Field(1, ge=1, le=500)
    roll: Literal["mean", "min", "max"] = "mean"
    scale: float = Field(1.0, ge=-10000, le=10000)

    @model_validator(mode="after")
    def checked(self):
        if self.key in RAW:
            if self.params or self.output != "value":
                raise ValueError("原始行情沒有額外參數或輸出")
        elif self.key == "Regime":
            from packages.advanced.regime import META as REGIME
            from packages.advanced.regime import Config

            self.params = Config.model_validate(self.params).model_dump()
            if self.output not in REGIME["outputs"]:
                raise ValueError("未知市場狀態")
        elif self.key == "PA":
            self.params = Settings.model_validate(self.params).model_dump()
            if self.output not in META["outputs"]:
                raise ValueError("價格行為欄位不存在")
        else:
            self.params = validate(self.key, self.params)
            for name, meta in REGISTRY[self.key]["params"].items():
                if not meta["integer"]:
                    self.params[name] = float(self.params[name])
            if self.output not in REGISTRY[self.key]["outputs"]:
                raise ValueError("指標欄位不存在")
        return self


class Predicate(Strict):
    op: Literal["gt", "lt", "ge", "le", "eq", "between", "up", "down"]
    left: Term
    right: Term | Number
    high: Number | None = None
    consecutive: int = Field(1, ge=1, le=500)

    @model_validator(mode="after")
    def bounds(self):
        if self.op == "between":
            if (
                isinstance(self.right, Term)
                or self.high is None
                or self.high < self.right
            ):
                raise ValueError("區間需要有序的上下界")
        elif self.high is not None:
            raise ValueError("僅區間可指定上界")
        return self


class Group(Strict):
    op: Literal["and", "or", "not"]
    children: list[Annotated["Group | Predicate", Field(discriminator="op")]] = Field(
        min_length=1, max_length=12
    )

    @model_validator(mode="after")
    def unary(self):
        if self.op == "not" and len(self.children) != 1:
            raise ValueError("NOT 只能有一個子條件")
        return self


Rule = Annotated[Predicate | Group, Field(discriminator="op")]


def walk(rule, depth=1):
    if depth > 6:
        raise ValueError("規則深度上限 6 層")
    yield rule
    if isinstance(rule, Group):
        for child in rule.children:
            yield from walk(child, depth + 1)


class Program(Strict):
    schemaVersion: Literal["1"] = "1"
    name: str = Field(
        min_length=1,
        max_length=56,
        pattern=r"^[\p{L}\p{N}][\p{L}\p{N} _./()（）%＋×·-]*$",
    )
    category: str = Field(min_length=1, max_length=24, pattern=r"^[\p{L}\p{N} _-]+$")
    entry: Rule
    exit: Rule
    filters: Rule | None = None
    cooldown: int = Field(0, ge=0, le=10000)
    maxHold: int = Field(0, ge=0, le=100000)
    perDay: int = Field(0, ge=0, le=1440)
    quoteBudget: bool = False

    def nodes(self):
        return [n for r in (self.entry, self.exit, self.filters) if r for n in walk(r)]

    def terms(self):
        return [
            t
            for n in self.nodes()
            if isinstance(n, Predicate)
            for t in (n.left, n.right)
            if isinstance(t, Term)
        ]

    @model_validator(mode="after")
    def limits(self):
        if len(self.nodes()) > 40 or len(self.terms()) > 40:
            raise ValueError("限 40 個節點及 40 個運算元")
        return self

    def check_market(self, frame, reference, symbol):
        for t in self.terms():
            if t.frame and STEPS[t.frame] < STEPS[frame]:
                raise ValueError("條件週期不得低於 K 線週期")
            if t.key in ("Beta", "Correlation") and (
                not reference or reference == symbol
            ):
                raise ValueError("Beta 與相關係數需要另一個同來源商品")


def digest(data):
    return hashlib.sha256(
        json.dumps(
            data,
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
            allow_nan=False,
        ).encode()
    ).hexdigest()


def label(t):
    if not isinstance(t, Term):
        return str(t)
    name = t.key + ("." + t.output if t.output != "value" else "")
    if t.params:
        name += "(" + ",".join(f"{k}={v}" for k, v in t.params.items()) + ")"
    if t.frame:
        name += f"@{t.frame}"
    if t.window > 1:
        name += f" {t.roll}({t.window})"
    if t.lag:
        name += f" 前{t.lag}根"
    if t.scale != 1:
        name += f" × {t.scale}"
    return name


def describe(rule):
    if isinstance(rule, Group):
        parts = list(map(describe, rule.children))
        return (
            "NOT (" + parts[0] + ")"
            if rule.op == "not"
            else "(" + (" " + rule.op.upper() + " ").join(parts) + ")"
        )
    op = dict(
        gt=">",
        lt="<",
        ge="≥",
        le="≤",
        eq="=",
        up="向上穿越",
        down="向下穿越",
        between="介於",
    )[rule.op]
    return (
        f"{label(rule.left)} {op} {label(rule.right)}"
        + (f" 至 {rule.high}" if rule.high is not None else "")
        + (f" 連續 {rule.consecutive} 根" if rule.consecutive > 1 else "")
    )


def identity(s):
    p = s.program
    rules = p.model_dump(exclude={"category", "name"})
    return dict(
        strategyHash=digest(s.model_dump(mode="json", exclude={"revision"})),
        ruleHash=digest(rules),
        description={
            k: describe(v)
            for k, v in [("進場", p.entry), ("出場", p.exit), ("過濾", p.filters)]
            if v
        },
    )
