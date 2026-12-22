import numpy as np
import pandas as pd
import pytest
from statsmodels.tsa.stattools import coint

from apps.api.advanced import Study, analyze, read_feeds, store_feed
from apps.api.store import connect, migrate
from packages.advanced.feeds import Event, archive, depth, micro
from packages.advanced.regime import LABELS, Config, classify, latch, risk_model
from packages.advanced.research import DEFINITIONS, factors, pair, pit
from packages.backtest.model import Spec
from packages.strategy.registry import REGISTRY
from packages.strategy.schema import Term


def sample(n=190):
    x = np.arange(n)
    c = 100 + np.sin(x / 8) * 7 + x / 9
    return pd.DataFrame(
        dict(
            open=c,
            high=c + 1,
            low=c - 1,
            close=c,
            volume=200 + x,
            raw=c,
            shares=200 + x,
        ),
        index=x * 60,
    )


def test_hysteresis():
    seq = list(latch([1, 1, 2, 2, 2, 1, 2, 2, np.nan, 2], Config()))
    assert seq[1:5] == [(1, 1, False), (1, 2, False), (1, 3, False), (2, 1, True)]
    assert not seq[6][2] and np.isnan(seq[-1][0])


def test_independent_states():
    d = sample()
    d.loc[d.index[-6:], "volume"] = 0
    r = classify(d, 60)
    assert r.iloc[-1].illiquid and r.iloc[-1].direction == r.iloc[-7].direction
    assert len(LABELS) == 12 and len(REGISTRY) == 27 and len(DEFINITIONS) == 12
    assert r.iloc[:52].unknown.all() and r.index[0] == 60
    assert ((r.high + r.low).dropna() <= 1).all()
    assert (
        (r.strongUp + r.strongDown + r.weakUp + r.weakDown + r.range)
        .dropna()
        .eq(1)
        .all()
    )


def test_regime_prefix_and_reset():
    d = sample()
    whole = classify(d, 60)
    for n in [34, 53, 74, 133, 172]:
        pd.testing.assert_frame_equal(classify(d.iloc[:n], 60), whole.iloc[:n])
    d.iloc[86:89, 1] = np.nan
    reset = classify(d.drop(index=90 * 60), 60)
    assert reset.iloc[86:125].unknown.all()


def test_lagged_risk():
    d = sample()
    s = Spec(
        symbol="TEST",
        source="local-case",
        frame="1m",
        start="2024-01-01",
        end="2024-01-01",
        strategy="Rules",
        program=REGISTRY["StateBreak"]["program"],
        stop=5,
        take=10,
    )
    model = risk_model(d, s)
    d.loc[60 * 80, "close"] *= 2
    test = risk_model(d, s)
    assert model(80) == test(80)
    assert test(81).size == s.size / 2 and test(81).stop == 10 and test(81).take == 20


def test_output_whitelist():
    with pytest.raises(ValueError):
        Term(key="Regime", output="future")
    with pytest.raises(ValueError):
        Term(key="Regime", output="range", params={"confirm": 0})


def test_pair_intersection_and_beta():
    d = sample()
    prices = pd.DataFrame(dict(a=d.close, b=d.close**0.5 + np.sin(d.index / 400)))
    prices.iloc[50, 0] = np.nan
    p = pair(prices, 20)
    assert len(p["rows"]) == 189 and all(x["time"] != 3000 for x in p["rows"])
    a, b = prices.dropna().pct_change(fill_method=None).tail(20).values.T
    assert p["rows"][-1]["beta"] == pytest.approx(np.polyfit(b, a, 1)[0])
    t, q, _ = coint(*np.log(prices.dropna()).values.T, maxlag=2, autolag=None)
    assert (t, q) == pytest.approx((p["test"]["t"], p["test"]["p"]))
    assert pair(prices.iloc[:95], 20)["rows"] == p["rows"][:94]


def test_degenerate():
    p = pair(pd.DataFrame(dict(a=[1.0] * 80, b=[2.0] * 80)), 12)
    assert p["test"]["reason"] and all(
        r["beta"] is None and r["pair"] is None for r in p["rows"]
    )
    assert pair(pd.DataFrame(dict(a=[1], b=[2])), 20)["reason"]


def test_pair_decouples():
    rng = np.random.default_rng(28)
    r, s = rng.normal(0, 0.01, (2, 150))
    s[:90] = r[:90]
    p = pair(pd.DataFrame(dict(a=np.exp(r.cumsum()), b=np.exp(s.cumsum()))), 20)
    assert p["breaks"] > 0 and all(not x["lost"] for x in p["rows"][:90])


def test_pit():
    events = [dict(at=115, book=5, quality=0.25), dict(at=190, book=7, quality=0.4)]
    out = pit(pd.Index([60, 120, 180, 240]), events)
    assert np.isnan(out.book.iloc[0]) and out.book.tolist()[1:] == [5, 5, 7]
    assert out.event.sum() == 2
    assert pit(pd.Index([300]), events).event.sum() == 0
    with pytest.raises(ValueError):
        Event(
            kind="economic",
            occurred_at="2025-01-01T00:00Z",
            published_at="2025-02-02T00:00Z",
            available_at="2025-01-01T00:00Z",
            source="test",
            version="1",
        )


def test_finite_universe():
    d = sample()
    f = factors({"A": d}, {}, 10)
    assert f["summary"][1]["rows"][0]["value"] is None and not f["hits"]["leaders"]
    fs = {str(i): d.assign(close=d.close**i) for i in range(1, 4)}
    f = factors(fs, {}, 10)
    assert f["summary"][0]["n"] == 179 and f["summary"][2]["ic"] is None
    assert sorted(x["rank"] for x in f["summary"][0]["rows"]) == [1, 2, 3]
    assert all(x["value"] is None for x in f["summary"][2]["rows"])


def test_micro_precision():
    assert micro({}, None) == {}
    assert depth(10, 12, 4, 1) == {"spread": 2, "imbalance": 0.6}
    with pytest.raises(ValueError):
        depth(10, 9, 4, 1)
    with pytest.raises(ValueError, match="checksum"):
        archive("flow", lambda u: b"wrong")
    feeds = {
        "interest": {"rows": [[10, 10], [20, 11]]},
        "perpetual": {"rows": [[20, 101], [30, 100]]},
    }
    assert "basis" not in micro(feeds, None)
    r = micro(feeds, pd.Series([100, 99], index=[20, 32]))
    assert r["basis"]["n"] == 1 and r["leverageWatch"]["hits"] == 1


def test_feed_versions(tmp_path):
    migrate(tmp_path)
    with connect(tmp_path) as db, db:
        for v in [1, 1, 2]:
            store_feed(db, "flow", {"version": v})
        assert read_feeds(db)["flow"]["version"] == 2
        assert db.execute("select count(*) from advanced_feeds").fetchone()[0] == 2
        db.execute("UPDATE advanced_feeds SET body='{}'")
        with pytest.raises(ValueError):
            read_feeds(db)


def test_reject_mixed_markets(tmp_path):
    a = dict(symbol="IBM", source="eq-NYSE-AVdemo", frame="1d")
    with pytest.raises(ValueError, match="各市場"):
        analyze(
            tmp_path,
            Study(
                assets=[a, dict(symbol="BTCUSDT", source="binance", frame="1d")],
                start="2024-01-01",
                end="2024-12-31",
            ),
        )


def test_regime_htf_closed_only():
    from packages.strategy.evaluate import evaluate

    d = sample(500).iloc[:, :5]
    d[["open", "high", "low", "close"]] += np.arange(len(d))[:, None]
    s = Spec(
        symbol="TEST",
        source="local-case",
        frame="1m",
        start="2024-01-01",
        end="2024-01-01",
        strategy="Rules",
        program=REGISTRY["StateTrend"]["program"],
    )
    for term in s.program.terms():
        if term.key == "Regime":
            term.frame = "5m"
    out = evaluate(d, s)[0]
    assert not (out[:130] == 1).any()
    assert np.array_equal(out[:377], evaluate(d.iloc[:377], s)[0])
    assert (out == 1).any()


def test_published_day_not_end_of_quarter():
    import json

    from packages.advanced.feeds import SUB, sec_events

    recent = dict(
        form=["10-Q"],
        filingDate=["2025-04-03"],
        reportDate=["2025-03-31"],
        accessionNumber=["A"],
        acceptanceDateTime=["2025-04-03T10:00:00Z"],
    )

    def fact(v, u="USD"):
        return {
            "units": {
                u: [
                    dict(
                        accn=a,
                        filed="2025-04-03",
                        start="2025-01-01",
                        end="2025-03-31",
                        val=x,
                    )
                    for a, x in [("later", 99999), ("A", v)]
                ]
            }
        }

    facts = {
        "us-gaap": {"StockholdersEquity": fact(100), "NetIncomeLoss": fact(2)},
        "dei": {"EntityCommonStockSharesOutstanding": fact(20, "shares")},
    }
    row = sec_events(
        lambda u: json.dumps(
            dict(
                cik=51143,
                **(
                    {"filings": dict(recent=recent)}
                    if u.endswith(SUB)
                    else {"facts": facts}
                ),
            )
        ).encode()
    )["rows"][0]
    assert row["book"] == 5 and row["available_at"] == "2025-04-04T00:00:00-04:00"
    assert row["quality"] == pytest.approx(2 * 365 / 90 / 100)


def test_no_research_leg_in_backtest():
    from apps.api.advanced import performance

    a = dict(symbol="BTCUSDT", source="binance", frame="1d")
    request = Study(
        assets=[a], start="2024-01-01", end="2024-02-01", strategies=["pair"]
    )
    with pytest.raises(ValueError, match="單邊"):
        performance(None, None, None, request)


def test_aligned_signal_prefix():
    d = sample()
    fs = {str(i): d.assign(close=d.close**i) for i in range(1, 4)}
    full = factors(fs, {}, 10)
    cut = factors({k: v.iloc[:90] for k, v in fs.items()}, {}, 10)
    assert [x for x in full["signals"] if x["time"] < 5400] == cut["signals"]
