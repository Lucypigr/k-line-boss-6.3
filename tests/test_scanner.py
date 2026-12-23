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


@pytest.mark.parametrize(
    "kind,bars",
    [
        ("多頭孕線", [(10, 10, 5, 5), (6, 8, 6, 8)]),
        ("空頭孕線", [(5, 10, 5, 10), (8, 8, 6, 6)]),
        ("曙光初現", [(10, 10, 5, 5), (4, 9, 4, 9)]),
        ("烏雲罩頂", [(5, 10, 5, 10), (11, 11, 6, 6)]),
        ("紅色光頭光腳", [(5, 10, 5, 10)]),
        ("黑色光頭光腳", [(10, 10, 5, 5)]),
        ("蜻蜓十字", [(10, 10, 5, 10)]),
        ("墓碑十字", [(5, 10, 5, 5)]),
        ("多頭三內升", [(10, 10, 5, 5), (6, 8, 6, 8), (8, 11, 8, 11)]),
        ("空頭三內降", [(5, 10, 5, 10), (8, 8, 6, 6), (6, 6, 4, 4)]),
        ("多頭三外升", [(10, 10, 5, 5), (4, 11, 4, 11), (10, 12, 10, 12)]),
        ("空頭三外降", [(5, 10, 5, 10), (11, 11, 4, 4), (5, 5, 3, 3)]),
        ("看漲吞噬", [(10, 11, 7, 8), (7, 12, 6, 11)]),
        ("看跌吞噬", [(8, 11, 7, 10), (11, 12, 6, 7)]),
        ("錘頭線", [(10, 11, 8, 11)]),
        ("倒錘頭", [(10, 13, 10, 11)]),
        ("十字星", [(10, 15, 5, 11)]),
        ("晨星", [(12, 12, 6, 6), (5, 6, 4, 5), (6, 11, 5, 11)]),
        ("夜星", [(6, 12, 6, 12), (13, 14, 12, 13), (12, 12, 6, 7)]),
        ("內包線", [(10, 13, 6, 8), (9, 11, 7, 10)]),
        ("外包線", [(10, 11, 7, 8), (9, 13, 6, 10)]),
        ("三白兵", [(5, 7, 5, 7), (6, 9, 6, 9), (8, 11, 8, 11)]),
        ("三黑鴉", [(11, 11, 8, 8), (9, 9, 6, 6), (7, 7, 5, 5)]),
    ],
)
def test_candle_members_and_strict_boundary(kind, bars):
    p = build(10)
    for row, values in zip(p["rows"][-len(bars) :], bars, strict=True):
        row[1:5] = values
    q = with_rule(p, dict(left=term("K棒", kind), op="gt", right=0)) | {"proof": True}
    r = scan(q)
    chart = r["panels"][0]
    assert r["matched"] and chart["size"] == len(bars)
    assert chart["marks"][-1] == 9 and chart["at"] == r["confirmed"]
    p["rows"][-1][1:5] = [10] * 4
    assert not scan(q)["matched"]


def test_shape_requires_only_preceding_trend():
    p = build(8)
    p["rows"][-1][1:5] = [10, 11, 8, 11]

    def hammer(n):
        return scan(
            with_rule(
                p,
                dict(left=term("K棒", "錘頭線", params={"trend": n}), op="gt", right=0),
            )
        )

    assert hammer(0)["matched"] and not hammer(3)["matched"]
    p["rows"][-5][1:5] = [115] * 4
    assert hammer(3)["matched"]


def timed(t, op="gt", b=0, mode="state", n=1):
    return dict(left=t, op=op, right=b, timing=dict(mode=mode, bars=n))


def test_event_expiry_counts_native_bars_and_never_backfills():
    p = build(16)

    def check(n, mode="recent", k=2):
        q = with_rule(p, timed(term("close", frame="4h"), "up", 105, mode, k))
        return scan(q | dict(asof=T + n * 3600, proof=True))

    assert not check(7)["matched"]
    assert check(8, "latest")["matched"] and not check(9, "latest")["matched"]
    assert check(11, "state")["matched"] and not check(12, "state")["matched"]
    assert check(15)["matched"] and not check(16)["matched"]
    assert check(15)["panels"][0]["at"] == T + 8 * 3600
    assert check(15)["panels"][0]["prior"] == [103, 105]
    assert check(15)["panels"][0]["pair"] == [107, 105]
    assert not check(11, "streak")["matched"]
    streak = with_rule(p, timed(term("close", frame="4h"), "gt", 105, "streak", 2))
    assert (
        not scan(streak | dict(asof=T + 11 * 3600))["matched"]
        and scan(streak | dict(asof=T + 12 * 3600))["matched"]
    )


def test_both_mobile_examples_and_proof_alignment():
    rows = []
    for i in range(64 * 16):
        c = 100 if i < 63 * 16 else 110
        rows.append([T + 900 * i, c, c + 1, c - 1, c, 5])
    rows[-2][1:5] = [110, 111, 107, 108]
    rows[-1][1:5] = [107, 113, 106, 112]
    p = build() | dict(frame="15m", rows=rows, proof=True, asof=T + 900 * len(rows))

    def ma(n):
        return term("SMA", params={"n": n}, frame="4h")

    engulf = timed(term("K棒", "看漲吞噬", frame="15m"))
    macd = timed(
        term("MACD", "macd", frame="1h"), "up", term("MACD", "signal", frame="1h")
    )
    vol = timed(
        term("volume", frame="1h"),
        "gt",
        term("VolumeMA", params={"n": 20}, scale=1.5, frame="1h"),
    )
    a = dict(op="and", children=[timed(ma(20), "up", ma(60)), engulf])
    b = dict(
        op="or",
        children=[
            dict(op="and", children=[timed(ma(20), "gt", ma(60)), engulf]),
            dict(op="and", children=[macd, vol]),
        ],
    )
    for r in (a, b):
        q = with_rule(p, r)
        result = scan(q)
        assert result["matched"] and result["hits"] == [rows[-1][0]]
        assert scan(q | dict(backtest=True))["hash"] == result["hash"]
        x, y = result["panels"][:2]
        assert x["pair"] == [100.6, 100.2] and x["prior"] == [100, 100]
        assert x["lines"][0]["values"][-1] == 100.6 and len(x["bars"]) == 64
        assert y["size"] == 2 and y["bars"][-2:] == rows[-2:]
        assert result["trigger"] == x["at"] == y["at"] == p["asof"]
        before = scan(q | dict(asof=p["asof"] - 1))
        assert not before["matched"] and len(before["panels"][0]["bars"]) == 63
        assert before == scan(q | dict(asof=p["asof"] - 1, rows=rows[:-1]))
        assert respond(q | dict(rows=rows[:22] + rows[23:]))["status"] == "資料不足"
    macd_lines = result["panels"][2]["lines"]
    assert {x["col"] for x in macd_lines} == {"macd", "signal", "histogram"}
    dif, sig, hist = [x["values"][-1] for x in macd_lines]
    assert hist == pytest.approx(dif - sig)
    assert result["checks"][2]["left"] == dif and not result["checks"][3]["met"]


def test_kdj_seed_invalid_timing_and_short_window():
    p = build(9) | dict(proof=True)
    q = with_rule(p, timed(term("KDJ", "J")))
    k = 50 + 40 / 3
    d = 50 + (k - 50) / 3
    assert scan(q)["value"] == pytest.approx(3 * k - 2 * d)
    for n in (0, 501, True):
        assert respond(with_rule(p, timed(term("close"), n=n)))["status"] == "不相容"
    assert scan(with_rule(p, timed(term("RSI", frame="1d"))))["status"] == "資料不足"


def test_every_chart_column_matches_the_indicator_engine():
    from math import isclose, isfinite, sin

    from packages.indicators.engine import calculate
    from packages.indicators.registry import REGISTRY as indicators

    p = build(500) | dict(proof=True)
    for i, row in enumerate(p["rows"]):
        c = 150 + 12 * sin(i / 9) + i / 50
        row[1:] = [c - 0.1, c + 1, c - 1, c, 10 + i % 13]
    data, _, _ = market_data(p, p["asof"])
    for key, meta in indicators.items():
        q = with_rule(p, timed(term(key, meta["outputs"][0])))
        bars = data
        if "benchmark" in meta["inputs"]:
            q.update(settings={"reference": "PEER"}, referenceRows=p["rows"])
            bars = data.assign(benchmark=data.close)
        direct = calculate(key, bars, {}, 3600)
        lines = scan(q)["panels"][0]["lines"]
        for col in meta["outputs"]:
            values = next(
                v["values"] for v in lines if v["key"] == key and v["col"] == col
            )
            assert len(values) == len(direct)
            assert all(
                (x is None and not isfinite(y)) or (x is not None and isclose(x, y))
                for x, y in zip(values, direct[col], strict=True)
            ), (key, col)


@pytest.mark.parametrize(
    "key,col,want,overlay",
    [
        ("TrendLine", "趨勢線", 105, True),
        ("Levels", "壓力", 105, True),
        ("Levels", "支撐", 101, True),
        ("VWMA", "value", 104, True),
        ("ER", "value", 1, False),
        ("CMO", "value", 100, False),
        ("Vortex", "VI+", 1.5, False),
        ("Vortex", "VI-", 0.5, False),
    ],
)
def test_scanner_study_evidence_and_prefix(key, col, want, overlay):
    p = build(7)
    q = with_rule(p, timed(term(key, col, params={"n": 3}))) | dict(proof=True)
    panel = scan(q)["panels"][0]
    line = next(x for x in panel["lines"] if x["col"] == col)
    assert line["values"][-2] == pytest.approx(want)
    assert line["overlay"] is overlay
    assert scan(q | dict(asof=p["asof"] - 1))["value"] == pytest.approx(want)
    if key in ("TrendLine", "Levels"):
        p["rows"][-1][1:5] = [200, 300, 1, 290]
        assert scan(q)["value"] == pytest.approx(line["values"][-1])


def test_study_flat_and_unavailable():
    p = build(25)
    for row in p["rows"]:
        row[1:] = [100, 100, 100, 100, 0]
    for key, col in [
        ("VWMA", "value"),
        ("ER", "value"),
        ("CMO", "value"),
        ("Vortex", "VI+"),
    ]:
        assert scan(with_rule(p, timed(term(key, col))))["status"] == "資料不足"
    for n in (1, 501):
        assert (
            respond(with_rule(p, timed(term("TrendLine", "趨勢線", params={"n": n}))))[
                "status"
            ]
            == "不相容"
        )


def test_warning_distance_logical_groups_and_volume():
    p = build(9)
    p["rows"][-1][-1] = 150
    a = timed(term("close"), "gt", 109)
    b = timed(term("close"), "gt", 111)

    def check(op, second=b):
        return scan(with_rule(p, dict(op=op, children=[a, second])))

    r = check("and")
    assert r["proximity"] == pytest.approx(300 / 111) and r["volumeChange"] == 0.5
    assert check("or")["proximity"] == pytest.approx(100 / 109)
    assert check("and", timed(term("K棒", "看漲吞噬")))["proximity"] is None
    assert check("or", dict(op="and", children=[b, a]))["proximity"] == pytest.approx(
        100 / 109
    )
    assert scan(with_rule(p, timed(term("RSI"))))["proximity"] is None


def test_warning_cross_requires_convergence_not_a_passed_event():
    p = build(12)
    q = with_rule(p, timed(term("close"), "up", 110.5))

    def at(i):
        return scan(q | dict(asof=T + i * 3600))

    assert 0 < at(11)["proximity"] < 1
    assert at(12)["status"] == "新觸發" and at(12)["proximity"] is None
    p["rows"][-1][1:5] = [109, 110, 108, 109]
    assert at(12)["proximity"] is None


@pytest.mark.parametrize("key", ["SMA", "EMA", "MACD"])
def test_warning_real_indicator_pair_and_late_candle(key):
    p = build(90)
    for i, r in enumerate(p["rows"]):
        c = 300 - i**2 / 100 if i < 75 else 243.75 + (i - 75) * 2
        r[1:5] = [c, c + 1, c - 1, c]
    if key == "MACD":
        left, right = term(key, "macd"), term(key, "signal")
    else:
        left, right = [term(key, params={"n": n}) for n in (5, 15)]
    q = with_rule(p, timed(left, "up", right))
    snapshots = [scan(q | dict(asof=T + i * 3600)) for i in range(74, 91)]
    triggered = next(i for i, x in enumerate(snapshots) if x["status"] == "新觸發")
    assert triggered > 0 and snapshots[triggered - 1]["proximity"] is not None
    assert (
        snapshots[triggered]["proximity"] is None
        and snapshots[triggered + 1]["status"] == "已失效"
    )


def test_rsi_alert_distance_in_points():
    p = build(100)
    current = scan(with_rule(p, timed(term("RSI"))))["value"]
    result = scan(with_rule(p, timed(term("RSI"), "gt", current + 0.8)))
    assert (
        result["proximity"] == pytest.approx(0.8)
        and result["checks"][0]["unit"] == "點"
    )


def test_macd_equal_lines_before_jump_are_not_convergence():
    p = build(77)
    for i, r in enumerate(p["rows"]):
        c = 300 - i if i < 75 else 225 + (i - 75) * 2
        r[1:5] = [c, c + 1, c - 1, c]
    q = with_rule(p, timed(term("MACD", "macd"), "up", term("MACD", "signal")))
    flat = scan(q | dict(asof=T + 76 * 3600))
    assert flat["checks"][0]["left"] == flat["checks"][0]["right"]
    assert flat["proximity"] is None and scan(q)["status"] == "新觸發"
