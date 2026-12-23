"""Offline deterministic fixtures only. No live requests."""

import base64
import io
import zipfile
from contextlib import contextmanager
from types import SimpleNamespace

import duckdb
import pytest
from fastapi.testclient import TestClient

from apps.api.main import create_app
from apps.api.store import connect, migrate
from apps.api.transfers import Download, download, submit
from packages.data import binance
from packages.data.catalog import canonical, sha
from packages.data.quality import STEPS, aggregate, clean

T = 1704067200
SPEC = dict(symbol="FIXTURE", frame="1d", start="2024-01-01", end="2024-01-02")
HEADER = "time,open,high,low,close,volume\n"
ROW = f"{T},1,3,1,2,0\n"
SERIES = {"symbol": "FIXTURE", "frame": "1m", "source": "local-test"}


@pytest.fixture
def api(tmp_path, monkeypatch):
    def offline(*args, **kwargs):
        raise AssertionError("Network disabled")

    monkeypatch.setattr(binance.httpx, "stream", offline)
    with TestClient(
        create_app(tmp_path),
        base_url="http://localhost/api/market/",
        headers={"X-QuantLab": "research"},
    ) as c:
        yield c


def upload(csv=HEADER + ROW, **kwargs):
    return (
        dict(
            symbol="FIXTURE",
            source="test",
            frame="1m",
            authorized=True,
            license_note="test fixture",
            mapping={"timestamp": "time"},
            fmt="csv",
            content=base64.b64encode(csv.encode()).decode(),
        )
        | kwargs
    )


def archive(day, length=1):
    buf = io.BytesIO()
    rows = []
    for i in range(length):
        t = (day + i * 86400) * 1000
        rows.append(f"{t},1,3,1,2,0,{t + 86400000 - 1},0,0,0,0,0\n")
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("fixture.csv", "".join(rows))
    return buf.getvalue()


def test_qa():
    r = [T, 1, 3, 1, 2, 0]
    rows, q = clean(
        [
            r,
            r,
            [T, 1, 3, 1, 3, 0],
            [T + 60, 0, 1, 0, 0, 1],
            [T + 120, 1, 2, 1, 2, -1],
            [T + 180, 1, 2, 1, 2, 1],
            [T + 240, *r[1:]],
            [T + 1, *r[1:]],
            ["2024-01-01", *r[1:]],
            [T, 1, "Nan", 1, 1, 1],
        ],
        "1m",
        now=T + 250,
    )
    assert q == dict(
        input=10,
        duplicate=1,
        conflict=1,
        ohlc=2,
        volume=1,
        unfinished=1,
        timestamp=2,
        accepted=2,
        gaps=2,
    )
    assert rows[0][-1] == 0 and rows[0][4] == 2


@pytest.mark.parametrize("t,factor", [(T, 1000), (1735689600, 1000000)])
def test_precision(t, factor):
    r = [t * factor, 1, 2, 1, 2, 1, (t + 60) * factor - 1]
    assert clean([r], "1m", t)[0][0][0] == t
    r[-1] += 1
    assert clean([r], "1m", t)[1]["timestamp"] == 1


@pytest.mark.parametrize("frame", ["5m", "15m", "1h", "4h", "1d"])
def test_aggregate(frame):
    n = STEPS[frame] // 60
    rows = [(T + i * 60, 1, 4, 1, 3, 2) for i in range(n)]
    assert list(aggregate(rows, "1m", frame)) == [(T, 1, 4, 1, 3, n * 2)]
    assert not list(aggregate(rows[1:], "1m", frame))


def test_hash_version(api, tmp_path):
    one = api.post("import", json=upload()).json()
    assert api.get("sources").json()["user_attested"][0]["source"] == "local-test"
    assert api.post("import", json=upload()).json()["versions"][0]["unchanged"]
    two = api.post("import", json=upload(HEADER + ROW.replace(",2,0", ",3,0"))).json()
    assert two["versions"][0]["qa"]["revised"] == 1
    old = api.get("bars", params={**SERIES, "version": one["versions"][0]["id"]}).json()
    assert float(old["rows"][0][4]) == 2
    assert float(api.get("bars", params=SERIES).json()["rows"][0][4]) == 3
    versions = api.get("manifest", params=SERIES).json()
    assert len(versions) == 2
    assert versions[0]["digest"] != versions[1]["digest"]
    assert versions[1]["digest"] == sha(b"60\n" + canonical([(T, 1, 3, 1, 2, 0)]))
    assert (tmp_path / "raw" / one["raw"]).read_bytes() == (HEADER + ROW).encode()
    assert api.get("overview").json()["datasets"][0]["count"] == 1


def test_reject(api, tmp_path):
    for invalid in [
        upload(authorized=False),
        upload(authorized=1),
        upload(license_note=""),
        upload(mapping={}),
        upload(HEADER),
        upload(content="!"),
        upload(fmt="parquet"),
    ]:
        assert api.post("import", json=invalid).status_code == 422
    assert not list((tmp_path / "normalized").iterdir())
    assert api.post("download", json={**SPEC, "symbol": "../file"}).status_code == 422
    assert api.post("download", json={**SPEC, "end": "2100-01-01"}).status_code == 422


def test_parquet_mapping(api, tmp_path):
    path = tmp_path / "test.parquet"
    with duckdb.connect() as con:
        con.sql(
            f"SELECT {T} as t, 1 as o, 3 as h, 1 as lo, 2 as c, 5 as v"
        ).write_parquet(str(path))
    mapped = dict(
        zip(
            ["timestamp", "open", "high", "low", "close", "volume"],
            ["t", "o", "h", "lo", "c", "v"],
            strict=True,
        )
    )
    body = upload(
        fmt="parquet",
        content=base64.b64encode(path.read_bytes()).decode(),
        mapping=mapped,
    )
    assert api.post("import", json=body).json()["qa"]["accepted"] == 1
    assert (
        api.get("bars", params={**SERIES, "start": "2024-01-02"}).json()["rows"] == []
    )
    assert (
        "2024-01-01T00:01:00Z"
        in api.get("bars", params={**SERIES, "export": True}).text
    )


def test_cross(api):
    text = HEADER + "".join(f"{T + i * 60},1,3,1,2,1\n" for i in range(5))
    api.post("import", json=upload(text))
    other = api.post("import", json=upload(frame="5m")).json()
    assert other["versions"][0]["qa"]["cross"]["1m"]["mismatch"] == 1
    assert (
        float(api.get("bars", params={**SERIES, "target": "5m"}).json()["rows"][0][5])
        == 5
    )


def test_catalog_watch(api, monkeypatch):
    monkeypatch.setattr(
        binance,
        "instruments",
        lambda: [("FOOUSD", "FOO", "USD", "TRADING", "0.01", "0.1")],
    )
    assert api.post("sync").json()["count"] == 1
    assert api.post("sync").json()["cached"]
    assert api.get("symbols?q=foo").json()["items"][0]["currency"] == "USD"
    for flag in [True, True, False]:
        api.post("watch", json={"symbol": "FOOUSD", "enabled": flag})
        assert api.get("overview").json()["watch"] == (["FOOUSD"] if flag else [])


def test_cancel_resume(api, tmp_path, monkeypatch):
    calls = []

    def bundle(self, symbol, d, monthly, cancel):
        calls.append(d.day)
        if len(calls) == 2:
            assert api.post("cancel/1").status_code == 200
            cancel()
        return "fixture", archive(T + (d.day - 1) * 86400)

    monkeypatch.setattr(binance.BinanceSpot, "bundle", bundle)
    spec = Download(**SPEC)
    job = submit(tmp_path, spec)
    assert api.post("download", json=SPEC).status_code == 409
    download(tmp_path, job, spec)
    j = api.get("overview").json()["jobs"][0]
    assert j["status"] == "cancelled" and j["progress"] == 1
    for _ in range(2):
        assert api.post("download", json=SPEC).status_code == 202
    assert calls == [1, 2, 2]
    assert api.get("overview").json()["datasets"][0]["count"] == 2
    assert api.get("overview").json()["jobs"][0]["skipped"] == 2


def test_monthly(api, monkeypatch):
    def bundle(self, symbol, d, monthly, cancel):
        assert monthly
        return "fixture", archive(T, 31)

    monkeypatch.setattr(binance.BinanceSpot, "bundle", bundle)
    api.post("download", json={**SPEC, "end": "2024-01-31"})
    assert api.get("overview").json()["datasets"][0]["count"] == 31


def test_checksum(api, monkeypatch):
    monkeypatch.setattr(
        binance, "fetch", lambda url, cancel: b"bad FIXTURE-1d-2024-01-01.zip"
    )
    api.post("download", json=SPEC)
    status = api.get("overview").json()
    assert status["jobs"][0]["error"] == "checksum" and not status["datasets"]


def test_rate_limit(monkeypatch):
    clock = [0.0]
    codes = iter([429, 503, 200])

    @contextmanager
    def stream(*args, **kwargs):
        yield SimpleNamespace(
            status_code=next(codes),
            headers={"retry-after": "3"},
            iter_bytes=lambda: [b"ok"],
        )

    def delay(seconds):
        clock[0] += seconds

    monkeypatch.setattr(
        binance, "time", SimpleNamespace(monotonic=lambda: clock[0], sleep=delay)
    )
    monkeypatch.setattr(binance, "_next", 0.0)
    monkeypatch.setattr(binance.httpx, "stream", stream)
    assert binance.fetch("fixture") == b"ok" and clock[0] >= 5


def test_migration(tmp_path):
    with connect(tmp_path) as db, db:
        db.executescript(
            "CREATE TABLE jobs(id INTEGER PRIMARY KEY,created TEXT,status TEXT,error TEXT);INSERT INTO jobs VALUES(1,'old','done',NULL);PRAGMA user_version=1;"
        )
    migrate(tmp_path)
    submit(tmp_path, Download(**SPEC))
    migrate(tmp_path)
    with connect(tmp_path) as db:
        assert db.execute("SELECT created FROM jobs").fetchone()[0] == "old"
        assert db.execute("SELECT status FROM transfers").fetchone()[0] == "interrupted"


def test_single_connection_multiple_daily_partitions(api, monkeypatch):
    original = duckdb.connect
    calls = []

    def open_db(*args, **kwargs):
        calls.append(1)
        return original(*args, **kwargs)

    monkeypatch.setattr(duckdb, "connect", open_db)
    csv = HEADER + "".join(f"{T + i * 86400},1,3,1,2,0\n" for i in range(4))
    response = api.post("import", json=upload(csv, frame="1d"))
    assert response.status_code == 200
    assert len(response.json()["versions"]) == 4
    assert len(calls) == 1
    history = api.get("manifest", params=SERIES | {"frame": "1d"}).json()
    assert {row["digest"] for row in history} == {
        sha(b"86400\n" + canonical([(T + i * 86400, 1, 3, 1, 2, 0)])) for i in range(4)
    }
