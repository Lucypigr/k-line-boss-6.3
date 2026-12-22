"""All inputs are end-confirmed, sorted UTC OHLCV. No backwards filling."""

import math

import numpy as np
import pandas as pd

from .registry import REGISTRY, validate


def smooth(x, n, wilder=False):
    # Seed at the first full window, not at the first observation.
    start = x.first_valid_index()
    values = np.full(len(x), np.nan)
    if start is None:
        return pd.Series(values, index=x.index)
    i = x.index.get_loc(start) + n - 1
    if i < len(x):
        values[i] = x.iloc[i - n + 1 : i + 1].mean()
        values[i + 1 :] = x.iloc[i + 1 :]
    return (
        pd.Series(values, index=x.index)
        .ewm(alpha=1 / n if wilder else 2 / (n + 1), adjust=False)
        .mean()
    )


def wma(x, n):
    weights = np.arange(1, n + 1, dtype=float)
    return x.rolling(n).apply(lambda window: window @ weights, raw=True) / weights.sum()


def ratio(a, b):
    return a / b.where(b != 0)


def mid(h, low, n):
    return (h.rolling(n).max() + low.rolling(n).min()) / 2


def trailing(h, low, c, atr, mult):
    top = ((h + low) / 2 + mult * atr).to_numpy()
    bot = ((h + low) / 2 - mult * atr).to_numpy()
    out = np.full(len(c), np.nan)
    close = c.to_numpy()
    up = False
    for i in range(len(c)):
        if np.isnan(top[i]):
            continue
        if i and np.isfinite(out[i - 1]):
            if close[i - 1] <= top[i - 1]:
                top[i] = min(top[i], top[i - 1])
            if close[i - 1] >= bot[i - 1]:
                bot[i] = max(bot[i], bot[i - 1])
            up = close[i] >= bot[i] if up else close[i] > top[i]
        out[i] = bot[i] if up else top[i]
    return pd.Series(out, index=c.index)


def sar(h, low, c, step, cap):
    high = h.to_numpy()
    lo = low.to_numpy()
    out = np.full(len(c), np.nan)
    if len(c) >= 2:
        up = c.iloc[1] >= c.iloc[0]
        out[1] = min(lo[:2]) if up else max(high[:2])
        extreme = max(high[:2]) if up else min(lo[:2])
        af = step
        for i in range(2, len(c)):
            x = out[i - 1] + af * (extreme - out[i - 1])
            x = min(x, lo[i - 1], lo[i - 2]) if up else max(x, high[i - 1], high[i - 2])
            if lo[i] < x if up else high[i] > x:
                x, up, af = extreme, not up, step
                extreme = high[i] if up else lo[i]
            elif high[i] > extreme if up else lo[i] < extreme:
                extreme = high[i] if up else lo[i]
                af = min(cap, af + step)
            out[i] = x
    return pd.Series(out, index=c.index)


def formula(key, data, p, seconds):
    c, h, low, v = data.close, data.high, data.low, data.volume
    n = p.get("n", 1)
    window = c.rolling(n)
    if key in ("SMA", "Mean"):
        return window.mean()
    if key == "EMA":
        return smooth(c, n)
    if key == "WMA":
        return wma(c, n)
    if key == "HMA":
        return wma(2 * wma(c, n // 2) - wma(c, n), math.isqrt(n))
    if key == "MACD":
        macd = smooth(c, p["fast"]) - smooth(c, p["slow"])
        signal = smooth(macd, p["signal"])
        return macd, signal, macd - signal
    if key == "PSAR":
        return sar(h, low, c, **p)
    if key == "Ichimoku":
        fast = mid(h, low, p["fast"])
        slow = mid(h, low, p["slow"])
        delay = p["shift"]
        return (
            fast,
            slow,
            ((fast + slow) / 2).shift(delay),
            mid(h, low, p["span"]).shift(delay),
            c.shift(delay),
        )
    if key == "Donchian":
        return h.rolling(n).max(), mid(h, low, n), low.rolling(n).min()
    if key in ("DMI", "ADX", "ATR", "Supertrend", "KC", "Squeeze"):
        tr = pd.concat(
            [h - low, (h - c.shift()).abs(), (low - c.shift()).abs()], axis=1
        ).max(axis=1)
        if key in ("DMI", "ADX"):
            up, down = h.diff(), -low.diff()
            scale = smooth(tr.where(up.notna()), n, True)

            def di(a, b):
                dm = a.where((a > b) & (a > 0), 0).where(a.notna())
                return ratio(100 * smooth(dm, n, True), scale).mask(scale == 0, 0)

            plus, minus = di(up, down), di(down, up)
            if key == "DMI":
                return plus, minus
            total = plus + minus
            return smooth(
                ratio(100 * (plus - minus).abs(), total).mask(total == 0, 0), n, True
            )
        atr = smooth(tr, n, True)
        if key == "ATR":
            return atr
        if key == "Supertrend":
            return trailing(h, low, c, atr, p["mult"])
        center = smooth(c, n)
        width = atr * p.get("mult", p.get("kc"))
        if key == "KC":
            return center + width, center, center - width
        diff = (window.mean() - center).abs() + window.std(ddof=0) * p["bb"]
        return (diff <= width).astype(float).where(width.notna())
    if key in ("RSI", "StochRSI", "Stochastic", "WilliamsR"):
        if key in ("RSI", "StochRSI"):
            change = c.diff()
            total = smooth(change.abs(), n, True)
            x = ratio(100 * smooth(change.clip(lower=0), n, True), total).mask(
                total == 0, 50
            )
            if key == "RSI":
                return x
            band = x.rolling(p["window"])
            minimum, maximum = band.min(), band.max()
        else:
            x = c
            minimum, maximum = low.rolling(n).min(), h.rolling(n).max()
        raw = 100 * ratio(x - minimum, maximum - minimum)
        if key == "WilliamsR":
            return raw - 100
        k = raw.rolling(p["k"]).mean()
        return k, k.rolling(p["d"]).mean()
    if key == "ROC":
        return 100 * (c / c.shift(n) - 1)
    if key == "Momentum":
        return c.diff(n)
    if key == "BB":
        center = window.mean()
        width = window.std(ddof=0) * p["mult"]
        return center + width, center, center - width
    if key in ("HV", "VolPercentile"):
        hv = (
            np.log(c).diff().rolling(n).std()
            * math.sqrt(data.attrs.get("sessions", 365) * 86400 / seconds)
            * 100
        )
        if key == "HV":
            return hv
        return hv.rolling(p["window"]).rank(pct=True) * 100
    if key == "VolumeMA":
        return v.rolling(n).mean()
    if key == "OBV":
        return (np.sign(c.diff()).fillna(0) * v).cumsum()
    if key == "CMF":
        flow = ratio(2 * c - h - low, h - low).mask(h == low, 0) * v
        return ratio(flow.rolling(n).sum(), v.rolling(n).sum())
    if key in ("VWAP", "MFI", "CCI"):
        typical = (h + low + c) / 3
        if key == "VWAP":
            day = data.index // 86400
            result = ratio((typical * v).groupby(day).cumsum(), v.groupby(day).cumsum())
            return result.where(day * 86400 >= data.index[0])
        if key == "MFI":
            delta = typical.diff()
            flow = (typical * v).where(delta != 0, 0).where(delta.notna())
            positive = flow.where(delta > 0, 0).where(delta.notna())
            return 100 * ratio(positive.rolling(n).sum(), flow.rolling(n).sum())
        mean = typical.rolling(n)
        deviation = mean.apply(lambda x: np.abs(x - x.mean()).mean(), raw=True)
        return ratio(typical - mean.mean(), 0.015 * deviation)
    if key == "Std":
        return window.std(ddof=0)
    if key == "ZScore":
        return ratio(c - window.mean(), window.std(ddof=0))
    ret = c.pct_change(fill_method=None)
    if key == "Returns":
        return ret
    if key in ("Beta", "Correlation"):
        other = data.benchmark.pct_change(fill_method=None)
        valid = other.rolling(n).std() > 0
        if key == "Correlation":
            return (
                ret.rolling(n)
                .corr(other)
                .where(valid & (ret.rolling(n).std() > 0))
                .clip(-1, 1)
            )
        return ratio(ret.rolling(n).cov(other), other.rolling(n).var()).where(valid)
    raise ValueError(key)


def calculate(key, data, params, seconds):
    p = validate(key, params)
    names = REGISTRY[key]["outputs"]
    out = pd.DataFrame(np.nan, index=data.index, columns=names)
    if data.empty:
        return out
    if not data.index.is_monotonic_increasing or not data.index.is_unique:
        raise ValueError("時間索引需遞增且唯一")
    cols = ["open", "high", "low", "close", "volume"]
    if key in ("Correlation", "Beta"):
        cols.append("benchmark")
    valid = (
        np.isfinite(data[cols]).all(axis=1)
        & (data.volume >= 0)
        & (data.low > 0)
        & (data.high >= data.open)
        & (data.high >= data.close)
        & (data.low <= data.open)
        & (data.low <= data.close)
        & (data.index % seconds == 0)
    )
    if "benchmark" in cols:
        valid &= data.benchmark > 0
    good = data.loc[valid]
    if good.empty:
        return out
    # Never carry EMA state, cumulative flows or return differences across a gap.
    edges = np.flatnonzero(np.diff(good.index) != seconds) + 1
    for start, end in zip([0, *edges], [*edges, len(good)], strict=True):
        part = good.iloc[start:end]
        result = formula(key, part, p, seconds)
        columns = result if isinstance(result, tuple) else (result,)
        out.loc[part.index] = np.column_stack(columns)
    return out.replace([np.inf, -np.inf], np.nan)
