"""Offline M05 acceptance. Requires the pre-existing January 2024 catalog."""

import os
import sys
from collections import Counter
from pathlib import Path
from time import perf_counter, process_time

import numpy as np

from apps.api.backtest import snapshot
from apps.api.store import connect
from packages.backtest.model import Spec
from packages.data.quality import STEPS
from packages.indicators.pipeline import load
from packages.price_action.engine import Engine, analyze
from packages.price_action.registry import FIELDS, REGISTRY
from scripts.verify_workshop import check


def census(root):
    for frame in ("1h", "1m"):
        for symbol in ("BTCUSDT", "ETHUSDT"):
            s = Spec(
                symbol=symbol,
                source="binance",
                frame=frame,
                start="2024-01-01",
                end="2024-01-31",
            )
            with connect(root) as db:
                snap = snapshot(db, s)
            assert snap["base"] == frame
            step = STEPS[frame]
            data = load(root, snap["parts"], step).loc[1704067200:1706745599]
            assert len(data) == 2678400 // step
            counter = Counter()
            engine = Engine(step, market=f"binance/{symbol}")
            keys = [*REGISTRY, *FIELDS]
            stream = np.empty((len(data), len(keys)))
            wall, cpu = perf_counter(), process_time()
            for index, row in enumerate(data.itertuples(name=None)):
                values, events, _, gap = engine.push(*row)
                stream[index] = [values.get(k, np.nan) for k in keys]
                assert not gap
                for e in events:
                    assert e["available_at"] == e["confirmed_at"] == row[0] + step
                    assert max(x["time"] for x in e["evidence_points"]) <= row[0]
                    counter[e["kind"]] += 1
            print(
                "scan",
                symbol,
                frame,
                round((perf_counter() - wall) * 1000, 1),
                round((process_time() - cpu) * 1000, 1),
                *[counter[k] for k in REGISTRY],
                flush=True,
            )
            batch = analyze(data, step, {})
            assert np.array_equal(stream, batch.to_numpy(), equal_nan=True)
            for cut in [99, len(data) // 2, len(data) - 1]:
                assert batch.iloc[:cut].equals(analyze(data.iloc[:cut], step, {}))


if __name__ == "__main__":
    root = Path(os.getenv("QUANTLAB_HOME", "local"))
    if "--bench" not in sys.argv:
        census(root)
    if "--scan" not in sys.argv:
        check(root)
