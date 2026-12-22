"""Causal rule evaluation. NA remains unknown through logical negation."""

import numpy as np
import pandas as pd

from packages.data.quality import STEPS
from packages.indicators.pipeline import FrameCache, align, feature, resample

from .schema import RAW, Group, Term, describe


def evaluate(data, s, benchmark=None, sink=None, shared=None, version="primary"):
    if "eq" in data.attrs:
        from packages.equity.store import clock, contiguous, reference_frame, translate

        x = contiguous(data)
        out, detail = evaluate(
            x,
            s,
            reference_frame(data, benchmark) if benchmark is not None else None,
            (lambda row: sink(translate(data, row))) if sink else None,
            shared,
            version,
        )

        def explain_stock(result, start):
            detail(result, x.index[data.index.searchsorted(start)])
            for order in result["orders"]:
                if order["confirmed_at"]:
                    order["confirmed_at"] = clock(data, order["confirmed_at"], True)

        return out, explain_stock
    p = s.program
    step = STEPS[s.frame]
    length = len(data)
    cost = sum(
        1 + (t.params.get("n", 1) if t.key in ("WMA", "HMA", "VolPercentile") else 0)
        for t in p.terms()
    )
    if length * (len(p.nodes()) + len(p.terms())) > 8000000 or length * cost > 70000000:
        raise ValueError("規則運算量超過上限，請減少條件、歷史期間或視窗")
    cache = shared if shared is not None else FrameCache()
    ix = data.index.to_numpy() + step
    traces = []
    values = {}
    patterns = {}
    configs = {
        (t.frame or s.frame, tuple(t.params.items()))
        for t in p.terms()
        if t.key == "PA"
    }
    configs.update(
        ("Regime", t.frame, tuple(t.params.items()))
        for t in p.terms()
        if t.key == "Regime"
    )
    if length * len(configs) > 500000:
        raise ValueError("價格行為或狀態運算量過大，請縮短期間或減少參數組合")

    def read(t):
        if not isinstance(t, Term):
            return pd.Series(t, index=data.index)
        key = t.model_dump_json()
        if key in values:
            return values[key]
        seconds = STEPS[t.frame or s.frame]
        if t.key in RAW:
            native = resample(data, step, seconds)[t.key].copy()
            native.index = native.index + seconds
        elif t.key == "Regime":
            from packages.advanced.regime import classify

            key_rg = ("Regime", 1, version, seconds, tuple(t.params.items()))
            native = cache.get(
                key_rg,
                lambda: classify(resample(data, step, seconds), seconds, t.params),
            )[0][t.output]
        elif t.key == "PA":
            from packages.price_action.engine import analyze

            key_pa = (seconds, tuple(t.params.items()))
            if key_pa not in patterns:
                from packages.price_action.registry import VERSION as PA_VERSION

                outputs = sorted(
                    {
                        operand.output
                        for operand in p.terms()
                        if operand.key == "PA"
                        and (operand.frame or s.frame) == (t.frame or s.frame)
                        and operand.params == t.params
                    }
                )

                def compute():
                    return analyze(
                        resample(data, step, seconds),
                        seconds,
                        t.params,
                        market=f"{s.source}/{s.symbol}",
                        sink=sink,
                        outputs=outputs,
                    )

                if shared is None or sink is not None:
                    patterns[key_pa] = compute()
                else:
                    patterns[key_pa] = cache.get(
                        ("PA", PA_VERSION, version, key_pa, tuple(outputs)), compute
                    )[0]
            native = patterns[key_pa][t.output]
        else:
            native = feature(
                data,
                version,
                step,
                t.key,
                t.params,
                seconds,
                cache,
                benchmark,
                version,
            )[0][t.output]
        if t.window > 1:
            rolling = native.rolling(t.window)
            continuous = (
                native.index.to_series().diff(t.window - 1) == (t.window - 1) * seconds
            )
            native = {"mean": rolling.mean, "min": rolling.min, "max": rolling.max}[
                t.roll
            ]().where(continuous)
        native = native.copy()
        native.index = native.index + seconds * t.lag
        result = align(native, ix, seconds).set_axis(data.index) * t.scale
        values[key] = result
        return result

    def check(rule, section):
        if isinstance(rule, Group):
            group = [check(n, section) for n in rule.children]
            out = group[0]
            if rule.op == "not":
                return ~out
            for child in group[1:]:
                out = out & child if rule.op == "and" else out | child
            return out
        a, b = read(rule.left), read(rule.right)
        valid = a.notna() & b.notna()
        if rule.op in ("up", "down"):
            valid &= valid.shift(1, fill_value=False)
            out = (
                (a > b) & (a.shift() <= b.shift())
                if rule.op == "up"
                else (a < b) & (a.shift() >= b.shift())
            )
        elif rule.op == "between":
            out = a.between(rule.right, rule.high)
        else:
            out = {"gt": a.gt, "ge": a.ge, "lt": a.lt, "le": a.le, "eq": a.eq}[rule.op](
                b
            )
        out = out.astype("boolean").where(valid)
        if rule.consecutive > 1:
            count = out.astype(float).rolling(rule.consecutive).sum()
            out = count.eq(rule.consecutive).astype("boolean").where(count.notna())
        traces.append(
            (
                section,
                describe(rule),
                a.to_numpy(),
                b.to_numpy(),
                out.to_numpy(dtype=float, na_value=np.nan),
            )
        )
        return out

    enter = check(p.entry, "進場")
    if p.filters:
        enter = enter & check(p.filters, "過濾")
    leave = check(p.exit, "出場")
    signals = np.select(
        [leave.fillna(False).to_numpy(bool), enter.fillna(False).to_numpy(bool)],
        [0, 1],
        default=-1,
    )

    def explain(result, start):
        offset = int(data.index.searchsorted(start))

        def val(v):
            return None if pd.isna(v) else float(v)

        if len(result["orders"]) * len(traces) > 250000:
            raise ValueError("訊號明細過多，請縮短回測期間")
        for order in result["orders"]:
            protective = order["kind"] in ("stop", "take", "timeout")
            pos = offset + order["bar"] - 1
            order["confirmed_at"] = (
                int(ix[pos]) if not protective or order["kind"] == "timeout" else None
            )
            order["trigger"] = dict(stop="停損", take="停利", timeout="持倉到期").get(
                order["kind"], "進場" if order["buy"] else "出場"
            )
            order["checks"] = (
                [
                    dict(
                        section="風控",
                        rule="持倉根數 ≥ 上限",
                        left=order["held"],
                        right=p.maxHold,
                        met=order["held"] >= p.maxHold,
                        previous=None,
                    )
                ]
                if order["kind"] == "timeout"
                else []
                if protective
                else [
                    dict(
                        section=section,
                        rule=desc,
                        left=val(a[pos]),
                        right=val(b[pos]),
                        met=None if pd.isna(out[pos]) else bool(out[pos]),
                        previous=[val(a[pos - 1]), val(b[pos - 1])] if pos else None,
                    )
                    for section, desc, a, b, out in traces
                    if (section != "出場") == order["buy"]
                ]
            )
        valid = int(enter.iloc[offset:].notna().sum())
        if result["fills"]:
            reason = "已成交"
        elif not valid:
            reason = "資料不足或指標未定義"
        elif any(o["status"] == "rejected" for o in result["orders"]):
            reason = "風控或交易限制拒絕"
        elif result["orders"]:
            reason = "未觸價、流動性不足或訂單到期"
        elif signals[offset:][-1] == 1:
            reason = "最後一根才觸發，無下一成交時點"
        else:
            reason = "進場條件未成立或出場優先"
        result["diagnosis"] = dict(
            reason=reason,
            valid=valid,
            signals=int((signals[offset:] == 1).sum()),
            blocked=sum(o["status"] == "rejected" for o in result["orders"]),
        )

    return signals, explain
