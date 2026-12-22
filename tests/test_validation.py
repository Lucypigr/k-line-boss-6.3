import base64
import math
import time
from itertools import combinations
from statistics import mean, stdev

import numpy as np
import pytest
from fastapi.testclient import TestClient

from apps.api.main import create_app
from apps.api.store import connect
from packages.validation.engine import review
from packages.validation.model import Protocol, windows
from packages.validation.statistics import bootstrap, cscv, deflate, psr


def proto(**kw):
    return Protocol(experiment=1, hypothesis="CI trend", final="2024-01-10", **kw)


@pytest.mark.parametrize("mode", ["rolling", "anchored"])
def test_windows(mode):
    p = proto(mode=mode, train=10, test=4, purge=2, embargo=1)
    folds = list(windows(26, p))
    assert folds == [
        (0, 10, 12, 16),
        (5 if mode == "rolling" else 0, 15, 17, 21),
        (10 if mode == "rolling" else 0, 20, 22, 26),
    ]
    assert len(set(i for a, b, c, d in folds for i in range(c, d))) == 12


def test_cscv():
    # Each half's winner reverses on its complement.
    a = np.array([[1, -3], [3, -1], [-3, 1], [-1, 3]]) * 0.01
    r = cscv(a, 2)
    assert r["pbo"] == 1
    assert [x["logit"] for x in r["splits"]] == pytest.approx([-math.log(2)] * 2)
    assert cscv(np.tile(a[:2], (2, 1)), 2)["pbo"] == 0


def test_symmetric_ranks():
    x = np.random.default_rng(3).normal(size=(17, 5))
    r = cscv(x, 4)
    assert len(r["splits"]) == 6 and r["trim"] == 1
    for split, ix in zip(r["splits"], combinations(range(4), 2), strict=True):

        def rank(test, ix=ix):
            vals = [x[i] for i in range(16) if (i // 4 in ix) != test]
            return [mean(v) / stdev(v) for v in zip(*vals, strict=True)]

        a, b = rank(False), rank(True)
        j = a.index(max(a))
        assert split["column"] == j and split["rank"] == sorted(b).index(b[j]) + 1


def test_psr_and_dsr():
    x = [0, 2, 0, 2]
    s = psr(x)
    assert (s["kurtosis"], s["skew"]) == (1, 0)
    assert s["psr"] == pytest.approx(0.5 * (1 + math.erf(1.5 / math.sqrt(2))))
    y = [-1, -1, 1, 1]
    d = deflate(np.array([x, y]).T, 0)
    # independent two-trial hurdle Phi^-1(1-1/(2e)) via numerical integration check
    assert d["rho"] == pytest.approx(0)
    sigma = stdev([mean(x) / stdev(x), 0])
    bound = d["hurdle"] / (sigma * 0.5772156649015329)
    assert 0.5 * (1 + math.erf(bound / math.sqrt(2))) == pytest.approx(
        1 - 1 / (2 * math.e)
    )
    assert d["dsr"] == pytest.approx(
        0.5 * (1 + math.erf((mean(x) / stdev(x) - d["hurdle"]) * math.sqrt(1.5)))
    )
    assert d["dsr"] < d["psr"]
    assert "reason" in deflate(np.array([x, x]).T, 0)


@pytest.mark.parametrize("x", [[0] * 12, [1, 2], [0, 1, 2, float("nan")]])
def test_insufficient(x):
    assert "reason" in psr(x) and "reason" in bootstrap(x, 2, 50, 5)
    assert "reason" in cscv(np.array([x, x]).T, 2)
    assert "reason" in deflate(np.array([x, x]).T, 0)


def test_circular_bootstrap():
    x = [0.02, 0.01, -0.04, 0.05, -0.02]
    a = bootstrap(x, 2, 50, 19)
    assert a == bootstrap(x, 2, 50, 19) and a != bootstrap(x, 2, 50, 20)
    rng = np.random.default_rng(19)
    for i in range(50):
        wealth = high = 1
        dd = 0
        ids = [(j + k) % 5 for j in rng.integers(5, size=3) for k in (0, 1)]
        for j in ids[:5]:
            wealth *= 1 + x[j]
            high = max(wealth, high)
            dd = max(dd, 1 - wealth / high)
        assert wealth - 1 == pytest.approx(a["returns"]["values"][i])
        assert dd == pytest.approx(a["drawdown"]["values"][i])


def test_gates():
    r = dict(
        cscv=dict(pbo=0.2),
        deflated=dict(dsr=0.99),
        walk=dict(stable=0.7),
        neighbors=dict(share=0.8),
        stress=[dict(label="stress", trades=5, total=0.01)] * 5,
        oos=dict(stats=dict(trades=5, total=0.1, drawdown=0.1, benchmark=0.02)),
    )
    assert review(r, proto(), [])["state"] == "樣本外已驗證"
    assert review(r, proto(), ["已看過"])["state"] == "證據不足"
    assert review(r | dict(deflated={}), proto(), [])["state"] == "證據不足"
    assert review(r | dict(cscv=dict(pbo=1)), proto(), [])["state"] == "已淘汰"


def test_freeze_and_unlock(tmp_path, monkeypatch):
    from packages.validation import engine

    original = engine.load
    lengths = []

    def read(root, parts, step):
        lengths.append(len(parts))
        return original(root, parts, step)

    monkeypatch.setattr(engine, "load", read)
    with TestClient(
        create_app(tmp_path),
        base_url="http://localhost",
        headers={"X-QuantLab": "research"},
    ) as c:
        v = 200 + np.random.default_rng(93).normal(size=288 * 11).cumsum()
        rows = ["timestamp,open,high,low,close,volume"] + [
            f"{1704067200 + 300 * i},{x},{x + 1},{x - 1},{x},2000"
            for i, x in enumerate(v.round(2))
        ]
        assert c.post(
            "/api/market/import",
            json=dict(
                symbol="FIX",
                frame="5m",
                source="test",
                fmt="csv",
                authorized=True,
                license_note="CI synthetic",
                content=base64.b64encode("\n".join(rows).encode()).decode(),
            ),
        ).is_success
        market = dict(symbol="FIX", frame="5m", source="local-test")
        req = dict(
            hypothesis="CI",
            markets=[market],
            strategies=["EMA"],
            start="2024-01-01",
            validation="2024-01-05",
            holdout="2024-01-08",
            end="2024-01-11",
            costs=[dict(taker=5), dict(taker=10)],
            axes=[dict(path="EMA.left.n", values=[4, 7, 10, 10])],
        )
        u = "/api/evidence"
        exp = c.post("/api/research", json=req).json()["id"]
        deadline = time.monotonic() + 60
        while c.get(f"/api/research/{exp}").json()["status"] != "done":
            assert time.monotonic() < deadline
            time.sleep(0.1)
        rule = proto(
            train=2, test=1, purge=0, embargo=1, draws=100, seen=False
        ).model_dump(mode="json")
        assert c.post(u, json=rule | dict(final="2024-01-08")).status_code == 422

        def lock(r):
            j = c.post(u, json=r).json()["id"]
            url = f"{u}/{j}"
            obj = c.get(url).json()
            assert obj["raw"] == 4 and obj["count"] == 3
            return url, obj["hash"]

        url, h = lock(rule)

        def go(url, h, step, code=200):
            assert c.post(f"{url}/{step}", params=dict(token=h)).status_code == code
            return c.get(url).json()

        go(url, h, "final", 409)
        go(url, "wrong", "study", 409)
        assert not lengths
        d = go(url, h, "study")
        assert d["stage"] == "study", d["error"]
        assert max(lengths) == 7
        assert d["result"]["walk"]["curve"]
        assert not d["risks"]
        c.get("/api/market/bars", params=market | dict(start="2024-01-10"))
        oos = go(url, h, "oos")
        assert max(lengths) == 9 and oos["risks"]
        assert oos["result"]["oos"]["stats"]["bars"] == 576
        final = go(url, h, "final")
        assert max(lengths) == 11 and final["result"]["final"]["stats"]["bars"] == 576
        assert final["state"] in ["證據不足", "已淘汰"]
        go(url, h, "nominate", 409)
        go(url, h, "final", 409)
        assert c.get(url + "/export/json").json()["locked"]["protocol"] == rule
        assert "report.result.oos.stats" in c.get(url + "/export/csv").text
        child, tok = lock(rule | dict(parent=1, seed=21))
        assert (
            go(child, tok, "study")["result"]["matrixHash"] == d["result"]["matrixHash"]
        )
        go(child, tok, "oos", 409)
        with connect(tmp_path) as db:
            assert (
                db.execute(
                    "select count(*) from exposures where kind='final'"
                ).fetchone()[0]
                == 1
            )


def test_walk_is_prefix_invariant(tmp_path):
    import pandas as pd

    from apps.api.experiments import resolve
    from packages.indicators.pipeline import FrameCache
    from packages.research.space import Plan, Search, build
    from packages.validation.engine import Sample, walk

    p = proto(train=3, test=2, purge=1, embargo=1)
    plan = Plan(
        hypothesis="fixture",
        strategies=["EMA"],
        markets=[dict(symbol="TEST", source="lab", frame="1h")],
        start="2024-01-01",
        validation="2024-01-05",
        holdout="2024-01-08",
        end="2024-01-12",
        axes=[dict(path="EMA.left.n", values=[4, 8, 12])],
    )
    group = [
        (dict(seq=i), build(plan, resolve(None, "EMA"), d))
        for i, d in enumerate(Search(plan).ask([], 3))
    ]

    def run(n, spike):
        x = Sample.__new__(Sample)
        x.step = 3600
        x.per = 24
        x.start = plan.start
        x.ref = None
        x.signals = {}
        x.days = n
        x.cache = FrameCache()
        v = np.random.default_rng(18).normal(size=n * 24).cumsum() + 100
        v[9 * 24 :] += spike
        x.data = pd.DataFrame(
            dict(open=v, high=v + 1, low=v - 1, close=v, volume=10000),
            index=1704067200 + np.arange(len(v)) * 3600,
        )
        return walk(x, group, p)

    a = run(9, 0)
    b = run(12, 1000)
    assert len(a["folds"]) == 2
    assert a["folds"] == b["folds"][:2]
    assert a["curve"] == b["curve"][:96]
    assert len({row[0] for row in b["curve"]}) == len(b["curve"]) == 144
