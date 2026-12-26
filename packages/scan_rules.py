"""Scanner-only extensions. Keep frozen research grammar and signatures intact."""

import json
from typing import Literal

import numpy as np
import pandas as pd
from pydantic import Field

from packages.data.quality import STEPS
from packages.equity.store import contiguous, translate
from packages.indicators.pipeline import FrameCache, feature, resample
from packages.indicators.registry import REGISTRY
from packages.price_action.engine import analyze
from packages.strategy.schema import RAW, Group, Strict, Term, describe, label

SHAPES = {
    "看漲吞噬": 2,
    "看跌吞噬": 2,
    "錘頭線": 1,
    "倒錘頭": 1,
    "十字星": 1,
    "晨星": 3,
    "夜星": 3,
    "內包線": 2,
    "外包線": 2,
    "三白兵": 3,
    "三黑鴉": 3,
    "多頭孕線": 2,
    "空頭孕線": 2,
    "曙光初現": 2,
    "烏雲罩頂": 2,
    "紅色光頭光腳": 1,
    "黑色光頭光腳": 1,
    "蜻蜓十字": 1,
    "墓碑十字": 1,
    "多頭三內升": 3,
    "空頭三內降": 3,
    "多頭三外升": 3,
    "空頭三外降": 3,
}


class Timing(Strict):
    mode: Literal["latest", "recent", "state", "streak"]
    bars: int = Field(ge=1, le=500)


class Shape(Strict):
    body: float = Field(default=0.5, gt=0, le=1)
    small: float = Field(default=0.1, ge=0, le=0.5)
    wick: float = Field(default=2, ge=1, le=10)
    trend: int = Field(default=0, ge=0, le=100)


class KD(Strict):
    n: int = Field(default=9, ge=2, le=500)
    smooth: int = Field(default=3, ge=1, le=100)


class Period(Strict):
    n: int = Field(default=20, ge=2, le=500)


STUDIES = {
    "TrendLine": ("趨勢線",),
    "Levels": ("支撐", "壓力"),
    "VWMA": ("value",),
    "CMO": ("value",),
    "ER": ("value",),
    "Vortex": ("VI+", "VI-"),
}
OVERLAYS = {"TrendLine", "Levels", "VWMA"}


def study(x, key, n=20):
    c, h, low = x.close, x.high, x.low

    def ratio(a, b):
        return a / b.replace(0, np.nan)

    if key == "TrendLine":
        # OLS on the preceding n closed bars, projected one step.
        dx = np.arange(n) - (n - 1) / 2
        weights = 1 / n + dx * ((n + 1) / 2) / (dx @ dx)
        values = [c.shift().rolling(n).apply(lambda y: y @ weights, raw=True)]
    elif key == "Levels":
        values = [low.shift().rolling(n).min(), h.shift().rolling(n).max()]
    elif key == "VWMA":
        values = [ratio((c * x.volume).rolling(n).sum(), x.volume.rolling(n).sum())]
    elif key in ("CMO", "ER"):
        move = ratio(c.diff(n), c.diff().abs().rolling(n).sum())
        values = [100 * move if key == "CMO" else move.abs()]
    elif key == "Vortex":
        tr = (
            pd.concat([h - low, (h - c.shift()).abs(), (low - c.shift()).abs()], axis=1)
            .max(axis=1)
            .rolling(n)
            .sum()
        )
        values = [
            ratio(v.abs().rolling(n).sum(), tr)
            for v in (h - low.shift(), low - h.shift())
        ]
    else:
        raise ValueError("未知掃描指標")
    return pd.DataFrame(dict(zip(STUDIES[key], values, strict=True)))


def prepare(source):
    """Extract validated extensions before checking the bounded core AST."""
    if not isinstance(source, dict):
        raise ValueError("需要結構化條件")
    program = json.loads(json.dumps(source, allow_nan=False))
    options = {}

    def visit(r, path):
        if not isinstance(r, dict) or len(path) > 6 or len(options) >= 40:
            raise ValueError("請縮減條件或群組深度")
        if "children" in r:
            if not isinstance(r["children"], list) or len(r["children"]) > 12:
                raise ValueError("群組最多 12 條")
            for i, n in enumerate(r["children"]):
                visit(n, (*path, i))
            return
        timing = Timing.model_validate(r.pop("timing")) if "timing" in r else None
        extra = {}
        for k in ("left", "right"):
            t = r[k]
            if not isinstance(t, dict) or t.get("key") not in ("KDJ", "K棒", *STUDIES):
                continue
            shape = t["key"] == "K棒"
            if t["output"] not in (
                SHAPES if shape else STUDIES.get(t["key"], ("K", "D", "J"))
            ):
                raise ValueError("不支援此型態或輸出")
            params = (
                Shape if shape else KD if t["key"] == "KDJ" else Period
            ).model_validate(t.get("params", {}))
            extra[k] = dict(
                key=t["key"], output=t["output"], params=params.model_dump()
            )
            # Spec only consumes risk controls in simulate. Restore operand before evaluation.
            t.update(key="close", params={}, output="value")
        options[path] = (timing, extra)

    for section in ("entry", "filters", "exit"):
        if program.get(section) is not None:
            visit(program[section], (section,))
    return program, options


def shapes(x, body=0.5, small=0.1, wick=2, trend=0):
    o, h, low, c = x.open, x.high, x.low, x.close
    top, bottom = x[["open", "close"]].max(axis=1), x[["open", "close"]].min(axis=1)
    b = (c - o).abs()
    span = (h - low).replace(0, np.nan)
    green, red = c > o, c < o
    long = b >= body * span
    tiny = b <= small * span
    middle = (o + c) / 2
    inside = (o >= bottom.shift()) & (o <= top.shift())
    up, down = green & long, red & long
    wraps = (
        (top >= top.shift())
        & (bottom <= bottom.shift())
        & ((top > top.shift()) | (bottom < bottom.shift()))
    )
    rising = up & inside & (c > c.shift())
    falling = down & inside & (c < c.shift())
    valid = (b > small * span) & (b <= span / 3)
    contained = (top < top.shift()) & (bottom > bottom.shift())
    bull = down.shift() & green & contained
    bear = up.shift() & red & contained
    full = (h - top <= small * span) & (bottom - low <= small * span)
    flags = {
        "多頭孕線": bull,
        "空頭孕線": bear,
        "曙光初現": down.shift()
        & green
        & (o < c.shift())
        & (c > middle.shift())
        & (c < o.shift()),
        "烏雲罩頂": up.shift()
        & red
        & (o > c.shift())
        & (c < middle.shift())
        & (c > o.shift()),
        "紅色光頭光腳": up & full,
        "黑色光頭光腳": down & full,
        "蜻蜓十字": tiny & (h - top <= small * span) & (bottom - low > span / 2),
        "墓碑十字": tiny & (bottom - low <= small * span) & (h - top > span / 2),
        "多頭三內升": bull.shift() & green & (c > o.shift(2)),
        "空頭三內降": bear.shift() & red & (c < o.shift(2)),
        "多頭三外升": (green & red.shift() & wraps).shift() & green & (c > c.shift()),
        "空頭三外降": (red & green.shift() & wraps).shift() & red & (c < c.shift()),
        "看漲吞噬": green & red.shift() & wraps,
        "看跌吞噬": red & green.shift() & wraps,
        "錘頭線": valid & (bottom - low >= wick * b) & (h - top <= b),
        "倒錘頭": valid & (h - top >= wick * b) & (bottom - low <= b),
        "十字星": tiny,
        "晨星": down.shift(2)
        & tiny.shift()
        & (top.shift() <= middle.shift(2))
        & up
        & (c > middle.shift(2)),
        "夜星": up.shift(2)
        & tiny.shift()
        & (bottom.shift() >= middle.shift(2))
        & down
        & (c < middle.shift(2)),
        "內包線": (h < h.shift()) & (low > low.shift()),
        "外包線": (h > h.shift()) & (low < low.shift()),
        "三白兵": up.shift(2) & rising.shift() & rising,
        "三黑鴉": down.shift(2) & falling.shift() & falling,
    }
    for key, n in SHAPES.items():
        ready = span.rolling(n).count().eq(n)
        if trend and key not in ("十字星", "內包線", "外包線"):
            move = c.shift(n) - c.shift(n + trend)
            ready &= move.notna()
            flags[key] &= (
                move < 0
                if key
                in (
                    "看漲吞噬",
                    "錘頭線",
                    "倒錘頭",
                    "晨星",
                    "三白兵",
                    "多頭孕線",
                    "曙光初現",
                    "紅色光頭光腳",
                    "蜻蜓十字",
                    "多頭三內升",
                    "多頭三外升",
                )
                else move > 0
            )
        flags[key] = flags[key].astype(float).where(ready)
    return pd.DataFrame(flags)


def kdj(x, n=9, smooth=3):
    low = x.low.rolling(n).min()
    rsv = 100 * (x.close - low) / (x.high.rolling(n).max() - low).replace(0, np.nan)
    k = d = 50.0
    out = []
    for v in rsv:
        if pd.isna(v):
            out.append((np.nan,) * 3)
            k = d = 50.0
        else:
            k += (v - k) / smooth
            d += (k - d) / smooth
            out.append((k, d, 3 * k - 2 * d))
    return pd.DataFrame(out, index=x.index, columns=["K", "D", "J"])


def value(v):
    return None if pd.isna(v) else float(v)


def distance(rule, a, b, end, close, eligible):
    """One alert unit is one target percent, or one point on bounded oscillators."""
    target = value(b.iloc[-1]) if len(b) else None
    points = rule.left.key in {
        "RSI",
        "Stochastic",
        "StochRSI",
        "KDJ",
        "MFI",
        "WilliamsR",
        "ADX",
        "DMI",
        "CMO",
    }
    unit = "點" if points else "%"
    if pd.isna(end) or target is None or not len(a) or pd.isna(a.iloc[-1]):
        return None, unit, target
    x = float(a.iloc[-1])
    if rule.op == "between" and x > rule.high:
        target = rule.high
    if end:
        return 0.0, unit, target
    if (
        not eligible
        or rule.left.key in ("PA", "K棒", "Regime")
        or getattr(rule.right, "key", None) in ("PA", "K棒", "Regime")
    ):
        return None, unit, target
    gap = x - target
    if rule.op in ("up", "down"):
        if len(a) < 2 or pd.isna(a.iloc[-2]) or pd.isna(b.iloc[-2]):
            return None, unit, target
        before = float(a.iloc[-2] - b.iloc[-2])
        if not (before < gap <= 0 if rule.op == "up" else before > gap >= 0):
            return None, unit, target
    scale = close if rule.left.key == "MACD" else abs(target)
    if not points and not scale:
        return None, unit, target
    d = abs(gap) if points else 100 * abs(gap) / scale
    return d if np.isfinite(d) else None, unit, target


def compare_closed(a, b, op, high, timing, consecutive=1):
    """Native closed-bar comparisons shared by the scanner and portfolio lab."""
    if op not in {"up", "down", "lt", "le", "gt", "ge", "eq", "ne", "between"}:
        raise ValueError("未知比較")
    valid = a.notna() & b.notna()
    if op in ("up", "down"):
        valid &= valid.shift(fill_value=False)
        out = (
            (a > b) & (a.shift() <= b.shift())
            if op == "up"
            else (a < b) & (a.shift() >= b.shift())
        )
    elif op == "between":
        out = a.between(b, high)
    else:
        out = getattr(a, op)(b)
    raw = out.astype("boolean").where(valid)
    out = raw
    n = timing.bars if timing else consecutive
    if timing and timing.mode == "recent":
        hits = raw.fillna(False).astype(float).rolling(n, min_periods=1).sum()
        out = (
            hits.gt(0)
            .astype("boolean")
            .where((hits > 0) | raw.rolling(n, min_periods=1).count().eq(n))
        )
    elif n > 1 and (not timing or timing.mode == "streak"):
        count = raw.astype(float).rolling(n).sum()
        out = count.eq(n).astype("boolean").where(count.notna())
    return raw, out, n


def evaluate_scan(data, s, reference, options, track, proof):
    stock = "eq" in data.attrs
    if stock and any(t.frame and t.frame != "1d" for t in s.program.terms()):
        raise ValueError("股票僅支援日線條件")
    base = contiguous(data) if stock else data
    step = STEPS[s.frame]
    cache = FrameCache()
    frames = {step: base}
    memo = {}
    checks = []
    gaps = {}
    panels = []
    available = base.index + step

    def frame(sec):
        if sec not in frames:
            frames[sec] = resample(base, step, sec)
        return frames[sec]

    def compute(t, sec):
        key = (t.key, sec, tuple(sorted(t.params.items())))
        if key not in memo:
            bars = frame(sec)
            if bars.empty:
                cols = (
                    ["value"]
                    if t.key in RAW
                    else list(SHAPES)
                    if t.key == "K棒"
                    else ["K", "D", "J"]
                    if t.key == "KDJ"
                    else STUDIES[t.key]
                    if t.key in STUDIES
                    else REGISTRY.get(t.key, {}).get(
                        "outputs",
                        [u.output for u in s.program.terms() if u.key == t.key],
                    )
                )
                v = pd.DataFrame(
                    index=bars.index, columns=list(dict.fromkeys(cols)), dtype=float
                )
            elif t.key in RAW:
                v = bars[[t.key]].rename(columns={t.key: "value"})
            elif t.key == "K棒":
                v = shapes(bars, **t.params)
            elif t.key == "KDJ":
                v = kdj(bars, **t.params)
            elif t.key in STUDIES:
                v = study(bars, t.key, **t.params)
            elif t.key == "PA":
                v = analyze(
                    bars,
                    sec,
                    t.params,
                    market=f"{s.source}/{s.symbol}",
                    sink=(lambda row: track(translate(data, row))) if stock else track,
                )
            elif t.key == "Regime":
                from packages.advanced.regime import classify

                v = classify(bars, sec, t.params)
            else:
                v = feature(
                    base,
                    "scan",
                    step,
                    t.key,
                    t.params,
                    sec,
                    cache,
                    reference,
                    "reference",
                )[0]
            memo[key] = v.set_axis(bars.index + sec)
        return memo[key]

    def evaluate(rule, path):
        if isinstance(rule, Group):
            children = [
                evaluate(child, (*path, i)) for i, child in enumerate(rule.children)
            ]
            result = children[0]
            if rule.op == "not":
                gaps[path] = (
                    0 if not pd.isna(result.iloc[-1]) and not result.iloc[-1] else None
                )
                return ~result
            for child in children[1:]:
                result = result & child if rule.op == "and" else result | child
            costs = [gaps[(*path, i)] for i in range(len(children))]
            if rule.op == "or":
                gaps[path] = min((v for v in costs if v is not None), default=None)
            else:
                gaps[path] = None if None in costs else max(costs)
            return result
        timing, extra = options[path]
        for side, fields in extra.items():
            setattr(rule, side, getattr(rule, side).model_copy(update=fields))
        terms = [t for t in (rule.left, rule.right) if isinstance(t, Term)]
        native = min(STEPS[t.frame or s.frame] for t in terms)
        sec = native if timing else step
        ix = frame(sec).index + sec
        lines = {}

        def read(t):
            if not isinstance(t, Term):
                return pd.Series(t, index=ix)
            unit = STEPS[t.frame or s.frame]
            source = compute(t, unit)

            def project(v):
                if t.window > 1:
                    v = getattr(v.rolling(t.window), t.roll)()
                return v.shift(t.lag).reindex(ix // unit * unit).set_axis(ix) * t.scale

            if proof and path[0] != "exit":
                if t.key == "VolumeMA" and t.scale != 1:
                    lines[f"均量({t.params['n']})"] = (
                        "VolumeMA",
                        "value",
                        False,
                        project(source["value"]) / t.scale
                        if t.scale
                        else source["value"].reindex(ix),
                    )
                if t.key == "PA":
                    keys = ["upper", "lower", "support", "resistance", t.output]
                elif t.key in ("K棒", "Regime"):
                    keys = [t.output]
                else:
                    keys = source.columns
                for col in keys:
                    if (
                        col not in source
                        or t.key in ("open", "high", "low", "close")
                        and not t.lag
                        and t.window == 1
                        and t.scale == 1
                        and unit == native
                    ):
                        continue
                    name = label(t.model_copy(update={"output": col}))
                    overlay = (
                        t.key in RAW
                        and t.key != "volume"
                        or t.key in OVERLAYS
                        or REGISTRY.get(t.key, {}).get("overlay")
                        or t.key == "PA"
                        and col in ("upper", "lower", "support", "resistance")
                    )
                    lines[name] = (t.key, col, overlay, project(source[col]))
            return project(source[t.output])

        a, b = read(rule.left), read(rule.right)
        raw, out, n = compare_closed(a, b, rule.op, rule.high, timing, rule.consecutive)
        aligned = out.reindex(available // sec * sec).set_axis(base.index)
        if timing and timing.mode == "latest":
            aligned = aligned.where(available % sec == 0, False)
        gaps[path] = None
        if path[0] != "exit":
            end = aligned.iloc[-1]
            allowed = not (timing and timing.mode == "latest" and available[-1] % sec)
            if (timing and timing.mode == "streak" or not timing) and n > 1:
                allowed = (
                    allowed and len(raw) >= n and raw.iloc[-n:-1].fillna(False).all()
                )
            distance_to, unit, target = distance(
                rule, a, b, end, float(data.close.iloc[-1]), allowed
            )
            gaps[path] = distance_to
            desc = describe(rule)
            if timing:
                desc += (
                    " · "
                    + {
                        "latest": "當根觸發",
                        "recent": f"近 {n} 根",
                        "state": "目前",
                        "streak": f"連續 {n} 根",
                    }[timing.mode]
                )
            f = next(k for k, u in STEPS.items() if u == native)
            checks.append(
                dict(
                    section="進場" if path[0] == "entry" else "過濾",
                    rule=desc,
                    op=rule.op,
                    high=rule.high,
                    gap=distance_to,
                    unit=unit,
                    target=target,
                    duration=n,
                    timing=timing.mode if timing else ("streak" if n > 1 else "state"),
                    frame=f,
                    left=value(a.iloc[-1]) if len(a) else None,
                    right=value(b.iloc[-1]) if len(b) else None,
                    met=None if pd.isna(end) else bool(end),
                )
            )
            if proof:
                panels.append(
                    panel(data, frame(native), native, lines, rule, a, b, raw, out, f)
                )
        return aligned

    enter = evaluate(s.program.entry, ("entry",))
    if s.program.filters:
        enter &= evaluate(s.program.filters, ("filters",))
    leave = evaluate(s.program.exit, ("exit",))
    signals = np.select(
        [leave.fillna(False).to_numpy(bool), enter.fillna(False).to_numpy(bool)],
        [0, 1],
        default=-1,
    )
    if proof:
        hits = np.flatnonzero(signals == 1)
        if len(hits):
            for panel_info in panels:
                panel_info["decision"] = (
                    int(data.index[hits[-1]])
                    if stock
                    else int(
                        available[hits[-1]]
                        // STEPS[panel_info["frame"]]
                        * STEPS[panel_info["frame"]]
                        - STEPS[panel_info["frame"]]
                    )
                )
    cost = gaps[("entry",)]
    if s.program.filters:
        other = gaps[("filters",)]
        cost = None if cost is None or other is None else max(cost, other)
    ready = pd.notna(enter.iloc[-1])
    return (
        signals,
        checks,
        ready,
        panels,
        cost if ready and not enter.iloc[-1] else None,
    )


def panel(data, bars, unit, lines, rule, a, b, raw, out, f):
    """Render on the condition's clock. Keep the predecessor of the last match."""
    stock = "eq" in data.attrs
    index = bars.index + unit
    flags = raw.reindex(index).fillna(False).to_numpy(bool)
    matches = np.flatnonzero(flags)
    last = int(matches[-1]) if len(matches) else -1
    positions = np.arange(len(index))

    def points(v):
        return [value(z) for z in v.reindex(index[positions])]

    price = bars.iloc[positions].copy()
    if stock:
        price.index = data.index[positions]

    def pair(i):
        if i < 0 or i >= len(index):
            return None
        return [value(a.get(index[i])), value(b.get(index[i]))]

    key = rule.left.key
    size = SHAPES.get(
        rule.left.output,
        2 if key == "PA" and rule.left.output in ("BullEngulf", "BearEngulf") else 1,
    )
    series = [
        dict(name=name, key=k, col=col, overlay=bool(overlay), values=points(v))
        for name, (k, col, overlay, v) in lines.items()
    ]
    if key in ("volume", "VolumeMA"):
        if not any(line["key"] == "volume" for line in series):
            series.append(
                dict(
                    name="成交量",
                    key="volume",
                    col="value",
                    overlay=False,
                    values=list(price.volume),
                )
            )
        if not any(line["key"] == "VolumeMA" for line in series):
            series.append(
                dict(
                    name="VolumeMA(20)",
                    key="VolumeMA",
                    col="value",
                    overlay=False,
                    values=[
                        value(z) for z in bars.volume.rolling(20).mean().iloc[positions]
                    ],
                )
            )
    from packages.equity.store import clock

    def confirmed(i):
        return (
            (clock(data, index[i], True) if stock else int(index[i]))
            if i >= 0
            else None
        )

    return dict(
        frame=f,
        kind=rule.left.output if key == "PA" else None,
        candle=rule.left.output if key == "K棒" else None,
        bars=price.reset_index().values.tolist(),
        lines=series,
        marks=[int(i) for i in np.flatnonzero(flags[positions])],
        size=size,
        at=confirmed(last),
        latest=confirmed(len(index) - 1),
        prior=pair(last - 1 if last >= 0 else len(index) - 2),
        pair=pair(last if last >= 0 else len(index) - 1),
        op=rule.op,
        threshold=rule.right if not isinstance(rule.right, Term) else None,
        high=rule.high,
    )
