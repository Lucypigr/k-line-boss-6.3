import base64
import json
from math import sqrt
from unittest.mock import patch

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from apps.api.main import create_app
from apps.api.store import connect, migrate
from packages.backtest.engine import simulate
from packages.backtest.model import Spec, targets
from packages.backtest.stats import report

T = 1704067200


def spec(**kw):
    return Spec(
        **(
            dict(
                symbol="TEST",
                source="local-case",
                frame="1m",
                start="2024-01-01",
                end="2024-01-01",
                cash=1000,
                size=50,
                slip=0,
                spread=0,
                maker=0,
                taker=0,
                lot=1,
                participation=100,
            )
            | kw
        )
    )


def bars(prices, vol=100):
    return pd.DataFrame(
        dict(open=prices, high=prices, low=prices, close=prices, volume=vol),
        index=T + np.arange(len(prices)) * 60,
    )


def run(data, signals, **kw):
    results = [
        simulate(data, np.array(signals), spec(**kw, engine=x))
        for x in ("event", "vector")
    ]
    a, b = results
    pd.testing.assert_frame_equal(a["ledger"], b["ledger"])
    assert all(a[k] == b[k] for k in a if k != "ledger")
    assert (a["ledger"][["position", "cash"]] >= 0).all().all()
    cash, pos = 1000, 0
    for f in a["fills"]:
        q = f["qty"] * (1 if f["buy"] else -1)
        pos += q
        cash -= q * f["price"] + f["fee"]
        assert [cash, pos] == pytest.approx([f["cash"], f["position"]])
    return a


def test_hand_ledger_and_round_trips():
    result = run(bars([100, 100, 120, 100, 100, 90]), [1, 0, 0, 1, 0, 1])
    assert result["ledger"].cash.tolist() == [1000, 500, 1100, 1100, 600, 1050]
    assert result["stats"] == dict(
        result["stats"],
        trades=2,
        net=50,
        profit=100,
        loss=-50,
        avgWin=100,
        avgLoss=-50,
        winRate=0.5,
        payoff=2,
        factor=2,
        expectancy=25,
        holding=60,
    )
    assert result["fills"][0]["time"] == T + 60
    assert result["stats"]["annual"] is None
    assert result["stats"]["exposure"] == pytest.approx((0.5 + 500 / 1100) / 6)
    assert result["stats"]["drawdown"] == pytest.approx(50 / 1100)


def test_risk_manual():
    st, dd = report(
        np.array([110.0, 99.0, 99.0]), np.zeros(3), np.ones(3), [], [], 100, 86400
    )
    assert dd == pytest.approx([0, 0.1, 0.1])
    assert st["annual"] == pytest.approx(0.99 ** (365 / 3) - 1)
    assert st["calmar"] == pytest.approx(st["annual"] / 0.1)
    assert st["volatility"] == pytest.approx(0.1 * sqrt(365))
    assert st["duration"] == 172800
    assert st["sharpe"] == pytest.approx(0)
    assert st["sortino"] == pytest.approx(0)
    assert st["factor"] is None


def test_spread_fee_precision():
    r = run(bars([100, 100, 120]), [1, 0, 0], spread=20, slip=20, taker=100, tick=0.25)
    assert [x["price"] for x in r["fills"]] == [100.5, 119.5]
    assert r["stats"]["fees"] == pytest.approx(8.8)
    assert r["stats"]["slippage"] == pytest.approx(1.76)
    assert r["stats"]["spread"] == pytest.approx(0.88)
    assert r["stats"]["net"] == pytest.approx(67.2)


def test_partial_expiry_zero_volume():
    r = run(bars([100] * 6, [0, 2, 2, 10, 10, 10]), [1] * 6, ttl=3)
    assert [x["qty"] for x in r["fills"]] == [2, 2]
    assert r["orders"][0]["remaining"] == 1
    assert r["orders"][0]["reason"] == "expired"
    assert run(bars([100] * 3, 0), [1] * 3)["fills"] == []


def test_rejection():
    assert run(bars([100, 300]), [1, 1])["orders"][0]["reason"] == "cash"
    assert (
        run(bars([100, 100]), [1, 1], minimum=600)["orders"][0]["reason"] == "minimum"
    )


def test_limit():
    d = bars([100] * 4)
    d.loc[T + 120, "low"] = 98
    r = run(d, [1] * 4, order="limit", offset=100, maker=10)
    assert r["fills"][0]["maker"]
    assert r["fills"][0]["price"] == 99
    assert r["fills"][0]["fee"] == pytest.approx(0.495)
    assert not run(d, [1] * 4, order="limit", ttl=1, offset=100)["fills"]


@pytest.mark.parametrize(
    ("op", "policy", "expected", "ambiguous"),
    [
        (80, "stop", 80, False),
        (120, "stop", 120, False),
        (100, "stop", 90, True),
        (100, "worst", 75, True),
    ],
)
def test_barrier(op, policy, expected, ambiguous):
    d = bars([100, 100, op])
    d.loc[T + 120, ["low", "high"]] = [75, 125]
    r = run(d, [1] * 3, stop=10, take=10, policy=policy)
    assert r["fills"][-1]["price"] == expected
    assert bool(r["ambiguities"]) == ambiguous


@pytest.mark.parametrize("name", ["Hold", "SMA", "EMA", "Donchian", "RSI"])
def test_strategy_truncation(name):
    d = bars(100 + np.sin(np.arange(650) / 11) * 20)
    s = spec(strategy=name, signal_frame="5m")
    sig = targets(d, s)
    assert np.array_equal(sig[:487], targets(d.iloc[:487], s))
    if name != "Hold":
        assert (sig[:9] == -1).all()
    run(d, sig, slip=5, stop=3, take=6)


def test_gaps_and_constant():
    d = bars([100] * 4)
    r = run(d, [0] * 4)
    for field in ("sharpe", "sortino", "calmar", "expectancy", "winRate"):
        assert r["stats"][field] is None
    with pytest.raises(ValueError):
        simulate(d.drop(T + 60), np.zeros(3), spec())
    with pytest.raises(ValueError):
        spec(frame="1h", signal_frame="1m")
    with pytest.raises(ValueError):
        spec(slip=float("nan"))


def test_api_repeat_and_cancel(tmp_path):
    root = "/api/backtests"
    with TestClient(
        create_app(tmp_path),
        base_url="http://localhost",
        headers={"X-QuantLab": "research"},
    ) as c:

        def seed(price):
            csv = "timestamp,open,high,low,close,volume\n" + "".join(
                f"{T + i * 60},{price},{price},{price},{price},100\n" for i in range(10)
            )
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

        seed(100)
        body = spec(strategy="Hold").model_dump(mode="json")
        c.post(root, json=body).raise_for_status()
        assert c.get(root).json()[0]["status"] == "done"
        seed(110)
        c.post(root + "/1/repeat").raise_for_status()
        for file in (
            "report.json",
            "bars.json",
            "ledger.csv",
            "fills.csv",
            "orders.csv",
        ):
            assert (
                c.get(root + "/1/" + file).raise_for_status().content
                == c.get(root + "/2/" + file).raise_for_status().content
            )
        c.post(root, json=body).raise_for_status()
        assert (
            c.get(root + "/1/report.json").json()["hash"]
            != c.get(root + "/3/report.json").json()["hash"]
        )
        with patch("apps.api.backtest.work"):
            c.post(root, json=body).raise_for_status()
            assert c.post(root, json=body).status_code == 409
            c.post(root + "/4/cancel").raise_for_status()
        from apps.api.backtest import work

        with connect(tmp_path) as db:
            snap = json.loads(
                db.execute("SELECT snapshot FROM runs WHERE id=4").fetchone()[0]
            )
        work(tmp_path, 4, Spec(**body), snap)
        assert c.get(root).json()[0]["status"] == "cancelled"
        assert c.get(root + "/4/report.json").status_code == 409
        with connect(tmp_path) as db, db:
            db.execute("UPDATE runs SET status='running' WHERE id=4")
        migrate(tmp_path)
        assert c.get(root).json()[0]["status"] == "interrupted"


def test_hold_quote_gap_and_same_bar_exit():
    r = run(bars([100, 300, 310]), [1, 1, 1], strategy="Hold", size=100)
    assert r["fills"][0]["qty"] == 3
    d = bars([100] * 3)
    d.loc[T + 60, ["low", "high"]] = [89, 110]
    result = run(d, [1] * 3, take=10, stop=10)
    assert result["ambiguities"] == [T + 60]
    assert result["ledger"].equity.tolist() == [1000, 950, 950]


def test_confirmed_only():
    d = bars(100 + np.arange(180))
    sig = targets(d, spec(strategy="SMA", signal_frame="5m", fast=2, slow=3))
    assert np.flatnonzero(sig >= 0).tolist() == list(range(14, 180, 5))
    assert simulate(d, sig, spec())["fills"][0]["time"] == T + 15 * 60


def test_partial_protective_exit():
    d = bars([100, 100, 85, 80, 80], [100, 2, 3, 5, 5])
    r = run(d, [1] * 5, stop=10)
    assert [x["qty"] for x in r["fills"]] == [5, 2, 3]
    assert r["trades"][0]["net"] == -90
