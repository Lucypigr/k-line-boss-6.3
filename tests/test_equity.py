import base64
import time
from datetime import date, timedelta
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from apps.api.equities import sync
from apps.api.main import create_app
from apps.api.store import connect, migrate
from packages.backtest.engine import simulate
from packages.backtest.model import Spec
from packages.equity.providers import month, parse_day
from packages.equity.rules import fees, limits, session, settle, stamp, tick
from packages.equity.store import Action, adjusted, contiguous, freeze, read, save
from packages.research.space import Plan
from packages.validation.engine import Sample

D = date.fromisoformat


def test_time():
    assert parse_day("114/01/02") == D("2025-01-02")
    assert session("TW", D("2025-01-23")) is None
    assert session("US", D("2025-01-09")) is None
    assert session("US", D("2025-03-07"))[0] % 86400 == 14.5 * 3600
    assert session("US", D("2025-03-10"))[0] % 86400 == 13.5 * 3600
    assert session("US", D("2025-11-28"))[1] % 86400 == 18 * 3600
    assert settle("TW", D("2025-01-22")) == D("2025-01-24")
    assert settle("US", D("2024-05-24")) == D("2024-05-29")
    assert settle("US", D("2024-05-28")) == D("2024-05-29")
    with pytest.raises(ValueError):
        session("TW", D("2023-01-01"))


def test_fees():
    assert fees("TW", "stock", D("2025-01-02"), False, 1000, 100000) == (142, 300)
    assert fees("TW", "ETF", D("2025-01-02"), False, 1000, 100000) == (142, 100)
    assert fees("US", "stock", D("2025-05-13"), False, 100, 10000) == pytest.approx(
        (1, 0.30)
    )
    assert fees("US", "stock", D("2025-05-14"), False, 100, 10000) == pytest.approx(
        (1, 0.02)
    )
    assert limits("stock", 970) == (873, 1065)
    assert [tick("TW", "stock", p) for p in [9, 10, 50, 100, 500, 1000]] == [
        0.01,
        0.05,
        0.1,
        0.5,
        1,
        5,
    ]


def test_tpex_units():
    assert (
        list(
            month(
                '{"tables":[{"title":"6488","fields":["日期","成交張數"],"data":[["114/02/03","1,200","0","11","12","10","11"]]}]}',
                "TPEX",
                "6488",
            )
        )[0][1][-1]
        == 1200000
    )


def series(m="TW", events=(), prices=(100, 100, 100, 100, 100), vol=1000000):
    dates = [D("2025-03-03") + timedelta(days=i) for i in range(len(prices))]
    df = pd.DataFrame(
        [[p, p + 1, p - 1, p, vol] for p in prices],
        index=[stamp(d) for d in dates],
        columns=["open", "high", "low", "close", "volume"],
        dtype=float,
    )
    df.attrs["eq"] = dict(
        market=m,
        asset="stock",
        events=[Action(source="fixture", **e).model_dump(mode="json") for e in events],
    )
    return df


def run(df, signals, **kw):
    s = Spec(
        symbol="TEST",
        source="eq-TEST-file",
        frame="1d",
        strategy="Hold",
        cash=110000,
        slip=0,
        spread=0,
        taker=0,
        maker=0,
        start="2025-03-03",
        end="2025-03-07",
        **kw,
    )
    results = [
        simulate(df, np.array(signals), s.model_copy(update={"engine": k}))
        for k in ("event", "vector")
    ]
    a, b = results
    assert a["fills"] == b["fills"] and a["ledger"].equals(b["ledger"])
    return a


def test_dividend_settlement():
    df = series(
        events=[dict(kind="cash", ex="2025-03-05", pay="2025-03-06", amount=2)],
        prices=[100, 100, 98, 98, 98],
    )
    r = run(df, [1, 0, 1, 1, 1])
    assert r["fills"][0]["qty"] == 1000 and r["fills"][1]["tax"] == 294
    assert r["ledger"].cash.tolist() == [110000, 9858, 9858, 11858, 109425]
    assert r["ledger"].receivable.tolist() == [0, 0, 99567, 97567, 0]
    assert r["trades"][0]["net"] == -575
    assert adjusted(df).close.tolist() == [100] * 5
    assert contiguous(df.iloc[:2]).equals(contiguous(df).iloc[:2])


@pytest.mark.parametrize(
    ("kind", "ratio"), [("split", 2), ("stock", 2), ("reverse", 0.5)]
)
def test_cost_basis(kind, ratio):
    df = series(
        "US",
        [dict(kind=kind, ratio=ratio, ex="2025-03-05")],
        [100, 100, 100 / ratio, 100 / ratio, 100 / ratio],
    )
    r = run(df, [1] * 5, size=80)
    assert r["corporate"][0]["average"] == 100 / ratio
    assert r["ledger"].equity.iloc[-1] == r["ledger"].equity.iloc[1]
    assert r["ledger"].position.iloc[-1] == 880 * ratio


def test_limits():
    assert not run(series(prices=[100, 110, 110, 110, 110]), [1] * 5)["fills"]
    assert not run(series(vol=0), [1] * 5)["fills"]
    assert not run(series(), [1] * 5, size=5)["fills"]
    assert (
        run(
            series(
                events=[dict(kind="exception", ex="2025-03-04")],
                prices=[100, 110, 110, 110, 110],
            ),
            [1] * 5,
            size=100,
        )["orders"][0]["reason"]
        == "cash"
    )


def test_split_precision_and_dupes():
    with pytest.raises(ValueError, match="零股"):
        run(series(events=[dict(kind="stock", ratio=1.1, ex="2025-03-05")]), [1] * 5)
    with pytest.raises(ValueError):
        Action(kind="cash", source="test", ex="2025-03-05", pay="2025-02-28", amount=5)


def test_versions_halt_and_freeze(tmp_path):
    migrate(tmp_path)
    with connect(tmp_path) as db, db:
        sync(db, "TW", [("TWSE", "1234", "測試", "stock", "", "")])
        security = db.execute("select * from securities").fetchone()
        rows = [
            (D(d), [100, 101, 99, 100, 10000])
            for d in ("2025-03-07", "2025-03-11", "2025-03-12")
        ]
        v = save(tmp_path, db, security, "file", rows)
        assert v["gaps"] == 1
        assert save(tmp_path, db, security, "file", rows) == v
        s = SimpleNamespace(source=v["source"], frame="1d", symbol="1234")
        a, b = stamp(rows[0][0]), stamp(D("2025-03-13"))
        with pytest.raises(ValueError):
            freeze(db, s, a, b)
        events = [dict(kind="halt", ex="2025-03-10", source="fixture")]
        v2 = save(tmp_path, db, security, "file", [], events)
        assert v["hash"] != v2["hash"] and not v2["gaps"]
        snap = freeze(db, s, a, b)
        sample = Sample(
            tmp_path,
            SimpleNamespace(start=rows[0][0]),
            SimpleNamespace(symbol="1234", frame="1d", reference=None),
            snap,
            D("2025-03-13"),
        )
        assert sample.bound(4) == 1
        assert len(read(tmp_path, v)) == 3
        with pytest.raises(ValueError):
            save(tmp_path, db, security, "file", [], events * 2)
        with pytest.raises(ValueError):
            save(
                tmp_path,
                db,
                security,
                "file",
                [],
                events + [dict(kind="delist", ex="2025-03-11", source="fixture")],
            )
        with pytest.raises(ValueError):
            read(tmp_path, v2 | dict(asset="ETF"))


def test_separate_currency():
    with pytest.raises(ValueError, match="跨幣別"):
        Plan(
            hypothesis="test",
            markets=[
                dict(source=s, symbol="AA", frame="1d")
                for s in ("eq-NYSE-file", "eq-TWSE-file")
            ],
            strategies=["EMA"],
            start="2025-01-01",
            validation="2025-03-01",
            holdout="2025-06-01",
            end="2025-12-01",
        )


def test_stock_study(tmp_path):
    with TestClient(
        create_app(tmp_path),
        base_url="http://localhost",
        headers={"X-QuantLab": "research"},
    ) as client:
        stock = dict(venue="NYSE", symbol="TEST", name="CI Test", asset="ETF")
        url = "/api/equity/US"
        assert client.post(url + "/register", json=stock).is_success
        csv = ["date,open,high,low,close,volume"]
        for i in range(365):
            d = D("2025-01-01") + timedelta(days=i)
            if session("US", d):
                p = 100 + round(10 * np.sin(i / 3))
                csv.append(f"{d},{p},{p + 2},{p - 2},{p},1000000")
        req = stock | dict(
            license="CI TEST",
            content=base64.b64encode("\n".join(csv).encode()).decode(),
        )
        assert client.post(url + "/save", json=req).status_code == 422
        assert client.post(url + "/save", json=req | dict(authorized=True)).is_success
        market = dict(symbol="TEST", source="eq-NYSE-file", frame="1d")
        chart = client.post(
            "/api/chart/series",
            json=market | dict(action={}, studies=[dict(key="SMA", params=dict(n=3))]),
        ).json()
        assert chart["missing"] == 0 and len(chart["action"]) == 250
        assert (
            chart["studies"][0]["confirmed_at"][2]
            == chart["bars"][2]["time"] + 21.5 * 3600
        )
        plan = dict(
            hypothesis="CI stock",
            markets=[market],
            strategies=["EMA"],
            start="2025-01-01",
            validation="2025-07-01",
            holdout="2025-10-01",
            end="2025-12-31",
            axes=[dict(path="EMA.left.n", values=[4, 7, 10])],
        )
        j = client.post("/api/research", json=plan).json()["id"]
        for _ in range(300):
            r = client.get(f"/api/research/{j}").json()
            if r["status"] == "done":
                break
            time.sleep(0.15)
        assert r["status"] == "done"
        lock = client.post(
            "/api/evidence",
            json=dict(
                experiment=j,
                hypothesis="CI stock",
                final="2025-11-15",
                train=90,
                test=30,
                draws=100,
            ),
        )
        assert lock.is_success, lock.text
        route = "/api/evidence/" + str(lock.json()["id"])
        token = client.get(route).json()["hash"]
        for stage in ["study", "oos", "final"]:
            assert client.post(route + "/" + stage, params=dict(token=token)).is_success
            report = client.get(route).json()
            assert report["stage"] == stage, report["error"]
        assert report["result"]["walk"]["curve"]
        assert report["risks"]


def test_incremental_authorized_import(tmp_path, monkeypatch):
    import duckdb

    from apps.api import equities

    monkeypatch.setenv("APCA_API_SECRET_KEY", "sentinel-not-logged")
    calls = []

    def feed(venue, symbol, a, b):
        calls.append((a, b))
        return [(a, [100, 101, 99, 100, 10000])]

    monkeypatch.setattr(equities, "history", feed)
    with TestClient(
        create_app(tmp_path),
        base_url="http://localhost",
        headers={"X-QuantLab": "research"},
    ) as c:
        stock = dict(venue="TPEX", symbol="4999", name="測試")
        url = "/api/equity/TW"
        c.post(url + "/register", json=stock)
        for last in ("03", "04", "04"):
            assert c.post(
                url + "/save",
                json=stock | dict(start="2025-03-03", end="2025-03-" + last),
            ).is_success
        assert [v[0].day for v in calls] == [3, 4]
        info = c.get(url)
        assert "sentinel-not-logged" not in info.text
        assert len(info.json()["datasets"][0]["history"]) == 2
        target = tmp_path / "daily.parquet"
        with duckdb.connect() as con:
            con.from_df(
                pd.DataFrame(
                    dict(
                        date=["2025-03-03", "2025-03-04"],
                        open=99,
                        high=100,
                        low=97,
                        close=98,
                        volume=12000,
                    )
                )
            ).write_parquet(str(target))
        assert c.post(
            url + "/save",
            json=stock
            | dict(
                fmt="parquet",
                license="CI synthetic",
                authorized=True,
                content=base64.b64encode(target.read_bytes()).decode(),
            ),
        ).is_success
        assert len(c.get(url).json()["datasets"]) == 2
        assert c.post(
            url + "/save",
            json=stock
            | dict(
                feed="file",
                events=[
                    dict(
                        kind="rename", ex="2025-03-04", source="fixture", previous="OLD"
                    )
                ],
            ),
        ).is_success
        assert c.get(url + "?q=OLD").json()["items"][0]["symbol"] == "4999"


def test_daily_range_and_price_grid():
    df = series()
    df.loc[df.index[2], "low"] = 100
    r = run(df, [1, 0, 0, 0, 0])
    assert r["ledger"].low.tolist() == df.low.tolist()
    assert r["ledger"].cash.iloc[2] == 9858
    assert r["ledger"].cash.iloc[4] == 109416


def test_iex_backend(monkeypatch):
    import os
    from datetime import UTC, datetime

    from packages.equity import providers

    monkeypatch.setattr(providers, "_credentials", ())
    for key in providers.KEYS:
        monkeypatch.setenv(key, "fixture")
    providers.configure()
    assert providers.configured() and all(k not in os.environ for k in providers.KEYS)

    def check(url, headers, params, timeout):
        assert url == "https://data.alpaca.markets/v2/stocks/TEST/bars"
        assert params["feed"] == "iex" and params["adjustment"] == "raw"
        assert headers["APCA-API-SECRET-KEY"] == "fixture"
        return SimpleNamespace(
            status_code=200,
            json=lambda: dict(
                symbol="TEST",
                bars=[dict(t="2025-01-03T05:00:00Z", o=10, h=11, l=9, c=10, v=100)],
            ),
        )

    monkeypatch.setattr(providers.httpx, "get", check)
    provider = providers.DailyProvider("NYSE", "IEX")
    bars = list(
        provider.bars(
            "TEST",
            "1d",
            datetime(2025, 1, 3, tzinfo=UTC),
            datetime(2025, 1, 4, tzinfo=UTC),
        )
    )
    assert bars[0].available_at == datetime(2025, 1, 3, 21, 30, tzinfo=UTC)
