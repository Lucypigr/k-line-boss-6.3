"""Bounded discrete search over typed M04 programs."""

from collections import Counter
from datetime import date
from math import isfinite, log, prod, tanh
from random import Random
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from packages.backtest.model import Frame, Spec
from packages.strategy.schema import Program, digest


class Strict(BaseModel, extra="forbid", allow_inf_nan=False):
    pass


class Market(Strict):
    symbol: str = Field(pattern=r"^[\p{L}0-9][\p{L}0-9.-]{0,39}$")
    source: str = Field(pattern=r"^[a-zA-Z0-9_-]{2,60}$")
    frame: Frame
    reference: str | None = Field(None, pattern=r"^[\p{L}0-9][\p{L}0-9.-]{0,39}$")


class Cost(Strict):
    maker: float = Field(5, ge=0, le=1000)
    taker: float = Field(10, ge=0, le=1000)
    slip: float = Field(2, ge=0, le=1000)
    spread: float = Field(2, ge=0, le=1000)


class Axis(Strict):
    path: str = Field(min_length=1, max_length=180)
    values: list[int | float | str] = Field(min_length=1, max_length=1000)
    family: str = "*"
    when: dict[str, int | float | str] = Field(default_factory=dict, max_length=4)


class Weights(Strict):
    total: float = 2
    drawdown: float = 2
    sharpe: float = 1
    sortino: float = 1
    factor: float = 1
    trades: float = 0.25
    turnover: float = 0.25
    costRatio: float = 1
    excess: float = 1


class Plan(Strict):
    hypothesis: str = Field(min_length=1, max_length=250)
    strategies: list[str] = Field(min_length=1, max_length=32)
    markets: list[Market] = Field(min_length=1, max_length=24)
    costs: list[Cost] = Field(
        default_factory=lambda: [Cost()], min_length=1, max_length=8
    )
    axes: list[Axis] = Field(default_factory=list, max_length=16)
    start: date
    validation: date
    holdout: date
    end: date
    method: Literal["grid", "random", "tpe"] = "grid"
    seed: int = Field(42, ge=0, le=2**32 - 1)
    trials: int = Field(100, ge=1, le=10000)
    seconds: int = Field(300, ge=1, le=86400)
    cores: int = Field(1, ge=1, le=8)
    ram: int = Field(1024, ge=256, le=32768)
    disk: int = Field(128, ge=8, le=1024)
    cash: float = Field(10000, gt=0, le=1e12)
    top: int = Field(5, ge=1, le=100)
    minimum: int = Field(3, ge=2, le=10000)
    weights: Weights = Field(default_factory=Weights)
    parent: int | None = Field(None, gt=0, le=2**63 - 1)
    cache: bool = True

    @model_validator(mode="after")
    def check(self):
        from packages.equity.rules import VENUES

        if (
            len(
                {
                    VENUES.get(m.source.split("-")[1])
                    if m.source.startswith("eq-")
                    else "CRYPTO"
                    for m in self.markets
                }
            )
            > 1
        ):
            raise ValueError("請按市場獨立研究，禁止跨幣別合併")
        if (
            not date(1970, 1, 1)
            <= self.start
            < self.validation
            < self.holdout
            <= self.end
        ):
            raise ValueError("需依序設定訓練、初驗、保留與結束日期")
        if self.ram < 256 * self.cores:
            raise ValueError("每個工作程序至少 256 MiB")
        values = self.weights.model_dump()
        if (
            not all(0 <= x <= 100 for x in values.values())
            or sum(x > 0 for x in values.values()) < 2
            or not (values["drawdown"] or values["turnover"] or values["costRatio"])
        ):
            raise ValueError("至少兩項非零目標，須包含風險或成本，權重限 0–100")
        if len(set(self.strategies)) != len(self.strategies):
            raise ValueError("重複策略")
        size = 0
        for key in self.strategies:
            seen = set()
            axes = [a for a in self.axes if a.family in (key, "*")]
            for a in axes:
                if a.path in seen or not set(a.when) <= seen:
                    raise ValueError("重複軸或條件未指向先前的參數")
                seen.add(a.path)
            size += prod(len(a.values) for a in axes)
        if size * len(self.markets) * len(self.costs) > 200000:
            raise ValueError("原始空間上限 200,000 組")
        return self


RISK = (
    "size",
    "stop",
    "take",
    "participation",
    "order",
    "offset",
    "ttl",
    "lot",
    "tick",
    "minimum",
    "policy",
)
LIMITS = ("cooldown", "maxHold", "perDay")


def paths(program):
    result = {k: [] for k in RISK}
    result.update({k: [k] for k in LIMITS})

    def visit(node, path):
        if "children" in node:
            for i, child in enumerate(node["children"]):
                visit(child, f"{path}.children.{i}")
            return
        for k in ["op", "consecutive", "high", "right"]:
            if node.get(k) is not None and not isinstance(node[k], dict):
                result[path + "." + k] = [path + "." + k]
        for side in ("left", "right"):
            t = node[side]
            if not isinstance(t, dict):
                continue
            prefix = f"{path}.{side}."
            for k in ("lag", "window", "scale", "frame"):
                result[prefix + k] = [prefix + k]
            for k in t["params"]:
                name = prefix + "params." + k
                result[name] = [name]
                result.setdefault(f"{t['key']}.{side}.{k}", []).append(name)

    for k in ("entry", "exit", "filters"):
        if program.get(k):
            visit(program[k], k)
    return result


def validate_axes(plan, bases):
    for a in plan.axes:
        keys = plan.strategies if a.family == "*" else [a.family]
        if any(
            k not in bases or a.path not in paths(bases[k]["program"]) for k in keys
        ):
            raise ValueError("參數不屬於選取的策略：" + a.path)
    for k in plan.strategies:
        fields = paths(bases[k]["program"])
        targets = set()
        for a in plan.axes:
            if a.family not in ("*", k):
                continue
            for path in fields[a.path] or [a.path]:
                if path in targets:
                    raise ValueError("重疊的參數軸")
                targets.add(path)


def build(plan, base, draw):
    import copy
    from datetime import timedelta

    p = copy.deepcopy(base["program"])
    fields = paths(p)
    settings = base["settings"].copy()
    for key, value in draw["params"].items():
        if key in RISK:
            settings[key] = value
        else:
            for path in fields[key]:
                parent = p
                *parts, last = path.split(".")
                for part in parts:
                    parent = (
                        parent[int(part)] if isinstance(parent, list) else parent[part]
                    )
                parent[last] = value
    for key in ("SMA", "EMA"):
        if (
            draw["family"] == key
            and p["entry"]["left"]["params"]["n"] >= p["entry"]["right"]["params"]["n"]
        ):
            raise ValueError("快線須短於慢線")
    return Spec(
        **settings,
        **plan.markets[draw["market"]].model_dump(),
        **plan.costs[draw["cost"]].model_dump(),
        start=plan.start,
        end=plan.validation - timedelta(days=1),
        strategy="Rules",
        program=Program.model_validate(p),
        seed=plan.seed,
        cash=plan.cash,
        engine="vector",
    )


def fingerprint(s):
    obj = s.model_dump(mode="json")
    for k in ["name", "category"]:
        obj["program"].pop(k)
    if s.order == "market":
        obj.pop("offset")
    return digest(obj)


def score(metrics, plan):
    if metrics["trades"] < plan.minimum:
        return None, "完整交易不足"
    if any(
        metrics[k] is None or not isfinite(metrics[k])
        for k in plan.weights.model_dump()
    ):
        return None, "統計或基準無效"
    w = plan.weights.model_dump()
    scale = dict(
        total=4,
        drawdown=-4,
        sharpe=0.33,
        sortino=0.25,
        factor=0.5,
        trades=0.02,
        turnover=-0.02,
        costRatio=-10,
        excess=4,
    )
    return round(
        sum(
            w[k] * tanh((metrics[k] - (1 if k == "factor" else 0)) * v)
            for k, v in scale.items()
        )
        / sum(w.values()),
        12,
    ), ""


class Search:
    def __init__(self, plan):
        self.plan = plan
        self.groups = []
        # Interleave families and markets before advancing each grid.
        for family in plan.strategies:
            axes = [a for a in plan.axes if a.family in (family, "*")]
            for market in range(len(plan.markets)):
                for cost in range(len(plan.costs)):
                    self.groups.append(
                        (family, market, cost, axes, prod(len(a.values) for a in axes))
                    )
        self.pool = sorted(
            ((j, i) for j, g in enumerate(self.groups) for i in range(g[-1])),
            key=lambda pair: pair[1],
        )
        if plan.method != "grid":
            Random(plan.seed).shuffle(self.pool)
        self.remaining = dict.fromkeys(self.pool)

    def decode(self, index):
        j, num = index
        family, market, cost, axes, _ = self.groups[j]
        raw = {}
        for a in reversed(axes):
            num, r = divmod(num, len(a.values))
            raw[a.path] = a.values[r]
        params = {}
        for a in axes:
            if all(params.get(k) == v for k, v in a.when.items()):
                params[a.path] = raw[a.path]
        return dict(index=index, family=family, market=market, cost=cost, params=params)

    def ask(self, history, n):
        if not self.remaining:
            return []
        # Discrete TPE: product of categorical Parzen kernels with a uniform prior.
        good = (
            []
            if self.plan.method != "tpe"
            else sorted(
                ((v, d) for d, v in history if v is not None), key=lambda x: -x[0]
            )
        )
        if self.plan.method == "tpe" and len(good) >= 8:
            split = max(2, len(good) // 5)

            def fields(d):
                return {k: d[k] for k in ("family", "market", "cost")} | {
                    d["family"] + ":" + k: v for k, v in d["params"].items()
                }

            def density(group):
                return Counter((k, v) for _, d in group for k, v in fields(d).items())

            a, b = density(good[:split]), density(good[split:])
            totals = Counter()
            for k, _v in a.keys() | b.keys():
                totals[k] += 1
            na, nb = Counter(), Counter()
            for (k, _), count in a.items():
                na[k] += count
            for (k, _), count in b.items():
                nb[k] += count

            def ratio(idx):
                return sum(
                    log((a[k, v] + 1) / (na[k] + totals[k] + 1))
                    - log((b[k, v] + 1) / (nb[k] + totals[k] + 1))
                    for k, v in fields(self.decode(idx)).items()
                )

            keys = list(self.remaining)
            pool = Random(self.plan.seed + len(history)).sample(
                keys, min(len(keys), max(64, n))
            )
            chosen = sorted(pool, key=ratio, reverse=True)[:n]
        else:
            from itertools import islice

            chosen = list(islice(self.remaining, n))
        for idx in chosen:
            del self.remaining[idx]
        return list(map(self.decode, chosen))
