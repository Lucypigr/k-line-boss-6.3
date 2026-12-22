"""Time-bounded simulations and pre-registered tests; no strategy mutation on held-out bars."""

import hashlib
from datetime import timedelta

import numpy as np

from packages.backtest.engine import simulate
from packages.backtest.model import Spec
from packages.data.catalog import canonical, read_rows, sha
from packages.data.quality import STEPS
from packages.indicators.pipeline import FrameCache, load, resample
from packages.research.space import Plan
from packages.research.worker import stamp
from packages.strategy.evaluate import evaluate
from packages.strategy.schema import digest

from .model import Protocol, windows
from .statistics import bootstrap, cscv, deflate, psr


def summary(r, cash):
    stats = r["stats"]
    pnl = np.abs([t["net"] for t in r["trades"]])
    curve = r["ledger"].equity.to_numpy()
    returns = np.diff(np.r_[cash, curve]) / np.r_[cash, curve[:-1]]
    absolute = np.abs(returns)
    return dict(
        **stats,
        tradeShare=float(pnl.max() / pnl.sum()) if pnl.sum() else None,
        barShare=float(absolute.max() / absolute.sum()) if absolute.sum() else None,
        fillHash=digest(r["fills"]),
    ), returns


class Sample:
    def __init__(self, root, plan, m, snap, until):
        step = STEPS[m.frame]
        small = STEPS[snap["base"]]
        self.per = 86400 // step
        self.step = step
        self.start = plan.start
        self.cache = FrameCache(64 * 1024**2)
        self.days = (until - plan.start).days

        def read(symbol):
            if "equity" in snap:
                from packages.equity.store import read as equities

                meta = snap if symbol == m.symbol else snap["reference"]
                return equities(root, meta["equity"], stamp(plan.start), stamp(until))
            parts = []
            for phase in ("train", "validation", "holdout"):
                left = self.days - len(parts)
                if left <= 0:
                    break
                parts.extend(snap[phase][symbol][:left])
            # Reconstruct the original M01 digest before converting decimals to floats.
            rows = read_rows(root, parts)
            size = 86400 // small
            for i, part in enumerate(parts):
                blob = canonical(rows[i * size : (i + 1) * size])
                if sha(str(small).encode() + b"\n" + blob) != part["digest"]:
                    raise ValueError("行情分區內容與凍結版本不符")
            del rows
            frame = resample(load(root, parts, small), small, step)
            if not np.array_equal(
                frame.index, np.arange(stamp(plan.start), stamp(until), step)
            ):
                raise ValueError("分區不完整或時間不一致")
            return frame

        self.data = read(m.symbol)
        self.ref = read(m.reference) if m.reference else None
        self.signals = {}

    def bound(self, i):
        return (
            int(self.data.index.searchsorted(stamp(self.start) + i * 86400))
            if "eq" in self.data.attrs
            else i * self.per
        )

    def date(self, i):
        return (self.start + timedelta(days=i)).isoformat()

    def run(self, s, a, b, delay=0, hold=False, fast=False):
        lo, hi = self.bound(a), self.bound(b)
        if hi - lo < 2:
            raise ValueError("窗口交易日不足")
        assert 0 <= lo < hi <= len(self.data)
        if hold:
            s = s.model_copy(
                update=dict(
                    program=None,
                    strategy="Hold",
                    order="market",
                    stop=0,
                    take=0,
                    size=100,
                )
            )
            signal = np.ones(hi - lo, dtype=int)
        else:
            # evaluate is causal. Cache is scoped to a single frozen market and prefix.
            key = digest(s.program.model_dump())
            if key not in self.signals:
                self.signals[key] = evaluate(self.data, s, self.ref, shared=self.cache)[
                    0
                ]
            signal = self.signals[key][lo:hi]
            if delay:
                signal = np.r_[np.full(delay, -1), signal][: len(signal)]
        spec = s.model_copy(update=dict(engine="vector" if fast else "event"))
        return simulate(self.data.iloc[lo:hi], signal, spec)

    def pair(self, s, a, b):
        r = self.run(s, a, b)
        stats, ret = summary(r, s.cash)
        h = self.run(s, a, b, hold=True)
        stats.update(
            start=self.date(a),
            until=self.date(b),
            bars=len(ret),
            benchmark=h["stats"]["total"] if h["fills"] else None,
        )
        return stats, ret


def walk(sample, group, p):
    if not group:
        return dict(reason="沒有固定候選集合")
    folds = []
    curve = []
    capital = base = 1.0
    for a, b, c, d in windows(sample.days, p):
        scores = []
        for item, s in group:
            stats = sample.run(s, a, b, fast=True)["stats"]
            scores.append(
                dict(
                    seq=item["seq"], score=stats["sharpe"] if stats["trades"] else None
                )
            )
        eligible = [i for i, r in enumerate(scores) if r["score"] is not None]
        row = dict(
            train=sample.date(a),
            cut=sample.date(b),
            start=sample.date(c),
            until=sample.date(d),
            scores=scores,
        )
        if eligible:
            best = max(eligible, key=lambda i: scores[i]["score"])
            item, s = group[best]
            test = sample.run(s, c, d)
            h = sample.run(s, c, d, hold=True)
            row.update(
                seq=item["seq"],
                test=test["stats"],
                benchmark=h["stats"]["total"] if h["fills"] else None,
            )
            v = test["ledger"].equity.to_numpy() / s.cash
            u = h["ledger"].equity.to_numpy() / s.cash
        else:
            row["reason"] = "訓練無可用交易，維持現金"
            v = np.ones(sample.bound(d) - sample.bound(c))
            baseline = group[0][1]
            h = sample.run(baseline, c, d, hold=True)
            u = h["ledger"].equity.to_numpy() / baseline.cash
            row["benchmark"] = h["stats"]["total"] if h["fills"] else None
        for t, x, y in zip(
            sample.data.index[sample.bound(c) : sample.bound(d)], v, u, strict=True
        ):
            available = int(t) + sample.step
            if "eq" in sample.data.attrs:
                from packages.equity.rules import day, session

                available = session(sample.data.attrs["eq"]["market"], day(t))[1] + 1800
            curve.append([available, float(x * capital), float(y * base)])
        capital *= v[-1]
        base *= u[-1]
        folds.append(row)
    usable = [
        f
        for f in folds
        if f.get("test", {}).get("trades") and f.get("benchmark") is not None
    ]
    result = dict(
        folds=folds,
        curve=curve,
        valid=len(usable),
        total=float(capital - 1),
        benchmark=float(base - 1),
    )
    if len(usable) < 2:
        return result | dict(reason="有效測試窗口少於兩輪")
    return result | dict(
        stable=sum(f["test"]["total"] > f["benchmark"] for f in usable) / len(folds)
    )


def nearby(group, focus, values, p):
    target = focus["draw"]["params"]
    peers = []
    for item, _ in group:
        v = item["draw"]["params"]
        if (
            item["draw"]["family"] != focus["draw"]["family"]
            or target.keys() != v.keys()
        ):
            continue
        delta = [k for k in v if target[k] != v[k]]
        if len(delta) == 1 and all(
            type(x) in (float, int) for x in (target[delta[0]], v[delta[0]])
        ):
            k = delta[0]
            peers.append((k, v[k], item["seq"]))
    rows = []
    ranges = {}
    ref = values[focus["seq"]]
    for k in sorted({x[0] for x in peers}):
        bound = [target[k], target[k]]
        for side in (-1, 1):
            points = sorted(
                [
                    (v, j)
                    for name, v, j in peers
                    if name == k and (v - target[k]) * side > 0
                ],
                reverse=side < 0,
            )
            continuous = True
            for i, (v, j) in enumerate(points):
                ok = values[j] >= ref - p.tolerance
                if continuous and ok:
                    bound[int(side > 0)] = v
                else:
                    continuous = False
                rows.append(
                    dict(axis=k, value=v, seq=j, total=values[j], close=i == 0, ok=ok)
                )
        ranges[k] = bound
    near = [r for r in rows if r["close"]]
    if not near:
        return dict(reason="無單軸數值鄰居", rows=[])
    return dict(
        rows=rows,
        ranges=ranges,
        share=sum(r["ok"] for r in near) / len(near),
        spike=not any(r["ok"] for r in near),
    )


def stress(sample, s, a, b):
    rows = []
    for label, change, delay, left, right in [
        ("原設定", {}, 0, a, b),
        ("雙倍費率", dict(taker=s.taker * 2, maker=s.maker * 2), 0, a, b),
        ("滑價 +10 bp", dict(slip=s.slip + 10), 0, a, b),
        ("訊號延遲一根", {}, 1, a, b),
        ("流動性減半", dict(participation=s.participation / 2), 0, a, b),
        ("起日後移", {}, 0, a + max(1, (b - a) // 10), b),
        ("提早結束", {}, 0, a, b - max(1, (b - a) // 10)),
    ]:
        try:
            if left >= right:
                raise ValueError()
            if "eq" in sample.data.attrs and "taker" in change:
                change = dict(taker=s.taker + 15, maker=s.maker + 15)
                label = "股票附加費 +15 bp"
            alt = Spec.model_validate(s.model_dump() | change)
            r = sample.run(alt, left, right, delay)
            rows.append(
                dict(
                    label=label,
                    start=sample.date(left),
                    until=sample.date(right),
                    **r["stats"],
                )
            )
        except ValueError:
            rows.append(dict(label=label, reason="超出成交模型或期間限制"))
    return rows


def review(out, p, risks):
    failed = []
    missing = []

    def check(name, value, limit, minimum=True):
        if value is None:
            missing.append(name + " 資料不足")
        elif value < limit if minimum else value > limit:
            failed.append(name + " 未達門檻")

    check("PBO", out["cscv"].get("pbo"), p.maxPBO, False)
    check("DSR", out["deflated"].get("dsr"), p.minDSR)
    check("窗口穩定度", out["walk"].get("stable"), p.minStable)
    check("鄰近穩健性", out["neighbors"].get("share"), p.minRobust)
    for r in out["stress"][1:5]:
        check(r["label"], r.get("total") if r.get("trades") else None, p.minStress)
    for phase, label in [("oos", "樣本外"), ("final", "保留")]:
        if phase not in out:
            continue
        m = out[phase]["stats"]
        if m["trades"] < p.trades:
            missing.append(label + "交易不足")
        check(label + "報酬", m["total"], p.minReturn)
        check(label + "回撤", m["drawdown"], p.maxDD, False)
        check(
            label + "超額",
            m["total"] - m["benchmark"] if m["benchmark"] is not None else None,
            p.minExcess,
        )
    missing.extend(risks)
    state = (
        "已淘汰"
        if failed
        else "證據不足"
        if missing
        else "樣本外已驗證"
        if "oos" in out
        else "研究中"
    )
    return dict(state=state, failed=failed, missing=missing)


def analyze(root, frozen, stage, old):
    p = Protocol.model_validate(frozen["protocol"])
    plan = Plan.model_validate(frozen["plan"])
    m = plan.markets[p.market]
    group = [(t, Spec.model_validate(t["spec"])) for t in frozen["group"]]
    focus, s = group[frozen["choice"]]
    v = (plan.validation - plan.start).days
    h = (plan.holdout - plan.start).days
    end = {
        "study": plan.holdout,
        "oos": p.final,
        "final": plan.end + timedelta(days=1),
    }[stage]
    sample = Sample(root, plan, m, frozen["snap"], end)
    if stage != "study":
        a = h if stage == "oos" else (p.final - plan.start).days
        stats, r = sample.pair(s, a, sample.days)
        curve = np.cumprod(1 + r)
        return old | {
            stage: dict(
                stats=stats,
                psr=psr(r),
                curve=curve.tolist(),
                bootstrap=bootstrap(r, p.block, p.draws, p.seed),
            )
        }
    columns = []
    unique = {}
    index = 0
    values = {}
    matrix = []
    validation = None
    for item, spec in group:
        train, r = summary(sample.run(spec, 0, v), spec.cash)
        if train["fillHash"] != item.get("fillHash", train["fillHash"]):
            raise ValueError("訓練成交與研究封存不符")
        valid = sample.run(spec, v, h)["stats"]
        values[item["seq"]] = valid["total"]
        key = r.tobytes()
        if key not in unique:
            unique[key] = len(columns)
            columns.append(r)
        matrix.append(
            dict(
                seq=item["seq"],
                column=unique[key],
                params=item["draw"]["params"],
                family=item["draw"]["family"],
                train=train["total"],
                validation=valid["total"],
                trades=valid["trades"],
            )
        )
        if item == focus:
            index = unique[key]
    data = np.column_stack(columns)
    train, _ = sample.pair(s, 0, v)
    validation, ret = sample.pair(s, v, h)
    result = dict(
        train=train,
        validation=validation,
        matrix=matrix,
        unique=len(columns),
        matrixHash=hashlib.sha256(data.astype("<f8").tobytes()).hexdigest(),
        cscv=cscv(data, p.blocks),
        deflated=deflate(data, index),
        stress=stress(sample, s, v, h),
        bootstrap=bootstrap(ret, p.block, p.draws, p.seed),
        neighbors=nearby(group, focus, values, p),
        walk=walk(sample, group, p)
        if plan.method != "tpe"
        else dict(reason="自適應候選依賴完整訓練，禁止回填窗口"),
        comparisons=[],
    )
    for alt in frozen["comparisons"]:
        try:
            other = Plan.model_validate(alt["plan"])
            market = other.markets[0]
            spec = Spec.model_validate(s.model_dump() | market.model_dump())
            sub = Sample(root, other, market, alt["snap"], plan.holdout)
            result["comparisons"].append(
                dict(market=market.model_dump(), stats=sub.pair(spec, v, h)[0])
            )
        except ValueError as e:
            result["comparisons"].append(
                dict(market=alt["plan"]["markets"][0], reason=str(e)[:120])
            )
    return result
