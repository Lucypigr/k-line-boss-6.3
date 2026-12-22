"""Opt-in M02 benchmark on the existing January 2024 and daily 2024 Binance archives.
Run with the station stopped. This script never downloads or places orders.
"""

import os
import statistics
from datetime import UTC, datetime
from pathlib import Path
from time import perf_counter

from fastapi.testclient import TestClient

from apps.api.main import create_app
from packages.indicators.registry import REGISTRY


def run(root: Path):
    if not (root / "jobs.sqlite").is_file():
        raise SystemExit(
            "Install the M02 verification samples first (docs/VERIFICATION_M02.md)."
        )
    # Avoid the ASGI lifespan here: do not perform startup migration/recovery on the user's data.
    api = TestClient(
        create_app(root),
        base_url="http://localhost",
        headers={"X-QuantLab": "research"},
    )

    def query(frame, studies, **kw):
        body = dict(
            symbol="BTCUSDT",
            frame=frame,
            source="binance",
            benchmark="ETHUSDT",
            studies=studies,
        )
        t = perf_counter()
        response = api.post("/api/chart/series", json=body | kw).raise_for_status()
        data = response.json()
        return data, round((perf_counter() - t) * 1000, 2)

    batch = [{"key": k} for k in list(REGISTRY)[:12]]
    view, cold = query("1m", batch)
    assert view["count"] == 44640 and view["missing"] == 0
    timings = []
    for _ in range(5):
        hit, t = query("1m", batch)
        assert all(s["cache_hit"] for s in hit["studies"])
        timings.append(t)
    print("12 studies, 600 rows, ms", cold, timings, statistics.median(timings))
    keys = list(REGISTRY)
    start = perf_counter()
    for i in range(0, len(keys), 12):
        result, _ = query("1m", [dict(key=k) for k in keys[i : i + 12]])
        for study in result["studies"]:
            assert any(all(v is not None for v in row) for row in study["values"]), (
                study["key"]
            )
    print(
        "35 studies after first 12 cached, ms",
        round((perf_counter() - start) * 1000, 2),
    )
    for symbol in ("BTCUSDT", "ETHUSDT"):
        for frame in ("1m", "1h"):
            spec = dict(symbol=symbol, frame=frame, source="binance")
            market = (
                api.get("/api/market/bars", params=spec | dict(limit=50000))
                .raise_for_status()
                .json()
            )
            before = None
            rows = []
            pages = 0
            start = perf_counter()
            while True:
                data, _ = query(frame, [], symbol=symbol, before=before, limit=2000)
                pages += 1
                rows = data["bars"] + rows
                before = rows[0]["time"]
                if not data["more"]:
                    break
            assert len(rows) == len(market["rows"])
            for b, row in zip(rows, market["rows"], strict=True):
                assert b["time"] == datetime.fromisoformat(row[0]).timestamp()
                assert b["available_at"] == datetime.fromisoformat(row[6]).timestamp()
                assert [b[k] for k in ("open", "high", "low", "close", "volume")] == [
                    float(x) for x in row[1:6]
                ]
            print(
                "M01 comparison",
                symbol,
                frame,
                len(rows),
                pages,
                round((perf_counter() - start) * 1000, 2),
                "ms",
            )
    daily, _ = query("1d", [dict(key="SMA", params={"n": 200})])
    assert daily["count"] == 366
    y = daily["studies"][0]["values"]
    assert (
        y[198] == [None]
        and abs(y[199][0] - statistics.mean(b["close"] for b in daily["bars"][:200]))
        < 1e-8
    )
    print("SMA 200 day", y[199], y[-1])
    mtf, t = query("1m", [dict(key="EMA", frame="1h", params={"n": 100})])
    reference, _ = query("1h", [dict(key="EMA", params={"n": 100})], limit=1000)
    expected = dict(
        zip(
            reference["studies"][0]["confirmed_at"],
            reference["studies"][0]["values"],
            strict=True,
        )
    )
    study = mtf["studies"][0]
    for bar, confirmed, row in zip(
        mtf["bars"], study["confirmed_at"], study["values"], strict=True
    ):
        assert confirmed <= bar["available_at"] and row == expected[confirmed]
    print(
        "confirmed hourly EMA",
        len(mtf["bars"]),
        t,
        "ms",
        datetime.fromtimestamp(mtf["last"], UTC),
    )
    api.close()


if __name__ == "__main__":
    run(Path(os.getenv("QUANTLAB_HOME", "local")))
