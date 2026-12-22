"""Offline deterministic inputs only. Formula checks do not call production rolling helpers."""

from math import log, sqrt
from statistics import correlation, covariance, mean, pstdev, stdev, variance

import numpy as np
import pandas as pd
import pytest

from packages.indicators.engine import calculate
from packages.indicators.pipeline import FrameCache, align, feature, resample
from packages.indicators.registry import REGISTRY, validate

T = 1704067200


def bars(size=300):
    i = np.arange(size)
    c = 50 + np.sin(i / 3) * 4 + np.cos(i / 5) + i * 0.01
    return pd.DataFrame(
        dict(
            open=c,
            high=c + 1,
            low=c - 1,
            close=c,
            volume=10 + i % 13,
            benchmark=85 + np.cos(i / 7) * 3 + i * 0.02,
        ),
        index=T + 60 * i,
    )


@pytest.mark.parametrize("key", list(REGISTRY))
def test_warmup_and_no_repaint(key):
    data = bars()
    m = REGISTRY[key]
    full = calculate(key, data, {}, 60)
    assert list(full.columns) == m["outputs"]
    assert full.dropna().index[0] == data.index[m["warmup"] - 1]
    assert np.isfinite(full.iloc[-1]).all()
    prefix = calculate(key, data.iloc[:151], {}, 60)
    pd.testing.assert_frame_equal(full.iloc[:151], prefix, check_exact=True)
    flat = data.copy()
    flat.loc[:, ["open", "high", "low", "close", "benchmark"]] = 3.0
    flat.volume = 0
    assert not np.isinf(calculate(key, flat, {}, 60)).any().any()
    data.loc[data.index[60:67], "close"] = np.nan
    data.loc[data.index[67], "volume"] = -1
    data.loc[data.index[68], "high"] = 0
    actual = calculate(key, data, {}, 60)
    assert actual.iloc[60:69].isna().all().all()
    pd.testing.assert_frame_equal(
        actual.iloc[69:], calculate(key, data.iloc[69:], {}, 60)
    )


def test_reference_formulas():
    data = bars(170)
    c = list(data.close)
    v = list(data.volume)
    b = list(data.benchmark)

    def read(key, **params):
        return calculate(key, data, params, 60).iloc[-1].tolist()

    def ma(x, n, alpha):
        result = [mean(x[:n])]
        for val in x[n:]:
            result.append(alpha * val + (1 - alpha) * result[-1])
        return result

    def weighted(x, n):
        return sum((i + 1) * x[-n + i] for i in range(n)) / (n * (n + 1) / 2)

    def returns(x):
        return [x[i] / x[i - 1] - 1 for i in range(1, len(x))]

    w = c[-20:]
    avg = mean(w)
    sd = pstdev(w)
    assert read("SMA") == pytest.approx([avg])
    assert read("Mean") == pytest.approx([avg])
    assert read("Std") == pytest.approx([sd])
    assert read("ZScore") == pytest.approx([(c[-1] - avg) / sd])
    assert read("WMA") == pytest.approx([weighted(w, 20)])
    diffs = [
        2 * weighted(c[:i], 8) - weighted(c[:i], 16)
        for i in range(len(c) - 3, len(c) + 1)
    ]
    assert read("HMA") == pytest.approx([weighted(diffs, 4)])
    ema = ma(c, 20, 2 / 21)[-1]
    assert read("EMA") == pytest.approx([ema])
    assert read("BB") == pytest.approx([avg + 2 * sd, avg, avg - 2 * sd])
    macd = [
        x - y for x, y in zip(ma(c, 12, 2 / 13)[14:], ma(c, 26, 2 / 27), strict=True)
    ]
    signal = ma(macd, 9, 0.2)[-1]
    assert read("MACD") == pytest.approx([macd[-1], signal, macd[-1] - signal])
    assert read("Donchian") == pytest.approx(
        [max(w) + 1, (max(w) + min(w)) / 2, min(w) - 1]
    )

    def mid(a, n):
        return (max(a[-n:]) + min(a[-n:])) / 2

    past = c[:-26]
    assert read("Ichimoku") == pytest.approx(
        [
            mid(c, 9),
            mid(c, 26),
            (mid(past, 9) + mid(past, 26)) / 2,
            mid(past, 52),
            past[-1],
        ]
    )
    diff = [c[i] - c[i - 1] for i in range(1, len(c))]
    tr = [2] + [max(2, 1 + abs(x)) for x in diff]
    assert read("ATR") == pytest.approx([ma(tr, 14, 1 / 14)[-1]])
    width = ma(tr, 20, 1 / 20)[-1] * 1.5
    assert read("KC") == pytest.approx([ema + width, ema, ema - width])
    assert read("Squeeze") == [
        int(avg + 2 * sd <= ema + width and avg - 2 * sd >= ema - width)
    ]
    gain = ma([max(x, 0) for x in diff], 14, 1 / 14)
    loss = ma([max(-x, 0) for x in diff], 14, 1 / 14)
    atr = ma(tr[1:], 14, 1 / 14)[-1]
    assert read("DMI") == pytest.approx([100 * gain[-1] / atr, 100 * loss[-1] / atr])
    dx = [100 * abs(g - ls) / (g + ls) for g, ls in zip(gain, loss, strict=True)]
    assert read("ADX") == pytest.approx([ma(dx, 14, 1 / 14)[-1]])
    rsi = [100 * g / (g + ls) for g, ls in zip(gain, loss, strict=True)]
    assert read("RSI") == pytest.approx([rsi[-1]])
    for key, x, margin in [("StochRSI", rsi, 0), ("Stochastic", c, 1)]:
        raw = []
        for i in range(len(x) - 4, len(x) + 1):
            q = x[i - 14 : i]
            raw.append(100 * (q[-1] - min(q) + margin) / (max(q) - min(q) + 2 * margin))
        k = [mean(raw[j : j + 3]) for j in range(3)]
        assert read(key) == pytest.approx([k[-1], mean(k)])
    assert read("WilliamsR") == pytest.approx([raw[-1] - 100])
    assert read("ROC") == pytest.approx([(c[-1] / c[-13] - 1) * 100])
    assert read("Momentum") == pytest.approx([c[-1] - c[-11]])
    assert read("CCI") == pytest.approx(
        [(w[-1] - avg) / (0.015 * mean(abs(x - avg) for x in w))]
    )
    assert read("VWAP") == pytest.approx(
        [sum(x * y for x, y in zip(v, c, strict=True)) / sum(v)]
    )
    assert read("VolumeMA") == pytest.approx([mean(v[-20:])])
    assert read("OBV") == [
        sum(v[i] if c[i] > c[i - 1] else -v[i] for i in range(1, len(c)))
    ]
    assert read("CMF") == pytest.approx([0])
    money = [v[i] * c[i] for i in range(-14, 0)]
    assert read("MFI") == pytest.approx(
        [100 * sum(money[i] for i in range(-14, 0) if c[i] > c[i - 1]) / sum(money)]
    )
    r = returns(c)
    y = returns(b)
    assert read("Returns") == pytest.approx([r[-1]])
    assert read("Correlation") == pytest.approx([correlation(r[-30:], y[-30:])])
    assert read("Beta") == pytest.approx(
        [covariance(r[-30:], y[-30:]) / variance(y[-30:])]
    )
    logret = [log(x + 1) for x in r]
    hv = [
        stdev(logret[i - 20 : i]) * sqrt(365 * 1440) * 100
        for i in range(len(logret) - 99, len(logret) + 1)
    ]
    assert read("HV") == pytest.approx([hv[-1]])
    assert read("VolPercentile") == pytest.approx([sum(v <= hv[-1] for v in hv)])


def test_trend_reversal_hand_calculation():
    d = bars(6)
    for k, x in enumerate([10, 11, 12, 13, 14, 8]):
        d.loc[d.index[k], ["open", "high", "low", "close"]] = [x, x + 1, x - 1, x]
    assert calculate("PSAR", d, {}, 60).iloc[1:, 0].tolist() == pytest.approx(
        [9, 9, 9.16, 9.4504, 15]
    )
    assert calculate("Supertrend", d, {"n": 2, "mult": 0.5}, 60).iloc[
        1:, 0
    ].tolist() == pytest.approx([12, 12, 12, 13, 10.25])


def test_confirmation_and_gap():
    data = bars(181)
    cache = FrameCache()
    hourly, warm, hit = feature(data, "v1", 60, "SMA", {"n": 2}, 3600, cache)
    assert not hit and warm == 2
    values = align(hourly, [T + 7199, T + 7200, T + 7500], 3600)
    assert pd.isna(values.iloc[0, 0])
    assert (
        values.iloc[1, 0]
        == values.iloc[2, 0]
        == pytest.approx(mean(data.close.iloc[[59, 119]]))
    )
    assert values.index[1] == T + 7200
    sparse = resample(data.drop(data.index[120]), 60, 3600)
    assert len(sparse) == 2
    assert (
        align(
            sparse.rename_axis("confirmed_at").set_axis(sparse.index + 3600),
            [T + 10800],
            3600,
        )
        .isna()
        .all()
        .all()
    )
    assert feature(data, "v1", 60, "SMA", {"n": 2}, 3600, cache)[2]
    assert not feature(data, "v1", 60, "SMA", {"n": 3}, 3600, cache)[2]
    assert not feature(data, "v2", 60, "SMA", {"n": 2}, 3600, cache)[2]


def test_invalid_parameters_and_missing():
    for key, p in [
        ("BB", {"mult": float("nan")}),
        ("PSAR", {"step": 0.3, "cap": 0.1}),
        ("MACD", {"fast": 50}),
        ("SMA", {"n": 2.2}),
        ("Volume Profile", {}),
    ]:
        with pytest.raises(ValueError):
            validate(key, p)
    data = bars(50).drop(index=[T + 600, T + 660])
    assert calculate("EMA", data, {"n": 4}, 60).iloc[10:13].isna().all().all()
    assert calculate("VWAP", data, {}, 60).iloc[10:].isna().all().all()
    assert calculate("RSI", bars(200), {"n": 200}, 60).isna().all().all()
