"""Fixed, offline fixtures. Never touch a validation holdout or an exchange."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from apps.api.main import create_app
from apps.api.store import connect
from packages.backtest.engine import simulate
from packages.backtest.model import Spec
from packages.equity.rules import session, stamp
from packages.scanner import market_data, respond, scan
from packages.strategy.evaluate import evaluate
from packages.strategy.registry import REGISTRY, term

T = 1704067200


def build(n=300):
    rows = []
    for i in range(n):
        c = float(100 + i % 19)
        rows.append([T + i * 3600, c, c + 1, c - 1, c, 100])
    return dict(
        market="CRYPTO",
        symbol="TESTUSDT",
        source="binance",
        frame="1h",
        asof=T + n * 3600,
        rows=rows,
        program=REGISTRY["EMA"]["program"],
    )


def with_rule(p, entry):
    return p | dict(
        program=dict(
            name="Test",
            category="Fixture",
            entry=entry,
            exit=dict(op="not", children=[entry]),
        )
    )


def test_comparison_and_cross():
    p = build(11)
    condition = dict(left=term("close"), op="gt", right=109)
    assert scan(with_rule(p, condition))["status"] == "新觸發"
    assert scan(with_rule(build(12), condition))["status"] == "持續成立"
    assert scan(with_rule(build(20), condition))["status"] == "已失效"
    assert scan(with_rule(p, condition | dict(op="up")))["matched"]
    assert not scan(with_rule(p, condition | dict(consecutive=2)))["matched"]
    assert scan(with_rule(build(12), condition | dict(consecutive=2)))["matched"]
    assert scan(with_rule(p, condition | dict(op="between", right=105, high=110)))[
        "matched"
    ]


def test_mtf_cutoff_and_missing():
    p = with_rule(
        build(101),
        dict(
            op="and",
            children=[
                dict(op="gt", left=term("SMA", params={"n": 2}, frame="1d"), right=0),
                dict(op="gt", left=term("close", frame="4h"), right=0),
            ],
        ),
    )
    r = scan(p)
    assert r["checks"][0]["left"] == (p["rows"][95][4] + p["rows"][71][4]) / 2
    assert r["checks"][1]["left"] == p["rows"][99][4]
    assert scan(p | dict(rows=build(102)["rows"])) == r
    p["rows"][-1][1:5] = [200, 201, 199, 200]
    assert scan(p)["checks"] == r["checks"]
    assert scan(p | dict(asof=p["asof"] + 3600))["status"] == "過期"
    p["rows"].pop(76)
    assert respond(p)["status"] == "資料不足"


def test_warmup_hash_and_invalid():
    assert scan(build(5))["status"] == "資料不足"
    p = build()
    h = scan(p)["hash"]
    p["rows"][0][-1] += 1
    assert scan(p)["hash"] != h
    assert (
        respond(with_rule(p, dict(op="gt", left=term("UNKNOWN"), right=1)))["status"]
        == "不相容"
    )
    p["rows"].append(p["rows"][1])
    assert respond(p)["status"] == "資料不足"


def test_pair_time_alignment():
    p = with_rule(build(), dict(op="gt", left=term("Correlation"), right=0))
    p.update(settings={"reference": "OTHER"}, referenceRows=build()["rows"])
    assert scan(p)["value"] == pytest.approx(1)
    p["referenceRows"].pop()
    assert respond(p)["status"] == "資料不足"


@pytest.mark.parametrize("family", list(REGISTRY))
def test_matches_engine(family):
    p = build()
    p["program"] = REGISTRY[family]["program"]
    r = scan(p | dict(backtest=True))
    df, times, _ = market_data(p, p["asof"])
    s = Spec(
        symbol=p["symbol"],
        source=p["source"],
        strategy="Rules",
        program=p["program"],
        start="2024-01-01",
        end="2024-01-13",
        frame="1h",
    )
    signals, _ = evaluate(df, s)
    assert r["hits"] == list(df.index[signals == 1][-100:])
    assert r["stats"]["total"] == simulate(df, signals, s)["stats"]["total"]
    assert r["confirmed"] == times[-1]
    for e in r["events"]:
        assert e["formed_at"] <= e["confirmed_at"] <= times[-1]


@pytest.mark.parametrize("market", ["TW", "US"])
def test_stock_confirmation(market):
    start = date(2025, 3, 1)
    days = [start + timedelta(days=i) for i in range(60)]
    days = [d for d in days if session(market, d)]
    p = build()
    p.update(
        market=market,
        source="eq-file",
        frame="1d",
        symbol="TEST",
        rows=[[stamp(d), 100, 110, 90, 105, 1000] for d in days],
        asof=session(market, days[-1])[1] + 1799,
    )
    assert scan(p)["confirmed"] == session(market, days[-2])[1] + 1800
    p["asof"] += 1
    assert scan(p)["confirmed"] == p["asof"]
    p["rows"].pop(5)
    assert respond(p)["status"] == "資料不足"


def test_endpoint_no_account(tmp_path):
    with TestClient(create_app(tmp_path), base_url="http://localhost") as client:
        assert len(client.get("/api/scanner").json()["strategies"]) == 27
        assert client.post("/api/scanner", json=build()).status_code == 403
        r = client.post(
            "/api/scanner", json=build(), headers={"X-QuantLab": "research"}
        ).json()
        assert r["value"] == pytest.approx(scan(build())["value"])
        assert client.get("/api/trading").json()["mode"] == "RESEARCH"
        with connect(tmp_path) as db:
            assert db.execute("SELECT kind FROM exposures").fetchone()[0] == "scan"
