"""Offline X-platform benchmark on M06 local spot archives. No trading or remote output."""

import json
import os
import time
from pathlib import Path

from apps.api.experiments import Manager, create, report, setup
from apps.api.store import connect
from packages.research.space import Plan


def plans():
    def spec(name, keys, frame, axes, **opts):
        return Plan(
            hypothesis=name,
            strategies=keys,
            markets=[
                dict(symbol=s, frame=frame, source="binance")
                for s in ("BTCUSDT", "ETHUSDT")
            ],
            axes=axes,
            start="2024-01-01",
            validation="2025-04-01",
            holdout="2025-10-01",
            end="2025-12-31",
            seconds=900,
            ram=2048,
            cores=2,
            **opts,
        )

    def axis(key, values, family="*"):
        return dict(path=key, values=list(values), family=family)

    yield spec(
        "兩市場日線均線與部位敏感度",
        ["EMA"],
        "1d",
        [
            axis("EMA.left.n", range(3, 13, 2)),
            axis("EMA.right.n", range(16, 56, 4)),
            axis("size", [25, 40, 55, 70, 85]),
        ],
        trials=500,
    )
    yield spec(
        "小時趨勢與結構的風險差異",
        ["SMA", "EMA", "Structure"],
        "1h",
        [
            axis("stop", [0, 3, 6]),
            axis("take", [0, 8]),
            axis("SMA.left.n", [5, 10, 15, 20], "SMA"),
            axis("EMA.left.n", [5, 10, 15, 20], "EMA"),
            axis("PA.left.swing", [2, 3, 4, 5], "Structure"),
        ],
        trials=144,
        method="tpe",
    )
    for cache in [False, True]:
        yield spec(
            "同參數快取對照",
            ["Structure"],
            "1h",
            [axis("size", range(10, 90, 10))],
            trials=16,
            method="random",
            cache=cache,
            top=2,
        )
    yield Plan(
        hypothesis="分鐘交易成本",
        strategies=["RSI"],
        markets=[
            dict(symbol=s, frame="1m", source="binance") for s in ["BTCUSDT", "ETHUSDT"]
        ],
        costs=[dict(taker=5), dict(taker=10)],
        start="2024-01-01",
        validation="2024-02-01",
        holdout="2024-02-15",
        end="2024-02-29",
        cores=2,
        trials=4,
    )


def bench(root):
    setup(root)
    with connect(root) as db:
        if db.execute(
            "SELECT 1 FROM experiments WHERE status IN ('queued','paused','running')"
        ).fetchone():
            raise RuntimeError("請先完成或取消其他研究")
    start = (root / "jobs.sqlite").stat().st_size
    ids = [create(root, p) for p in plans()]
    print("queued", ids, flush=True)
    m = Manager(root)
    m.thread.start()
    with connect(root) as db:
        for job in ids:
            while db.execute(
                "SELECT status FROM experiments WHERE id=?", (job,)
            ).fetchone()[0] in {"running", "queued"}:
                time.sleep(0.3)
            r = report(db, job)
            valid = sum(t["score"] is not None for t in r["trials"])
            print(
                json.dumps(
                    {
                        k: r[k]
                        for k in (
                            "id",
                            "status",
                            "reason",
                            "elapsed",
                            "peak",
                            "bytes",
                            "count",
                            "failed",
                            "skipped",
                            "candidates",
                            "cpu",
                            "hits",
                            "misses",
                        )
                    }
                    | {"eligible": valid}
                ),
                flush=True,
            )
            if r["failed"]:
                print(
                    "error",
                    next(t["reason"] for t in r["trials"] if t["status"] == "failed"),
                    flush=True,
                )
    m.stop.set()
    m.thread.join()
    print("sqlite growth", (root / "jobs.sqlite").stat().st_size - start)
    with connect(root) as db:
        for job, plan in zip(ids, plans(), strict=True):
            result = report(db, job)
            assert result["status"] == "done" and result["count"] == plan.trials
            assert not result["failed"] and not result["skipped"]
            assert sum(t["score"] is not None for t in result["trials"]) >= min(
                plan.trials, 100
            )
            assert sum(t["confirmation"] is not None for t in result["trials"]) == min(
                plan.trials, plan.top
            )
            for t in result["trials"]:
                if t["confirmation"]:
                    assert t["confirmation"]["train"] == t["screen"] | dict(
                        engine="event"
                    )
        for a, b in zip(
            report(db, ids[2])["trials"], report(db, ids[3])["trials"], strict=True
        ):
            assert all(
                a[k] == b[k]
                for k in ["draw", "score", "rank", "screen", "confirmation"]
            )
    print("Verified training ledgers, fills, metrics and cache parity")


if __name__ == "__main__":
    bench(Path(os.environ["QUANTLAB_HOME"]))
