"""Compare all registry programs against event fills and frozen M03 results."""

import json
import os
import sys
from pathlib import Path
from time import perf_counter, process_time

from apps.api.backtest import compute, snapshot
from apps.api.store import connect
from packages.backtest.model import Spec
from packages.strategy.registry import REGISTRY


def check(root):
    for frame in ("1h", "1m"):
        for symbol in ("BTCUSDT", "ETHUSDT"):
            for key, item in REGISTRY.items():
                s = Spec(
                    strategy="Rules",
                    program=item["program"],
                    symbol=symbol,
                    source="binance",
                    frame=frame,
                    start="2024-01-01",
                    end="2024-01-31",
                )
                with connect(root) as db:
                    snap = snapshot(db, s)

                def bench(spec, snap=snap):
                    start = perf_counter()
                    cpu = process_time()
                    result, bars = compute(root, spec, snap, lambda _: None)
                    elapsed = (
                        round((perf_counter() - start) * 1000, 1),
                        round((process_time() - cpu) * 1000, 1),
                    )
                    assert len(bars) == (744 if spec.frame == "1h" else 44640)
                    json.dumps(result, allow_nan=False)
                    return result, bars, elapsed

                a, x, te = bench(s)
                b, y, tv = bench(s.model_copy(update={"engine": "vector"}))
                assert x.equals(y)
                for field in ("fills", "trades", "orders", "stats", "diagnosis"):
                    assert a[field] == b[field]
                if key in ("Hold", "SMA", "EMA", "RSI", "Donchian"):
                    c, z, _ = bench(
                        s.model_copy(update={"strategy": key, "program": None})
                    )
                    assert (
                        a["fills"] == c["fills"]
                        and a["stats"] == c["stats"]
                        and x.equals(z)
                    ), key
                    # Compare against the checked-in M03 acceptance record, not only the current code.
                    lines = (
                        Path("docs/VERIFICATION_M03.md")
                        .read_text(encoding="utf8")
                        .splitlines()
                    )
                    row = next(
                        line.split("|")
                        for line in lines
                        if line.startswith(f"|{symbol}|{frame}|{key}|")
                    )
                    assert (
                        int(row[4]) == len(a["fills"])
                        and abs(float(row[6]) - 100 * a["stats"]["total"]) < 0.00001
                    )
                if item["program"]["category"] != "價格行為":
                    prefix = f"|{symbol}|{frame}|{key}|"
                    old = next(
                        r.split("|")
                        for r in Path("docs/VERIFICATION_M04.md")
                        .read_text(encoding="utf8")
                        .splitlines()
                        if r.startswith(prefix)
                    )
                    assert (
                        int(old[4]) == len(a["fills"])
                        and int(old[5]) == a["stats"]["trades"]
                    )
                    for col, metric in [(6, "total"), (7, "drawdown")]:
                        assert (
                            abs(float(old[col]) - 100 * a["stats"][metric]) <= 0.000051
                        )
                print(
                    symbol,
                    frame,
                    key,
                    len(a["fills"]),
                    a["stats"]["trades"],
                    round(a["stats"]["total"] * 100, 4),
                    round(a["stats"]["drawdown"] * 100, 4),
                    *te,
                    *tv,
                    round(
                        sum(
                            a["stats"][field]
                            for field in ("fees", "slippage", "spread")
                        ),
                        4,
                    ),
                    flush=True,
                )
    if sys.platform == "linux":
        import resource

        print("RSS MiB", resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024)


if __name__ == "__main__":
    check(Path(os.getenv("QUANTLAB_HOME", "local")))
