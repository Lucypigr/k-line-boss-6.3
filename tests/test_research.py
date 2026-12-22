import base64
import time

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from apps.api.experiments import resolve, setup
from apps.api.main import create_app
from apps.api.store import connect, migrate
from packages.research.space import Plan, Search, build, score, validate_axes
from packages.research.worker import Runner

URL = "/api/research"
MARKET = dict(symbol="TEST", source="local-lab", frame="5m")
DEFAULT = dict(
    hypothesis="CI fixture",
    strategies=["EMA"],
    markets=[MARKET],
    start="2024-01-01",
    validation="2024-01-04",
    holdout="2024-01-06",
    end="2024-01-06",
)


def plan(**opts):
    return Plan.model_validate(DEFAULT | opts)


@pytest.mark.parametrize("method", ["grid", "random", "tpe"])
def test_search(method):
    def draws(seed):
        s = Search(
            plan(
                method=method,
                seed=seed,
                axes=[
                    dict(path="size", values=list(range(1, 41))),
                    dict(path="take", values=[2, 5]),
                ],
            )
        )
        h = []
        while s.remaining:
            h.extend((d, d["params"]["take"]) for d in s.ask(h, 8))
        return [d["params"] for d, _ in h]

    a = draws(31)
    assert len(a) == 80 and a == draws(31)
    assert (a == draws(32)) == (method == "grid")
    expected = [dict(size=i, take=t) for i in range(1, 41) for t in (2, 5)]
    assert sorted(a, key=lambda x: tuple(x.values())) == expected
    if method == "grid":
        assert a == expected
    if method == "tpe":
        assert all(t["take"] == 5 for t in a[8:16])


@pytest.mark.parametrize(
    "bad",
    [
        dict(holdout="2024-01-04"),
        dict(validation="2023-12-01"),
        dict(cores=3, ram=512),
        dict(seconds=0),
        dict(trials=10001),
        dict(weights=dict(drawdown=0, costRatio=0, turnover=0)),
        dict(weights=dict(total=-1)),
        dict(axes=[dict(path="stop", values=[1], when=dict(size=20))]),
        dict(axes=[dict(path=k, values=list(range(500))) for k in ("size", "stop")]),
    ],
)
def test_invalid_plan(bad):
    with pytest.raises(ValueError):
        plan(**bad)


def test_conditional_and_whitelist():
    p = plan(
        axes=[
            dict(path="order", values=["market", "limit"]),
            dict(path="offset", values=[4, 6], when=dict(order="limit")),
        ]
    )
    d = Search(p).ask([], 4)
    assert [t["params"].get("offset") for t in d] == [None, None, 4, 6]
    base = resolve(None, "EMA")
    for fields in [["__class__"], ["entry.left.params.n", "EMA.left.n"]]:
        with pytest.raises(ValueError):
            validate_axes(
                plan(axes=[dict(path=k, values=[1]) for k in fields]), {"EMA": base}
            )
    for params in [{"EMA.left.n": 99}, {"stop": 101}, {"entry.op": "eval"}]:
        with pytest.raises(ValueError):
            build(p, base, d[0] | dict(params=params))


def test_cost_and_statistics():
    p = plan()
    m = dict.fromkeys(p.weights.model_dump(), 0.1) | dict(trades=5, factor=1.1)
    for change in [
        dict(trades=2),
        dict(sharpe=None),
        dict(sortino=float("nan")),
        dict(factor=None),
        dict(excess=None),
    ]:
        assert score(m | change, p)[0] is None
    for k in ["drawdown", "turnover", "costRatio"]:
        assert score(m | {k: 0.4}, p)[0] < score(m, p)[0]


def prices():
    return np.round(110 + np.random.default_rng(9).normal(size=288 * 6).cumsum(), 2)


@pytest.mark.parametrize("family", ["Structure", "EMA"])
def test_isolation_and_cache(tmp_path, monkeypatch, family):
    p = plan(strategies=[family])
    calls = []

    def load(root, parts, step):
        calls.append(parts)
        assert 6 not in parts
        v = prices()[: 288 * len(parts)]
        return pd.DataFrame(
            dict(open=v, high=v + 1, low=v - 1, close=v, volume=2000),
            index=1704067200 + np.arange(len(v)) * step,
        )

    monkeypatch.setattr("packages.research.worker.load", load)
    snap = dict(
        base="5m",
        train=dict(version="a", TEST=[1, 2, 3]),
        validation=dict(version="b", TEST=[4, 5]),
        holdout=dict(TEST=[6]),
    )
    r = Runner(tmp_path, p, [snap])
    s = build(p, resolve(None, family), Search(p).ask([], 1)[0])
    first = r.run(s, 0, False)
    assert calls == [[1, 2, 3]]
    assert r.run(s, 0, False) == first and r.cache.hits >= 3
    assert r.run(s, 0, True)["train"] == first
    assert calls == [[1, 2, 3], [1, 2, 3, 4, 5]]
    snap["train"]["version"] = "new"
    assert r.run(s, 0, False) == first | dict(version="new")
    assert calls[-1] == [1, 2, 3] and len(calls) == 3
    assert Runner(tmp_path, p.model_copy(update={"cache": False}), [snap]).run(
        s, 0, False
    ) == first | dict(version="new")


def client(root):
    return TestClient(
        create_app(root),
        base_url="http://localhost",
        headers={"X-QuantLab": "research"},
    )


def wait(c, url, done):
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        r = c.get(url).json()
        if done(r):
            return r
        assert r["status"] in ("queued", "running"), r.get("reason")
        time.sleep(0.05)
    pytest.fail("timeout")


def test_registry(tmp_path):
    with client(tmp_path) as c:
        rows = ["timestamp,open,high,low,close,volume"] + [
            f"{1704067200 + 300 * i},{v},{v + 1},{v - 1},{v},2000"
            for i, v in enumerate(prices())
        ]
        assert c.post(
            "/api/market/import",
            json=MARKET
            | dict(
                source="lab",
                authorized=True,
                license_note="synthetic test",
                fmt="csv",
                content=base64.b64encode("\n".join(rows).encode()).decode(),
            ),
        ).is_success
        assert (
            c.post(URL, json=DEFAULT | dict(strategies=["unknown"])).status_code == 422
        )
        req = DEFAULT | dict(
            method="tpe",
            axes=[dict(path="size", values=[10, 10, -1, *range(15, 33)])],
            markets=[MARKET, MARKET | dict(symbol="MISSING")],
        )
        job = c.post(URL, json=req).json()["id"]
        u = f"{URL}/{job}"
        wait(c, u, lambda r: r["count"] > 0)
        assert c.post(u + "/pause").is_success
        assert c.get(u).json()["status"] == "paused"
        assert c.post(u + "/resume").is_success
        wait(c, u, lambda r: r["status"] == "running")
    with client(tmp_path) as c:
        a = wait(c, u, lambda r: r["status"] == "done")
        assert (a["count"], a["failed"], a["skipped"]) == (42, 19, 4)
        assert a["candidates"] == 5
        t = next(t for t in a["trials"] if t["status"] == "candidate")
        assert t["confirmation"]["train"] == t["screen"] | dict(engine="event")
        assert c.get(u + "/candidate/" + str(t["seq"])).json()["engine"] == "event"
        assert c.get(u + "/export/csv").text.count("\n") == 43
        full = c.get(u + "/export/json").json()
        assert len(full["snapshots"][0]["holdout"]["TEST"]) == 1
        child = c.post(u + "/repeat").json()["id"]
        b = wait(c, f"{URL}/{child}", lambda r: r["status"] == "done")
        assert b["parent"] == job
        for k in ("draw", "status", "screen", "confirmation", "rank", "score"):
            assert [t[k] for t in a["trials"]] == [t[k] for t in b["trials"]]
        cancel = f"{URL}/" + str(c.post(u + "/repeat").json()["id"])
        wait(c, cancel, lambda r: r["count"] > 0)
        assert c.post(cancel + "/cancel").is_success
        assert c.post(cancel + "/resume").status_code == 409
        assert all(
            t["status"] in ("cancelled", "skipped")
            for t in c.get(cancel).json()["trials"]
        )


def test_abrupt_recovery(tmp_path):
    migrate(tmp_path)
    setup(tmp_path)
    with connect(tmp_path) as db, db:
        db.executemany(
            "insert into experiments(status) values(?)",
            [(x,) for x in ["running", "paused", "cancelled", "done"]],
        )
    setup(tmp_path)
    with connect(tmp_path) as db:
        assert [
            r[0] for r in db.execute("select status from experiments order by id")
        ] == ["queued", "paused", "cancelled", "done"]


@pytest.mark.parametrize(
    ("counter", "amount", "reason"),
    [
        ("elapsed", 310, "時間上限"),
        ("peak", 2048 * 1024**2, "記憶體上限"),
        ("bytes", 130 * 1024**2, "磁碟限制"),
    ],
)
def test_resumed_budget(tmp_path, counter, amount, reason):
    from apps.api.experiments import create

    migrate(tmp_path)
    setup(tmp_path)
    job = create(tmp_path, plan())
    with connect(tmp_path) as db, db:
        db.execute(f"UPDATE experiments SET {counter}=? WHERE id=?", (amount, job))
    with client(tmp_path) as c:
        result = wait(c, f"{URL}/{job}", lambda r: r["status"] == "limited")
        assert result["reason"] == reason and result["count"] == 0


def test_saved_revision_is_immutable(tmp_path):
    with client(tmp_path) as c:
        s = build(plan(), resolve(None, "EMA"), Search(plan()).ask([], 1)[0])
        item = c.post(
            "/api/strategies", json={"spec": s.model_dump(mode="json")}
        ).json()
        key = "v" + str(item["id"])
        job = c.post(URL, json=DEFAULT | dict(strategies=[key])).json()["id"]
        next_spec = s.model_dump(mode="json")
        next_spec["program"]["perDay"] = 3
        second = c.post(
            "/api/strategies", json={"spec": next_spec, "parent": item["id"]}
        ).json()
        assert second["version"] == 2
        snap = c.get(f"{URL}/{job}/export/json").json()["bases"][key]
        assert snap["revision"] == item["id"] and snap["program"]["perDay"] == 0
