import base64
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from apps.api.main import create_app
from packages.indicators.registry import REGISTRY

T = 1704067200
source = "local-synthetic"
spec = dict(symbol="TEST", frame="1m", source=source)


def seed(client, symbol="TEST", n=181, revision=0):
    text = "timestamp,open,high,low,close,volume\n"
    for i in range(n):
        if i == 30:
            continue
        close = i + 5 + revision
        text += f"{T + i * 60},4,{close + 1},3,{close},10\n"
    client.post(
        "/api/market/import",
        json=dict(
            symbol=symbol,
            frame="1m",
            source="synthetic",
            license_note="synthetic fixture",
            authorized=True,
            fmt="csv",
            content=base64.b64encode(text.encode()).decode(),
        ),
    ).raise_for_status()


@pytest.fixture
def api(tmp_path):
    with TestClient(
        create_app(tmp_path),
        base_url="http://localhost",
        headers={"X-QuantLab": "research"},
    ) as c:
        seed(c)
        yield c


def ask(api, **kw):
    return api.post("/api/chart/series", json=spec | kw).raise_for_status().json()


def test_chart_pages_match_market(api):
    actual = api.get("/api/market/bars", params={**spec, "limit": 500}).json()
    a = ask(api, limit=100)
    b = ask(api, before=a["bars"][0]["time"], snapshot=a["snapshot"], limit=100)
    assert a["missing"] == 1 and not b["more"]
    joined = b["bars"] + a["bars"]
    assert len(joined) == len(actual["rows"]) == 180
    for bar, row in zip(joined, actual["rows"], strict=True):
        assert [bar[k] for k in ("open", "high", "low", "close", "volume")] == list(
            map(float, row[1:6])
        )
        assert bar["confirmed_at"] == bar["available_at"] == bar["time"] + 60


def test_complete_resampling_and_time_gate(api):
    hourly = ask(api, frame="1h")
    assert [b["time"] for b in hourly["bars"]] == [T + 3600, T + 7200]
    with patch("apps.api.chart.time.time", return_value=T + 180 * 60 + 1):
        gated = ask(api, studies=[dict(key="SMA", frame="1h", params=dict(n=2))])
        assert gated["unfinished"] == 1
        feature = gated["studies"][0]
        assert feature["values"][-1] == [(124 + 184) / 2]
        assert feature["values"][-2] == [None]
        assert feature["confirmed_at"][-1] == T + 180 * 60


def test_version_and_parameter_invalidation(api, monkeypatch):
    def read(n):
        return ask(api, studies=[dict(key="SMA", params={"n": n})])

    prior = read(5)
    assert read(5)["studies"][0]["cache_hit"]
    changed = read(10)["studies"][0]
    assert (
        not changed["cache_hit"]
        and changed["values"][-1] != prior["studies"][0]["values"][-1]
    )
    monkeypatch.setitem(REGISTRY["SMA"], "version", "test-revision")
    assert not read(5)["studies"][0]["cache_hit"]
    seed(api, revision=10)
    assert not read(5)["studies"][0]["cache_hit"]
    assert (
        api.post(
            "/api/chart/series", json={**spec, "snapshot": prior["snapshot"]}
        ).status_code
        == 409
    )


def test_benchmark_revision(api):
    seed(api, symbol="PAIR")
    cfg = dict(studies=[dict(key="Correlation"), dict(key="Beta")], benchmark="PAIR")
    a = ask(api, **cfg)
    for study in a["studies"]:
        assert study["values"][-1][0] == pytest.approx(1, abs=1e-6)
    seed(api, symbol="PAIR", revision=4)
    assert not ask(api, **cfg)["studies"][0]["cache_hit"]


def test_fail_closed(api):
    registry = api.get("/api/chart/registry").json()
    assert (
        len(registry["indicators"]) == 35
        and "Volume Profile" in registry["unavailable"]
    )
    for bad in [
        dict(key="Volume Profile"),
        dict(key="SMA", params={"n": 0}),
        dict(key="EMA", frame="1m"),
        dict(key="Beta"),
    ]:
        assert (
            api.post(
                "/api/chart/series", json={**spec, "frame": "1h", "studies": [bad]}
            ).status_code
            == 422
        )
    assert (
        api.post("/api/chart/series", json={**spec, "source": "other"}).status_code
        == 404
    )


def test_rejected_unfinished_import(api):
    import time

    now = int(time.time()) // 60 * 60
    doc = f"timestamp,open,high,low,close,volume\n{now - 120},1,3,1,2,3\n{now + 60},1,3,1,2,3\n"
    api.post(
        "/api/market/import",
        json=dict(
            symbol="PARTIAL",
            frame="1m",
            source="synthetic",
            license_note="fixture only",
            authorized=True,
            fmt="csv",
            content=base64.b64encode(doc.encode()).decode(),
        ),
    ).raise_for_status()
    result = ask(api, symbol="PARTIAL")
    assert result["rejected_unfinished"] == 1 and len(result["bars"]) == 1
