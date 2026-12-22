import base64
import gzip
import json

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from apps.api.main import create_app
from packages.backtest.model import Spec
from packages.price_action.engine import Engine, analyze
from packages.price_action.registry import REGISTRY
from packages.strategy.evaluate import evaluate
from packages.strategy.registry import REGISTRY as LIB
from packages.strategy.schema import Term

T = 1704067200
options = {"swing": 1, "bp": 10, "atr": 0}


def bars(prices):
    c = np.asarray(prices, dtype=float)
    return pd.DataFrame(
        dict(open=c, high=c + 0.1, low=c - 0.1, close=c, volume=c * 10),
        index=T + np.arange(len(c)) * 60,
    )


def trace(prices, **changes):
    return analyze(bars(prices), 60, options | changes, since=T)


def kinds(step):
    return {e["kind"] for e in step["events"]}


def test_delay():
    hist = trace([10, 11, 15, 14, 13, 10, 12, 16, 11, 12], swing=2)
    assert all("SwingHigh" not in kinds(r) for r in hist[:4])
    pivot = next(e for e in hist[4]["events"] if e["kind"] == "SwingHigh")
    assert pivot["formed_at"] == T + 120 and pivot["available_at"] == T + 300
    assert "HH" in kinds(hist[9]) and "SwingLow" in kinds(hist[7])


@pytest.mark.parametrize(("last", "key"), [(109, "FalseUp"), (110.25, "RetestUp")])
def test_zone(last, key):
    d = bars([100, 110, 100, 90, 100, 110, 100, 90, 100, 112, last])
    if key == "RetestUp":
        d.loc[T + 600, "low"] = 110
    hist = analyze(d, 60, options, since=T)
    a = hist[8]["values"]
    assert (a["resistance"], a["support"]) == (110.1, 89.9)
    assert a["duration"] == 1 and a["rangeWidth"] == pytest.approx(20.2)
    assert "BreakUp" in kinds(hist[9]) and key not in kinds(hist[9])
    assert key in kinds(hist[10])
    if key == "RetestUp":
        assert hist[10]["values"]["support"] == 110.1
        assert "FlipSupport" in kinds(hist[10])


@pytest.mark.parametrize(
    ("u", "v", "expected"),
    [
        (0, 0, "FlatChannel"),
        (2, 2, "UpChannel"),
        (-2, -2, "DownChannel"),
        (0.25, 1.25, "RisingWedge"),
        (-1.25, -0.25, "FallingWedge"),
        (-1, 1, "Converging"),
        (1, -1, "Expanding"),
    ],
)
def test_geometry(u, v, expected):
    prices = [
        100 + ((u + v) / 2) * i
        if i % 2 == 0
        else 120 + u * i
        if i % 4 == 1
        else 80 + v * i
        for i in range(13)
    ]
    hist = trace(prices)
    assert expected in kinds(hist[-1]) and not any(
        expected in kinds(x) for x in hist[:-1]
    )
    row = hist[-1]["values"]
    assert row["touches"] == 6 and row["error"] < 1e-9
    assert row["slopeHigh"] == pytest.approx(u) and row["slopeLow"] == pytest.approx(v)
    assert row["upper"] == pytest.approx(120.1 + u * 12)
    assert row["lower"] == pytest.approx(79.9 + v * 12)
    if "Wedge" in expected:
        assert "WedgeUp" in kinds(trace(prices + [160])[-1])
    bad = prices.copy()
    bad[5] += 20
    assert expected not in kinds(trace(bad, fit=0.01)[-1])


def test_lifetime_and_turn():
    hist = trace([100, 110, 100, 90, 100, 112, 102, 88] + [100] * 16, life=12)
    assert "BOSUp" in kinds(hist[5])
    assert {"CHoCHDown", "InvalidUp", "Downtrend"} <= kinds(hist[7])
    assert hist[-1]["values"]["trend"] == 0
    assert "InvalidDown" in kinds(hist[20])


def test_noise_and_gap():
    d = bars([100] * 40)
    d["high"] = d["low"] = 100
    assert not any(r["events"] for r in analyze(d, 60, {}, since=T))
    assert not any(
        "SwingHigh" in kinds(r) for r in trace([100, 100.01, 100] * 9, bp=50)
    )
    d = bars([100, 110, 100, 90, 100, 110, 100])
    r = analyze(d.drop(T + 180), 60, options, since=T)
    assert r[3]["gap"] and "Resistance" not in kinds(r[-1])
    d.loc[T, "low"] = 500
    with pytest.raises(ValueError):
        analyze(d, 60, options)


@pytest.mark.parametrize(
    "kw",
    [
        {"swing": 0},
        {"swing": True},
        {"atr": -1},
        {"factor": 1},
        {"window": "x"},
        {"life": 99999},
    ],
)
def test_bad(kw):
    with pytest.raises(ValueError):
        Term(key="PA", output="HH", params=kw)
    with pytest.raises(ValueError):
        Term(key="PA", output="__class__")


def test_replay():
    d = bars(100 + np.random.default_rng(33).normal(size=92).cumsum())
    full = analyze(d, 60, options, since=T)
    batch = analyze(d, 60, options)
    live = Engine(60, options)
    ids = set()
    for i, bar in enumerate(d.itertuples(name=None)):
        row, ev, dead, gap = live.push(*bar)
        assert full[i] == dict(
            time=bar[0], events=ev, values=row, invalidated=dead, gap=gap
        )
        assert all(row[k] == batch.iloc[i][k] for k in REGISTRY)
        for e in ev:
            assert (
                e["pattern_id"] not in ids
                and e["parameters"]
                and e["invalidation_rule"]
            )
            ids.add(e["pattern_id"])
            assert e["confirmed_at"] == e["available_at"] == bar[0] + 60
            assert all(
                e["formed_at"] <= x["time"] <= bar[0] for x in e["evidence_points"]
            )
        assert analyze(d.iloc[: i + 1], 60, options, since=T) == full[: i + 1]


def test_mtf():
    d = bars(np.repeat([100, 120, 110, 80, 102], 5))
    program = LIB["Structure"]["program"] | dict(
        entry=dict(
            op="gt",
            left=dict(key="PA", output="SwingHigh", frame="5m", params=options),
            right=0,
        ),
        exit=dict(op="lt", left=dict(key="close"), right=0),
    )
    s = Spec(
        symbol="TEST",
        frame="1m",
        start="2024-01-01",
        end="2024-01-01",
        source="test",
        strategy="Rules",
        program=program,
    )
    out = evaluate(d, s)[0]
    assert np.flatnonzero(out == 1).tolist() == [14, 15, 16, 17, 18]
    assert np.array_equal(out[:13], evaluate(d[:13], s)[0])


def test_archive(tmp_path):
    spec = dict(symbol="TEST", source="local-case", frame="1m")
    with TestClient(
        create_app(tmp_path),
        base_url="http://localhost",
        headers={"X-QuantLab": "research"},
    ) as c:
        csv = bars(100 + 10 * np.sin(np.arange(180) / 5)).to_csv(
            index_label="timestamp"
        )
        c.post(
            "/api/market/import",
            json=spec
            | dict(
                source="case",
                authorized=True,
                license_note="synthetic fixture",
                fmt="csv",
                content=base64.b64encode(csv.encode()).decode(),
            ),
        ).raise_for_status()
        history = (
            c.post("/api/chart/series", json=spec | dict(action={}))
            .raise_for_status()
            .json()["action"]
        )
        body = spec | dict(
            start="2024-01-01",
            end="2024-01-01",
            strategy="Rules",
            program=LIB["Structure"]["program"],
        )
        job = c.post("/api/backtests", json=body).raise_for_status().json()["id"]

        def read(i):
            res = c.get(f"/api/backtests/{i}/patterns.jsonl.gz").raise_for_status()
            return [
                json.loads(line) for line in gzip.decompress(res.content).splitlines()
            ]

        rows = read(job)
        assert any(r["events"] for r in rows)
        assert [r["events"] for r in rows] == [r["events"] for r in history]
        again = c.post(f"/api/backtests/{job}/repeat").json()["id"]
        assert read(again) == rows
        c.get(f"/api/backtests/{job}/orders.csv").raise_for_status()


def test_pin_engulf_and_volume():
    engine = Engine(60, options)
    for i in range(20):
        engine.push(T + i * 60, 100, 101, 99, 100, 5)
    a = engine.push(T + 1200, 100, 101.1, 96, 101, 20)[0]
    assert a["BullPin"] == a["LongLower"] == a["VolumeSurge"] == 1
    assert a["volumeRatio"] == 4
    b = engine.push(T + 1260, 102, 103, 98, 99, 5)[0]
    assert b["BearEngulf"] == 1 and b["BullEngulf"] == 0


def test_exhaustion_and_divergence():
    r = trace([100, 102, 104, 106, 108, 110, 110.5, 111, 111.5, 112, 112.5])
    assert r[-1]["values"]["WeakUp"] and r[-1]["values"]["slope"] > 0
    r = trace([100, 101, 102, 103, 104, 112, 110, 111, 113, 109])
    assert "BearDivergence" in kinds(r[-1])
    assert "BearDivergence" not in kinds(r[-2])
