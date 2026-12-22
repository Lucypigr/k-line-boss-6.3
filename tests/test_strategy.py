import base64

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from apps.api.main import create_app
from packages.backtest.engine import simulate
from packages.backtest.model import Spec
from packages.indicators.registry import REGISTRY as indicators
from packages.strategy.evaluate import evaluate
from packages.strategy.registry import REGISTRY, term
from packages.strategy.registry import test as cond
from packages.strategy.schema import identity

T = 1704067200
C = term("close")


def spec(key="Hold", **updates):
    return Spec(
        symbol="TEST",
        source="local-case",
        start="2024-01-01",
        end="2024-01-01",
        frame="1m",
        strategy="Rules",
        program=REGISTRY[key]["program"] | updates,
    )


def bars(n=480):
    i = np.arange(n)
    c = 100 + 10 * np.sin(i / 7) + i / 100
    return pd.DataFrame(
        dict(open=c, high=c + 1, low=c - 1, close=c, volume=2000 + i % 19),
        index=T + i * 60,
    )


@pytest.mark.parametrize("key", REGISTRY)
def test_templates(key):
    s = spec(key)
    assert identity(s) == identity(Spec.model_validate_json(s.model_dump_json()))
    data = bars()
    a, explain = evaluate(data, s)
    assert np.array_equal(a[:333], evaluate(data.iloc[:333], s)[0])
    r = simulate(data, a, s)
    explain(r, T)
    v = simulate(data, a, s.model_copy(update={"engine": "vector"}))
    assert r["fills"] == v["fills"]
    assert r["ledger"].equals(v["ledger"])
    for o in r["orders"]:
        assert o["checks"] and o["confirmed_at"] == o["time"]


def test_indicator_outputs():
    d = bars()
    for k, meta in indicators.items():
        raw = spec().model_dump()
        raw["program"]["entry"] = cond(term(k, meta["outputs"][0]), "gt", -1e12)
        s = (
            Spec(
                **raw,
            )
            if "benchmark" not in meta["inputs"]
            else Spec(**(raw | dict(reference="OTHER")))
        )
        assert (evaluate(d, s, d)[0] == 1).any(), k


def test_closed_only_and_unknown_not():
    s = spec(
        entry=dict(
            op="not", children=[cond(term("SMA", frame="5m", params={"n": 2}), "lt", 1)]
        )
    )
    d = bars(25)
    assert evaluate(d, s)[0].tolist() == [-1] * 9 + [1] * 16
    assert evaluate(d.drop(T + 60), s)[0].tolist() == [-1] * 13 + [1] * 11


def test_nested():
    d = bars(70)
    x = d.close
    for op, expected in [
        ("up", (x > 100) & (x.shift() <= 100)),
        ("down", (x < 100) & (x.shift() >= 100)),
    ]:
        s = spec(
            entry=dict(
                op="and",
                children=[
                    dict(op="or", children=[cond(C, op, 100), cond(C, "lt", 0)]),
                    dict(**cond(C, "between", 80), high=120, consecutive=2),
                ],
            )
        )
        assert np.array_equal(evaluate(d, s)[0] == 1, expected)
    s = spec(
        entry=cond(C, "gt", term("close", lag=1, roll="max", window=4)),
        filters=cond(term("volume"), "gt", 2004),
    )
    assert np.array_equal(
        evaluate(d, s)[0] == 1, (x > x.rolling(4).max().shift()) & (d.volume > 2004)
    )


@pytest.mark.parametrize(
    "entry",
    [
        cond(term("__class__"), "gt", 0),
        cond(C, "eval", 0),
        cond(C, "gt", "os.system('ls')"),
        cond(term("SMA", params={"n": -1}), "lt", 0),
        cond(term("SMA", params={"n": True}), "lt", 0),
        cond(term("open", lag=-1), "gt", 1),
        cond(term("Beta"), "gt", 1),
        cond(term("EMA", output="bogus"), "lt", 0),
        cond(C, "between", 2) | {"high": 1},
        dict(op="not", children=[]),
        cond(C, "gt", 1) | {"shell": "echo"},
        dict(op="and", children=[cond(C, "gt", 1)] * 13),
    ],
)
def test_reject(entry):
    with pytest.raises(ValueError):
        spec(entry=entry)


def test_budgets():
    node = cond(C, "gt", 1)
    for _ in range(6):
        node = dict(op="not", children=[node])
    with pytest.raises(ValueError):
        spec(entry=node)
    with pytest.raises(ValueError, match="運算量"):
        evaluate(
            bars(40000), spec(entry=cond(term("WMA", params={"n": 2000}), "gt", 0))
        )


def test_risk():
    d = bars(10)
    for args, reason in [(dict(cooldown=3), "cooldown"), (dict(perDay=1), "frequency")]:
        s = spec(**args)
        r = simulate(d, np.array([1, 0] * 5), s)
        assert r["orders"][2]["reason"] == reason
        assert r["fills"][0]["fee"] > 0
    r = simulate(d, np.ones(10), spec(maxHold=2))
    assert r["orders"][1]["kind"] == "timeout" and r["orders"][1]["bar"] == 3


def test_archive_and_compare(tmp_path):
    with TestClient(
        create_app(tmp_path),
        base_url="http://localhost",
        headers={"X-QuantLab": "research"},
    ) as c:
        a = "/api/strategies"
        b = "/api/backtests"
        csv = bars().to_csv(index_label="timestamp")
        c.post(
            "/api/market/import",
            json=dict(
                symbol="TEST",
                source="case",
                frame="1m",
                authorized=True,
                license_note="synthetic test",
                fmt="csv",
                content=base64.b64encode(csv.encode()).decode(),
            ),
        ).raise_for_status()
        for raw in ['{"n":1,"n":2}', '{"n":1e999}', "[" * 2000 + "]" * 2000]:
            assert c.post(a + "/validate", content=raw).status_code == 422
        assert c.post(a + "/validate", content=" " * 65537).status_code == 413
        x = spec().model_dump(mode="json")
        assert c.post(a + "/validate", json=x).json()["spec"] == x
        first = c.post(a, json=dict(spec=x)).json()
        x["revision"] = first["id"]
        job = c.post(b, json=x).json()["id"]
        report = c.get(f"{b}/{job}/report.json").raise_for_status().json()
        y = spec("EMA").model_dump(mode="json")
        body = dict(spec=y, parent=first["id"])
        v = c.post(a, json=body).json()
        assert v["version"] == 2 and v["info"]["ruleHash"] != first["info"]["ruleHash"]
        assert c.post(a, json=body).status_code == 409
        assert c.post(b, json=y | dict(revision=first["id"])).status_code == 409
        assert c.post(f"{b}?match={job}", json=y | dict(slip=5)).status_code == 409
        assert c.post(f"{b}?match={job}", json=y).status_code == 202
        c.post(a + "/favorite?key=Hold").raise_for_status()
        assert c.get(a).json()["stars"] == ["Hold"]
        c.delete(f"{a}/{first['book']}").raise_for_status()
        assert not c.get(a).json()["versions"]
        repeat = c.post(f"{b}/{job}/repeat").json()["id"]
        assert report["fills"] == c.get(f"{b}/{repeat}/report.json").json()["fills"]


@pytest.mark.parametrize(
    "case,reason",
    [("cold", "資料不足"), ("never", "進場條件未成立"), ("minimum", "風控")],
)
def test_no_trade_diagnosis(case, reason):
    s = (
        spec("SMA")
        if case == "cold"
        else spec(entry=cond(C, "gt", 1000))
        if case == "never"
        else spec().model_copy(update={"minimum": 100000})
    )
    d = bars(9)
    signals, explain = evaluate(d, s)
    result = simulate(d, signals, s)
    explain(result, T)
    assert not result["fills"] and reason in result["diagnosis"]["reason"]
