"""Opt-in, real public archive smoke test. Never run by CI."""

import base64
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

from fastapi.testclient import TestClient

from apps.api.main import create_app
from apps.api.store import connect
from packages.data.catalog import path_for, sha


def verify(root):
    with TestClient(
        create_app(root),
        base_url="http://localhost/api/market/",
        headers={"X-QuantLab": "research"},
    ) as api:

        def get(path, **params):
            return api.get(path, params=params).raise_for_status().json()

        def post(path, **params):
            return api.post(path, json=params).raise_for_status().json()

        print("exchangeInfo", post("sync"), flush=True)
        for symbol in ["BTCUSDT", "ETHUSDT"]:
            assert get("symbols", q=symbol)["items"][0]["symbol"] == symbol
            for frame in ["1m", "1h"]:
                for end, skip in [
                    ("2024-01-01", 0),
                    ("2024-01-02", 1),
                    ("2024-01-02", 2),
                ]:
                    start = perf_counter()
                    post(
                        "download",
                        symbol=symbol,
                        frame=frame,
                        start="2024-01-01",
                        end=end,
                    )
                    j = get("overview")["jobs"][0]
                    print(
                        symbol,
                        frame,
                        end,
                        j["status"],
                        j["error"],
                        j["skipped"],
                        round(perf_counter() - start, 3),
                        flush=True,
                    )
                    assert j["status"] == "done" and j["skipped"] == skip
            params = dict(symbol=symbol, source="binance")
            assert (
                get("bars", frame="1m", target="1h", **params)["rows"]
                == get("bars", frame="1h", **params)["rows"]
            )
        print(json.dumps(get("overview")["datasets"]))
        with connect(root) as db:
            for m in db.execute("SELECT * FROM manifest ORDER BY id"):
                assert sha((root / "raw" / m["raw"]).read_bytes()) == m["raw"]
                print(
                    m["symbol"],
                    m["frame"],
                    m["day"],
                    m["rows"],
                    m["bytes"],
                    m["raw"],
                    m["digest"],
                )
            item = db.execute("SELECT * FROM manifest WHERE id=1").fetchone()
        for folder in ["raw", "normalized"]:
            print(folder, sum(p.stat().st_size for p in (root / folder).iterdir()))
        params = dict(symbol="BTCUSDT", frame="1m", source="binance", limit=3000)
        start = perf_counter()
        rows = get("bars", **params)["rows"]
        print("query", len(rows), round(perf_counter() - start, 4))
        assert len(rows) == 2880
        for fmt, blob in [
            (
                "csv",
                api.get("bars", params={**params, "export": True})
                .raise_for_status()
                .content,
            ),
            ("parquet", path_for(root, item["digest"]).read_bytes()),
        ]:
            for repeat in [False, True]:
                result = post(
                    "import",
                    symbol="BTCUSDT",
                    frame="1m",
                    source="roundtrip-" + fmt,
                    license_note="Binance public personal research only",
                    authorized=True,
                    fmt=fmt,
                    content=base64.b64encode(blob).decode(),
                )
                print(fmt, result["qa"], repeat)
                assert all(v["unchanged"] == repeat for v in result["versions"])
            actual = get("bars", **{**params, "source": "local-roundtrip-" + fmt})[
                "rows"
            ]
            assert actual == rows[: 1440 if fmt == "parquet" else 2880]
        for frame in ["1m", "5m", "15m", "1h", "4h", "1d"]:
            post(
                "download",
                symbol="BTCUSDT",
                frame=frame,
                start="2025-01-01",
                end="2025-01-01",
            )
            j = get("overview")["jobs"][0]
            print("microsecond", frame, j["status"], j["error"], flush=True)
            assert j["status"] == "done"
            m = get("manifest", symbol="BTCUSDT", frame=frame, source="binance")[0]
            assert not m["qa"]["gaps"] and all(
                not c["mismatch"] for c in m["qa"]["cross"].values()
            )

        start = perf_counter()
        post(
            "download",
            symbol="ETHUSDT",
            frame="1h",
            start="2024-02-01",
            end="2024-02-29",
        )
        job = get("overview")["jobs"][0]
        assert job["status"] == "done", job
        month = get("manifest", symbol="ETHUSDT", frame="1h", source="binance")[:29]
        assert sum(m["rows"] for m in month) == 696
        print(
            "February 2024",
            len(set(m["raw"] for m in month)),
            month[0]["origin"],
            month[0]["raw"],
            sum(m["bytes"] for m in month),
            round(perf_counter() - start, 3),
        )


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        verify(Path(tmp))
