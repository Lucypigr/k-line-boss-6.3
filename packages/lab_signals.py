"""Bounded public trade OHLCV feature path for Pyodide and the private station."""

import json

import numpy as np
import pandas as pd

from packages.indicators.engine import calculate
from packages.indicators.registry import REGISTRY
from packages.price_action.engine import analyze
from packages.price_action.registry import META, Settings
from packages.price_action.registry import REGISTRY as PA_EVENTS
from packages.scan_rules import (
    KD,
    SHAPES,
    STUDIES,
    Period,
    Shape,
    Timing,
    compare_closed,
    kdj,
    shapes,
    study,
)

UNITS = {
    "1m": 60,
    "5m": 300,
    "15m": 900,
    "30m": 1800,
    "1h": 3600,
    "4h": 14400,
    "1d": 86400,
}
BASIC = [
    "open",
    "high",
    "low",
    "close",
    "volume",
    "quote",
    "陽線",
    "陰線",
    "實體%",
    "上影%",
    "下影%",
    "單根漲跌%",
    "收漲",
    "收跌",
    "放量倍數",
]
LINE = [
    "上升趨勢線",
    "下降趨勢線",
    "趨勢線斜率",
    "接近趨勢線",
    "趨勢線上破",
    "趨勢線跌破",
    "回踩趨勢線",
    "反抽趨勢線",
    "支撐反彈",
    "壓力遇阻",
    "線距%",
]
DIVERGE = [k + d for k in ["RSI", "MACD", "Momentum"] for d in ["底背離", "頂背離"]]
GEOMETRY = ["收斂三角形", "型態上破回踩", "型態下破反抽"]
COLS = BASIC[:6]


def extra(x, n):
    h, low, o, c = x.high, x.low, x.open, x.close
    span = (h - low).replace(0, np.nan)
    y = x.copy()
    y["陽線"] = (c > o).astype(float)
    y["陰線"] = (c < o).astype(float)
    y["實體%"] = (c - o).abs() * 100 / span
    y["上影%"] = (h - np.maximum(c, o)) * 100 / span
    y["下影%"] = (np.minimum(c, o) - low) * 100 / span
    y["單根漲跌%"] = (c / o - 1) * 100
    y["收漲"] = (c.diff() > 0).astype(float).where(c.shift().notna())
    y["收跌"] = (c.diff() < 0).astype(float).where(c.shift().notna())
    y["放量倍數"] = x.volume / x.volume.shift().rolling(n).mean().replace(0, np.nan)
    return y


def line_features(x, n):
    y = study(x, "Levels", n)
    support, cap = y["支撐"], y["壓力"]
    y["趨勢線"] = line = study(x, "TrendLine", n)["趨勢線"]
    c = x.close
    dx = np.arange(n) - (n - 1) / 2
    slope = c.shift().rolling(n).apply(lambda v: v @ dx / (dx @ dx), raw=True)
    y["趨勢線斜率"] = slope
    dist = 100 * (c / line - 1)
    y["線距%"] = dist
    ready = line.notna()
    up = (c > line) & (c.shift() <= line.shift())
    down = (c < line) & (c.shift() >= line.shift())
    for key, flag in zip(
        LINE,
        [
            slope > 0,
            slope < 0,
            None,
            dist.abs() <= 0.5,
            up,
            down,
            up.shift(fill_value=False) & (x.low <= line) & (c > line),
            down.shift(fill_value=False) & (x.high >= line) & (c < line),
            (x.low <= support) & (c > support),
            (x.high >= cap) & (c < cap),
        ],
        strict=False,
    ):
        if flag is not None:
            y[key] = flag.astype(float).where(
                ready
                & (
                    line.shift(2 if key in LINE[6:8] else 1).notna()
                    if key in LINE[4:8]
                    else True
                )
            )
    return y


def structure(x, sec, params, key):
    opt = Settings(**params)
    pa = analyze(x[COLS[:5]], sec, params).set_axis(x.index)
    # An absent event is not evidence of "false" during initial warm-up.
    for event, group in PA_EVENTS.items():
        bars = (
            21
            if group == "波量"
            else 2
            if group == "K 棒"
            else max(14, 2 * opt.swing + 1)
        )
        pa.loc[pa.index[: bars - 1], event] = np.nan
    if key == "PA":
        return pa
    if key == "Geometry":
        pa[GEOMETRY[0]] = (
            ((pa.Converging > 0) & (pa.slopeHigh < 0) & (pa.slopeLow > 0))
            .astype(float)
            .where(pa.upper.notna())
        )
        for sign, side, bound, wick, label in [
            (1, "Up", "upper", x.low, GEOMETRY[1]),
            (-1, "Down", "lower", x.high, GEOMETRY[2]),
        ]:
            flag = (pa["Channel" + side] > 0) | (pa["Wedge" + side] > 0)
            level = (
                pa[bound]
                .shift()
                .where(flag)
                .ffill(limit=opt.wait)
                .shift()
                .where(
                    flag.shift(fill_value=False)
                    .rolling(opt.wait, min_periods=1)
                    .max()
                    .eq(1)
                )
            )
            pa[label] = (
                ((sign * (wick - level) <= 0) & (sign * (x.close - level) > 0))
                .astype(float)
                .where(level.notna())
            )
        return pa
    for k in ["RSI", "MACD", "Momentum"]:
        vals = calculate(k, x, {}, sec)["macd" if k == "MACD" else "value"]
        pa[k] = vals
        vals = vals.shift(opt.swing)
        for sign, tag, price, event in [
            (1, "頂背離", x.high, pa.SwingHigh),
            (-1, "底背離", x.low, pa.SwingLow),
        ]:
            piv = event.eq(1)
            y = price.shift(opt.swing)

            def prior(v, piv=piv):
                return v.where(piv).shift().ffill(limit=opt.life)

            old = prior(vals)
            diff = sign * (y - prior(y))
            pa[k + tag] = (
                (piv & (diff > 0) & (sign * (vals - old) < 0))
                .astype(float)
                .where(old.notna() & vals.notna())
            )
    return pa


def series(x, sec, key, params):
    if key in REGISTRY and key not in ("Beta", "Correlation"):
        return calculate(key, x, params, sec)
    if key in STUDIES:
        return study(x, key, Period(**params).n)
    if key == "K棒":
        return shapes(x, **Shape(**params).model_dump())
    if key == "KDJ":
        return kdj(x, **KD(**params).model_dump())
    if key == "Basic":
        return extra(x, Period(**params).n)
    if key == "Line":
        return line_features(x, Period(**params).n)
    if key in ("PA", "Divergence", "Geometry"):
        return structure(x, sec, params, key)
    raise ValueError("未知指標")


def evaluate(payload):
    frame, rows, rules = payload["frame"], payload["rows"], payload["rules"]
    sec = UNITS[frame]
    if not 1 <= len(rows) <= 60000 or not 1 <= len(rules) <= 16:
        raise ValueError("資料量超限")
    data = pd.DataFrame(rows, columns=["time", *COLS]).set_index("time").astype(float)
    ix = data.index
    if (
        not ix.is_monotonic_increasing
        or not ix.is_unique
        or (ix % sec != 0).any()
        or not np.isfinite(data.values).all()
        or (data.low <= 0).any()
        or (data[["volume", "quote"]] < 0).any().any()
        or (data.low > data[["open", "close"]].min(axis=1)).any()
        or (data.high < data[["open", "close"]].max(axis=1)).any()
    ):
        raise ValueError("OHLCV 時間或價格異常")
    ids = [r["id"] for r in rules]
    if len(set(ids)) != len(ids) or not all(type(i) is int and i > 0 for i in ids):
        raise ValueError("條件編號無效")
    edges = np.flatnonzero(np.diff(ix) != sec) + 1
    if len(edges) > 100:
        raise ValueError("缺口過多")
    frames = []
    for start, end in zip([0, *edges], [*edges, len(data)], strict=True):
        x = data.iloc[start:end]
        cache = {}
        result = {}

        def read(term, prefix, cache=cache, x=x, result=result):
            key, out, params = term["key"], term["out"], term["params"]
            token = (key, json.dumps(params, sort_keys=True))
            if token not in cache:
                cache[token] = series(x, sec, key, params)
            src = cache[token]
            if out not in src:
                raise ValueError("找不到指標輸出")
            if key in ("PA", "Geometry", "Divergence"):
                cols = [
                    "support",
                    "resistance",
                    "upper",
                    "lower",
                    "SwingHigh",
                    "SwingLow",
                ]
                if key == "Divergence":
                    cols.append(out[:-3])
            elif key == "Line":
                cols = ["趨勢線", "支撐", "壓力"]
            elif key not in ("K棒", "Basic"):
                cols = list(src)
            else:
                cols = []
            for col in cols:
                result[prefix + col] = src[col]
            return src[out]

        for r in rules:
            prefix = str(r["id"]) + ":"
            a = read(r["left"], prefix + "L:")
            b = (
                read(r["right"], prefix + "R:")
                if r.get("right")
                else pd.Series(float(r["level"]), index=x.index)
            )
            op = r["op"]
            if op in ("rising", "falling"):
                b = a.shift()
                op = "gt" if op == "rising" else "lt"
            timing = Timing(mode=r["mode"], bars=r["bars"])
            raw, met, _ = compare_closed(a, b, op, None, timing)
            for tag, v in (("a", a), ("b", b), ("hit", raw), ("met", met)):
                result[prefix + tag] = v.astype(float)
        frames.append(pd.DataFrame(result, index=x.index))
    return {
        k: json.loads(v.to_json(orient="values", double_precision=14))
        for k, v in pd.concat(frames).items()
    }


def catalog():
    result = []
    for k, v in REGISTRY.items():
        if k not in ("Correlation", "Beta"):
            result.append(
                dict(
                    key=k,
                    title=v["name"],
                    cat=v["category"],
                    help=v["formula"],
                    outputs=v["outputs"],
                    params={a: b["default"] for a, b in v["params"].items()},
                    overlay=v["overlay"],
                )
            )

    def add(k, group, desc, outputs, params, overlay=False):
        result.append(
            dict(
                key=k,
                title=k,
                cat=group,
                help=desc,
                outputs=list(outputs),
                params=params,
                overlay=overlay,
            )
        )

    for k, cols in STUDIES.items():
        add(
            k,
            "趨勢" if k != "CMO" else "動能",
            "使用已收盤交易價與成交量",
            cols,
            {"n": 20},
            k in ["TrendLine", "Levels", "VWMA"],
        )
    add("Basic", "基礎 K 線", "真實交易 K 線，比例以高低差為分母", BASIC, {"n": 20})
    add(
        "Line",
        "趨勢線與價位",
        "前 n 根收盤回歸線與高低區域。接近為 0.5% 內，回踩取突破後下一根。",
        LINE,
        {"n": 20},
    )
    add("KDJ", "動能", "比較收盤在近期區間內的位置", ["K", "D", "J"], KD().model_dump())
    add(
        "K棒",
        "K 線型態",
        "按已完成 K 棒的實體、影線及方向判斷",
        SHAPES,
        Shape().model_dump(),
    )
    defaults = Settings().model_dump()
    add(
        "PA",
        "市場結構",
        "轉折需等待左右確認，訊號不回填至轉折當根",
        META["outputs"],
        defaults,
    )
    add("Geometry", "圖表型態", "已確認的回歸邊界收斂或突破後回測", GEOMETRY, defaults)
    add("Divergence", "背離", "比較相鄰同側確認轉折當根的價格和動能", DIVERGE, defaults)
    return dict(items=result, shapes=SHAPES, groups=PA_EVENTS)
