from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from apps.api import store
from apps.api.main import create_app
from packages.data.provider import Bar

headers = {"X-QuantLab": "research"}
path = "/api/jobs/storage-check"


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path), base_url="http://localhost") as c:
        yield c


def test_contract(client):
    assert client.get("/api/health").json() == {"status": "ok", "version": "0.8.0"}
    assert client.get("/api/version").json() == {"version": "0.8.0"}
    cap = client.get("/api/capabilities").json()
    assert cap["live"] is cap["paper"] is False
    assert cap["mode"] == "RESEARCH"
    assert [x["id"] for x in cap["markets"] if x["active"] and x["sources"]] == [
        "TW",
        "US",
        "CRYPTO",
    ]
    assert cap["markets"][2] == {
        "id": "CRYPTO",
        "active": True,
        "sources": ["binance", "local"],
    }


def test_access(client):
    assert client.post(path).status_code == 403
    assert (
        client.get("/api/jobs", headers={"Sec-Fetch-Site": "cross-site"}).status_code
        == 403
    )
    assert client.get("/api/jobs", headers={"Host": "evil.example"}).status_code == 400
    assert client.post("/api/orders", headers=headers).status_code in (404, 405)
    assert client.get("/api/jobs").json() == []


def test_parquet(client, tmp_path):
    assert client.post(path, headers=headers).status_code == 202
    assert client.get("/api/jobs").json()[0]["status"] == "done"
    assert not list((tmp_path / "normalized").iterdir())
    store.migrate(tmp_path)
    assert client.get("/api/jobs").json()[0]["status"] == "done"


def test_failure(client, monkeypatch):
    def broken(root):
        raise OSError("private-path")

    monkeypatch.setattr(store, "check_storage", broken)
    client.post(path, headers=headers)
    job = client.get("/api/jobs").json()[0]
    assert job["status"] == "failed" and job["error"] == "storage_unavailable"
    assert "private-path" not in str(job)


def test_restart(client, tmp_path):
    with store.connect(tmp_path) as db, db:
        db.execute("insert into jobs(status) values('running')")
    assert client.post(path, headers=headers).status_code == 409
    store.migrate(tmp_path)
    assert client.get("/api/jobs").json()[0]["error"] == "interrupted"
    assert client.post(path, headers=headers).status_code == 202


def test_newer_schema(tmp_path):
    with store.connect(tmp_path) as db:
        db.execute("pragma user_version=3")
    with pytest.raises(RuntimeError):
        store.migrate(tmp_path)


def test_aware():
    with pytest.raises(ValidationError) as failure:
        Bar(
            instrument="fixture",
            timeframe="1d",
            currency="USD",
            venue="fixture",
            opened_at=datetime(2020, 1, 1),
            available_at="2020-01-02T00:00:00Z",
            open=1,
            high=1,
            low=1,
            close=1,
            volume=0,
        )
    assert failure.value.errors()[0]["type"] == "timezone_aware"
