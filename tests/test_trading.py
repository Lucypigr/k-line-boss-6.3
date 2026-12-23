"""Offline books and transport doubles only. Never send network orders."""

import json
import time

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from apps.api.evidence import VERSION, setup_evidence
from apps.api.main import create_app
from apps.api.store import connect, migrate
from apps.api.trading import Command, Desk
from apps.api.trading.book import marks, pending
from apps.api.trading.venue import Binance, Block, D, ms
from packages.backtest.model import Spec
from packages.strategy.schema import digest


class Feed:
    bid = "99"
    seq = 1
    lag = 0
    test = True
    buys = 0

    def quote(self, symbol):
        return dict(
            symbol=symbol,
            ask="100",
            bid=self.bid,
            askQty=".5",
            bidQty="1",
            at=ms() - self.lag,
            update=self.seq,
            base="BTC",
            quote="USDT",
            step=".01",
            tick=".1",
            minQty=".01",
            maxQty="1000",
            minPrice="1",
            maxPrice="9999",
            minimum="5",
            maximum="0",
        )

    def bars(self, s):
        idx = range(
            int(time.time()) // 60 * 60 - 60000, int(time.time()) // 60 * 60, 60
        )
        return pd.DataFrame(
            dict(
                open=range(1, 1001),
                close=range(1, 1001),
                high=range(1, 1001),
                low=range(1, 1001),
                volume=100.0,
            ),
            index=idx,
            dtype=float,
        )

    def account(self):
        return "9999", dict(
            USDT=dict(free="9949.95" if self.buys else "10000", locked="0"),
            BTC=dict(free=".5" if self.buys else "0", locked="0"),
        )

    def open_orders(self, symbol):
        return []

    def submit(self, o):
        self.buys += 1
        raise TimeoutError("never log")

    def lookup(self, o):
        return dict(
            clientOrderId=o["id"],
            orderId=4,
            symbol=o["symbol"],
            side=o["side"],
            origQty=o["qty"],
            price=o["limit"],
            executedQty=".5",
            status="FILLED",
        )

    def fills(self, o, ex):
        t = dict(
            id=9,
            orderId=ex,
            isBuyer=True,
            symbol=o["symbol"],
            qty=".5",
            price="100",
            quoteQty="50",
            commission=".05",
            commissionAsset="USDT",
            time=ms(),
        )
        return [t, t]


def run(d, a, **kw):
    d.run(Command(action=a, session=d.session, **kw))


@pytest.fixture
def desk(tmp_path):
    migrate(tmp_path)
    setup_evidence(tmp_path)
    d = Desk(tmp_path, public=Feed())
    d.start()
    yield d
    d.close()


def arm(d, **kw):
    run(d, "select", mode="PAPER", **kw)
    run(d, "arm", approval=d.code or "")


def trade(d, side="BUY", qty=".5", price="100", tif="IOC"):
    run(
        d,
        "preview",
        side=side,
        qty="0" + qty if qty.startswith(".") else qty,
        price=price,
        tif=tif,
    )
    token = d.ticket["id"]
    run(d, "confirm", token=token)
    return token


def test_conservation(desk):
    arm(desk)
    token = trade(desk)
    with pytest.raises(Block):
        run(desk, "confirm", token=token)
    trade(desk, price="100")
    assert desk.b["orders"][-1]["status"] == "EXPIRED"
    trade(desk, "SELL", price="99")
    b = desk.b
    assert D(b["cash"]) == D("9999.4005") and D(b["position"]) == 0
    assert D(b["realized"]) == D(marks(b, desk.q)["pnl"]) == D("-.5995")
    assert D(b["fees"]["USDT"]) == D(".0995") and b["rounds"] == 1
    run(desk, "select")
    assert not desk.active and not desk.b
    run(desk, "select", mode="PAPER")
    assert desk.b == b and not desk.active


def test_partial_cancel_and_stop(desk):
    arm(desk)
    token = trade(desk, qty="1", tif="GTC")
    desk.tick()
    assert pending(desk.b)["filled"] == "0.5"
    run(desk, "cancel", token=token)
    assert not pending(desk.b)
    trade(desk, price="95", tif="GTC")
    run(desk, "stop")
    assert not pending(desk.b) and not desk.active


@pytest.mark.parametrize(
    "side,qty,price",
    [
        ("SELL", "0.1", "99"),
        ("BUY", "0.001", "99"),
        ("BUY", "1", "100.01"),
        ("BUY", "2", "100"),
        ("BUY", "0.5", "103"),
        ("BUY", "0.02", "99"),
    ],
)
def test_restrictions(desk, side, qty, price):
    arm(desk)
    with pytest.raises(Block):
        trade(desk, side, qty, price)
    assert not desk.b["orders"]


def test_caps_and_cash(desk):
    arm(desk, cap=60, position=60)
    trade(desk)
    with pytest.raises(Block, match="持倉"):
        trade(desk)
    desk.b["cash"] = "20"
    desk.b["initial"] = "20"
    with pytest.raises(Block, match="資金"):
        trade(desk)


def test_outage_loss_and_session(desk):
    arm(desk, loss=1)
    trade(desk)
    desk.public.bid = "92"
    with pytest.raises(Block, match="損失"):
        run(desk, "refresh")
    assert not desk.active
    desk.public.lag = 6000
    with pytest.raises(Block, match="報價"):
        run(desk, "arm")
    desk.public.lag = 0
    desk.public.bid = "99"
    run(desk, "arm")
    desk.deadline = 0
    with pytest.raises(Block):
        run(desk, "beat")
    assert not desk.active


def test_no_real_in_ci(monkeypatch):
    monkeypatch.setenv("CI", "1")
    with pytest.raises(Block, match="測試環境"):
        Binance(credentials=("dummy", "dummy")).account()


def test_recovery_after_lost_ack(tmp_path):
    migrate(tmp_path)
    setup_evidence(tmp_path)
    g = Feed()
    d = Desk(tmp_path, g, "TESTNET")
    d.start()
    try:
        arm(d)
        run(d, "preview", qty="0.5", price="100")
        with pytest.raises(Block, match="資料或連線"):
            run(d, "confirm", token=d.ticket["id"], approval="BUY BTCUSDT 0.5 @ 100")
        assert not d.active and pending(d.b)["status"] == "UNKNOWN"
    finally:
        d.close()
    d = Desk(tmp_path, g, "TESTNET")
    d.start()
    try:
        assert not d.active and d.c.mode == "RESEARCH"
        run(d, "select", mode="PAPER")
        run(d, "refresh")
        assert len(d.b["fills"]) == 1 and g.buys == 1 and not pending(d.b)
        assert not d.active
        with pytest.raises(Block):
            run(d, "arm", approval="bad")
    finally:
        d.close()


def test_strategy_tick(desk, monkeypatch):
    moment = int(time.time()) // 60 * 60 + 3
    monkeypatch.setattr(time, "time", lambda: moment)
    monkeypatch.setattr(time, "time_ns", lambda: moment * 10**9)
    arm(desk, strategy="EMA")
    desk.tick()
    assert not desk.b["orders"]
    desk.b["last"] -= 60
    desk.tick()
    desk.tick()
    assert len(desk.b["orders"]) == 1
    with pytest.raises(Block):
        trade(desk)


def test_default_off_and_evidence_gate(desk):
    with pytest.raises(Block):
        run(desk, "select", mode="LIVE_MANUAL")
    desk.profile = "LIVE_AUTO"
    with pytest.raises(Block, match="提名"):
        run(desk, "select", mode="LIVE_AUTO", strategy="EMA")
    nominate_fixture(desk)
    with pytest.raises(Block, match="平倉"):
        run(desk, "select", mode="LIVE_AUTO", strategy="e1")


def nominate_fixture(desk):
    s = Spec(
        symbol="BTCUSDT",
        source="binance",
        frame="1m",
        start="2024-01-01",
        end="2024-02-01",
        strategy="EMA",
    )
    f = dict(engine=VERSION, choice=0, group=[dict(spec=s.model_dump(mode="json"))])
    with connect(desk.root) as db, db:
        db.execute(
            "INSERT INTO evidence(id,stage,state,locked,hash,result,risks) VALUES(1,'final','模擬交易候選',?,?,?,'[]')",
            (
                json.dumps(f),
                digest(f),
                json.dumps(dict(reviews=dict(final=dict(state="樣本外已驗證")))),
            ),
        )
        db.execute(
            "INSERT INTO audit(job,action,details) VALUES(1,'nominate',?)",
            (json.dumps(dict(hash=digest(f))),),
        )


def test_trading_http(tmp_path):
    d = Desk(tmp_path, public=Feed())
    with TestClient(create_app(tmp_path, d), base_url="http://localhost") as client:
        path = "/api/trading"
        payload = dict(
            action="select", mode="PAPER", session=client.get(path).json()["session"]
        )
        assert client.post(path, json=payload).status_code == 403
        client.headers.update({"X-QuantLab": "research"})
        assert (
            client.post(
                path, json=payload, headers={"Origin": "https://example.org"}
            ).status_code
            == 403
        )
        assert client.post(path, json=payload | dict(extra="no")).status_code == 422
        assert client.post(path, json=payload).json()["mode"] == "PAPER"
        assert client.post(path, json=payload).status_code == 409


def test_authenticated_test_transport(monkeypatch):
    import httpx

    seen = []

    def request(self, method, url, params, headers):
        assert url.startswith("https://testnet.binance.vision/api/v3/")
        assert "signature" in params and "X-MBX-APIKEY" in headers
        seen.append(
            (method, params.get("origClientOrderId", params.get("newClientOrderId")))
        )
        return httpx.Response(200, json={})

    monkeypatch.setattr(httpx.Client, "request", request)
    gateway = Binance(test=True, credentials=("fixture", "fixture"))
    order = dict(
        symbol="BTCUSDT", side="BUY", qty="1", limit="20", id="qlABC", tif="IOC"
    )
    gateway.submit(order)
    gateway.lookup(order)
    gateway.lookup(order, True)
    assert seen == [(method, "qlABC") for method in ("POST", "GET", "DELETE")]


def test_signed_manual_gate(tmp_path):
    migrate(tmp_path)
    setup_evidence(tmp_path)
    g = Feed()
    g.test = False
    d = Desk(tmp_path, g, "LIVE_MANUAL")
    d.start()
    try:
        run(d, "select", mode="LIVE_MANUAL")
        assert not d.active and d.code not in json.dumps(d.view())
        run(d, "arm", approval=d.code)
        run(d, "preview", qty="0.5", price="100")
        with pytest.raises(Block, match="逐筆"):
            run(d, "confirm", token=d.ticket["id"], approval="yes")
        assert not d.active and not g.buys
        run(d, "select", mode="LIVE_MANUAL")
        d.expiry = 0
        with pytest.raises(Block, match="確認碼"):
            run(d, "arm", approval=d.code)
        assert not d.active
    finally:
        d.close()


def test_permissions(monkeypatch):
    gateway = Binance()
    gateway.request = lambda *a, **kw: dict(enableReading=True, enableWithdrawals=True)
    with pytest.raises(Block, match="白名單"):
        gateway.account()


def test_unfinished_candle():
    g = Binance()
    now = ms() // 60000 * 60
    rows = [
        [i * 1000, "2", "3", "1", "2", "10"] for i in range(now - 60000, now + 60, 60)
    ]
    g.request = lambda url, *args: (
        {"serverTime": ms()} if url.endswith("time") else rows
    )
    s = Spec(
        symbol="BTCUSDT",
        source="binance",
        frame="1m",
        start="2024-01-01",
        end="2024-01-02",
    )
    assert g.bars(s).index[-1] == now - 60
    del rows[5]
    with pytest.raises(Block):
        g.bars(s)


def test_automation_cannot_skip_simulation(desk, monkeypatch):
    # Synthetic nomination in a disposable database, with an offline venue double.
    desk.profile = "LIVE_AUTO"
    nominate_fixture(desk)
    moment = int(time.time()) // 60 * 60 + 3
    monkeypatch.setattr(time, "time", lambda: moment)
    monkeypatch.setattr(time, "time_ns", lambda: moment * 10**9)
    arm(desk, strategy="e1")
    moment += 60
    desk.tick()
    assert desk.b["position"] == "0.5"
    bars = desk.public.bars

    def falling(s):
        data = bars(s)
        data = data.iloc[::-1].set_axis(data.index)
        return data

    monkeypatch.setattr(desk.public, "bars", falling)
    moment += 60
    desk.tick()
    assert desk.b["rounds"] == 1
    run(desk, "stop")
    desk.venue = Feed()
    desk.venue.test = False
    with pytest.raises(Block, match="平倉"):
        run(desk, "select", mode="LIVE_AUTO", strategy="e1", loss=51)
    run(desk, "select", mode="LIVE_AUTO", strategy="e1")
    assert not desk.active
    with pytest.raises(Block):
        run(desk, "arm")
    run(desk, "select", mode="LIVE_AUTO", strategy="e1")
    run(desk, "arm", approval=desk.code)
    assert desk.active
    run(desk, "select")
    assert not desk.active and not desk.venue.buys


def test_daily_lock_survives_reconnect_and_recovery(desk, monkeypatch):
    arm(desk, daily=1)
    trade(desk)
    desk.public.bid = "95"
    with pytest.raises(Block, match="每日"):
        run(desk, "refresh")
    assert desk.b["daily"]["locked"] and desk.b["position"] == "0.5" and not desk.active
    desk.public.bid = "99"
    run(desk, "select", mode="PAPER")
    with pytest.raises(Block, match="每日"):
        run(desk, "arm")
    assert len(desk.b["orders"]) == 1
    now = time.time_ns()
    monkeypatch.setattr(time, "time_ns", lambda: now + 86400 * 10**9)
    run(desk, "arm")
    assert not desk.b["daily"]["locked"] and desk.active
    assert any("換日" in a["message"] for a in desk.b["alerts"])


@pytest.mark.parametrize(
    "kw,msg,qty", [({"principal": 50}, "風險", ".5"), ({"exposure": 1}, "曝險", "1")]
)
def test_extra_caps_block_before_order(desk, kw, msg, qty):
    arm(desk, **kw)
    with pytest.raises(Block, match=msg):
        trade(desk, qty=qty)
    assert not desk.b["orders"] and msg in desk.b["alerts"][-1]["message"]


def test_round_performance_distinguishes_open_positions(desk):
    arm(desk)
    trade(desk)
    assert desk.view()["performance"]["winRate"] is None
    trade(desk, "SELL", price="99")
    r = desk.view()["performance"]
    assert r["net"] == pytest.approx(-0.5995) and r["drawdown"] == pytest.approx(
        0.5995 / 10000
    )
    assert r["trades"] == 1 and r["winRate"] == 0 and r["payoff"] is None


def test_paper_reports_do_not_expose_signed_books(desk):
    arm(desk)
    trade(desk)
    trade(desk, "SELL", price="99")
    desk.store.write("live:isolated-test", desk.b)
    records = list(desk.store.paper_reports())
    assert len(records) == 1
    assert records[0]["performance"]["net"] == pytest.approx(-0.5995)
    assert records[0]["fees"] == desk.b["fees"] and "orders" not in records[0]
