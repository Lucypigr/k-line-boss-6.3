"""Read local stock snapshots for engineering verification. All samples are exposed."""

import sys
import time
from pathlib import Path

from apps.api.backtest import compute, snapshot
from apps.api.exposure import record
from apps.api.store import connect
from packages.backtest.model import Spec
from packages.equity.rules import DAY
from packages.equity.store import contiguous, datasets, read, reference_frame
from packages.indicators.pipeline import FrameCache, feature
from packages.indicators.registry import REGISTRY as IND
from packages.strategy.registry import REGISTRY


def verify(root):

    start = time.perf_counter()
    with connect(root) as db, db:
        items = datasets(db)
        for item in items:
            if item["symbol"] not in ("2330", "0050", "6488", "IBM"):
                continue
            symbol = item["symbol"]
            record(db, symbol, 1735689600, 1767225600, "M08 engineering")
            db.commit()
            data = read(root, item, 1735689600, 1767225600)
            view = contiguous(data)
            count = 0
            for k, r in IND.items():
                other = next(
                    (
                        d
                        for d in items
                        if d["symbol"] != symbol and d["source"] == item["source"]
                    ),
                    None,
                )
                ref = None
                if "benchmark" in r["inputs"]:
                    if not other:
                        continue
                    ref = reference_frame(data, read(root, other))
                out = feature(
                    view, item["hash"], DAY, k, {}, DAY, FrameCache(), ref, "test"
                )[0]
                assert out.notna().any().any(), k
                count += 1
            fills = 0
            closed = 0
            fees = 0
            for k, entry in REGISTRY.items():
                spec = Spec(
                    symbol=symbol,
                    source=item["source"],
                    frame="1d",
                    start="2025-01-01",
                    end="2025-12-31",
                    strategy="Rules",
                    program=entry["program"],
                    cash=5000000 if item["market"] == "TW" else 100000,
                    maker=0,
                    taker=0,
                )
                snap = snapshot(db, spec)
                a, x = compute(root, spec, snap, lambda p: None)
                b, y = compute(
                    root,
                    spec.model_copy(update=dict(engine="vector")),
                    snap,
                    lambda p: None,
                )
                assert (
                    a["fills"] == b["fills"]
                    and x.equals(y)
                    and a["stats"] == b["stats"]
                ), k
                fills += len(a["fills"])
                closed += a["stats"]["trades"]
                fees += a["stats"]["fees"]
            print(
                symbol,
                len(data),
                count,
                len(REGISTRY),
                fills,
                closed,
                round(fees, 2),
                flush=True,
            )
    print("seconds", round(time.perf_counter() - start, 3))


if __name__ == "__main__":
    verify(Path(sys.argv[1]))
