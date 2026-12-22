"""Read-only offline M03 real data checks. Run from the repository root."""

import json
import os
import sys
from pathlib import Path
from time import perf_counter, process_time

import numpy as np
import pandas as pd

from apps.api.backtest import compute, snapshot
from apps.api.store import connect
from packages.backtest.engine import simulate
from packages.backtest.model import Spec, targets
from packages.indicators.pipeline import load


def check(root):
    for symbol in ("BTCUSDT", "ETHUSDT"):
        for frame in ("1h", "1m"):
            s = Spec(
                symbol=symbol,
                frame=frame,
                source="binance",
                start="2024-01-01",
                end="2024-01-31",
            )
            with connect(root) as db:
                snap = snapshot(db, s)
            assert snap["base"] == frame
            data = load(root, snap["parts"], 3600 if frame == "1h" else 60)
            data = data.loc[1704067200:1706745599]
            assert len(data) == (744 if frame == "1h" else 44640)
            for strategy in ("Hold", "SMA", "EMA", "RSI", "Donchian"):
                config = s.model_copy(update={"strategy": strategy})
                event, ledger = compute(root, config, snap, lambda _: None)
                vector, screen = compute(
                    root,
                    config.model_copy(update={"engine": "vector"}),
                    snap,
                    lambda _: None,
                )
                pd.testing.assert_frame_equal(ledger, screen, check_exact=True)
                assert event["benchmark"]["fills"]
                for key in (
                    "orders",
                    "fills",
                    "trades",
                    "stats",
                    "ambiguities",
                    "benchmark",
                ):
                    assert event[key] == vector[key]
                assert (ledger.cash >= 0).all() and (ledger.position >= 0).all()
                json.dumps(event, allow_nan=False)
                st = event["stats"]
                print(
                    symbol,
                    frame,
                    strategy,
                    len(event["fills"]),
                    st["trades"],
                    *(
                        round(x, 5)
                        for x in (
                            st["total"] * 100,
                            st["drawdown"] * 100,
                            st["fees"],
                            (ledger.hold.iloc[-1] / s.cash - 1) * 100,
                        )
                    ),
                    event["hash"][:12],
                )
            if frame == "1m":
                signals = targets(data, s)
                for mode in ("event", "vector"):
                    times = []
                    for _ in range(3):
                        cpu = process_time()
                        start = perf_counter()
                        simulate(data, signals, s.model_copy(update={"engine": mode}))
                        times.append(
                            [
                                (perf_counter() - start) * 1000,
                                (process_time() - cpu) * 1000,
                            ]
                        )
                    print(
                        symbol, mode, "wall/cpu ms", np.median(times, axis=0).round(2)
                    )
    if sys.platform == "linux":
        import resource

        print("peak RSS MiB", resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024)


if __name__ == "__main__":
    check(Path(os.getenv("QUANTLAB_HOME", "local")))
