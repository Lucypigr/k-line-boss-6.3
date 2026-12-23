"""Resolve server-owned strategy versions. Never accept client-supplied verdicts."""

import json

from packages.backtest.model import Spec, targets, validate_bars
from packages.data.quality import STEPS
from packages.strategy.evaluate import evaluate
from packages.strategy.registry import REGISTRY
from packages.strategy.schema import digest

from ..evidence import VERSION
from ..store import connect
from .venue import require


def choices(root):
    items = {k: (v["program"]["name"], None) for k, v in REGISTRY.items()}
    with connect(root) as db:
        for r in db.execute(
            "SELECT r.id,r.spec FROM revisions r JOIN library l ON l.id=r.book WHERE l.archived=0"
        ):
            s = Spec.model_validate_json(r["spec"])
            items[f"v{r['id']}"] = (s.program.name if s.program else s.strategy, s)
        for r in db.execute("""SELECT e.*,a.details FROM evidence e JOIN audit a ON a.job=e.id
        WHERE a.action='nominate' AND e.stage='final' AND e.state='模擬交易候選'"""):
            f = json.loads(r["locked"])
            if (
                f["engine"] == VERSION
                and digest(f) == r["hash"] == json.loads(r["details"])["hash"]
                and json.loads(r["result"])["reviews"]["final"]["state"]
                == "樣本外已驗證"
                and not json.loads(r["risks"])
            ):
                s = Spec.model_validate(f["group"][f["choice"]]["spec"])
                items[f"e{r['id']}"] = (
                    f"已提名 #{r['id']} · {s.program.name if s.program else s.strategy}",
                    s,
                )
    return items


def resolve(root, c):
    if not c.strategy:
        require(c.mode != "LIVE_AUTO", "自動實盤須選擇已提名的策略")
        return None
    require(c.mode != "LIVE_MANUAL", "人工實盤禁止策略代送")
    items = choices(root)
    require(c.strategy in items, "找不到可用的策略版本")
    _, s = items[c.strategy]
    if s is None:
        s = Spec(
            symbol=c.symbol,
            frame=c.frame,
            source="binance",
            start="2020-01-01",
            end="2020-01-02",
            strategy="Rules",
            program=REGISTRY[c.strategy]["program"],
        )
    require(
        s.symbol == c.symbol and s.source == "binance" and s.frame == c.frame,
        "請使用原策略 Binance 商品與週期",
    )
    require(
        not (
            s.reference
            or s.stop
            or s.take
            or s.signal_frame
            or s.order != "market"
            or (
                s.program
                and (s.program.quoteBudget or any(t.frame for t in s.program.terms()))
            )
        ),
        "暫限單週期、市價意圖、固定比例且無盤中保護單的策略",
    )
    if c.mode == "LIVE_AUTO":
        require(
            c.strategy.startswith("e") and c.strategy[1:].isdigit(),
            "需要 M07 正式通過並提名的策略",
        )
    return s


def decision(data, s):
    validate_bars(data, STEPS[s.frame])
    if s.program:
        signals, explain = evaluate(data, s)
        result = {"orders": [], "fills": []}
        explain(result, data.index[-1])
        require(result["diagnosis"]["valid"], "目前指標資料不足，停止策略")
        return int(signals[-1])
    require(max(s.slow, s.period) + 1 < len(data), "策略暖機資料不足")
    return int(targets(data, s)[-1])
