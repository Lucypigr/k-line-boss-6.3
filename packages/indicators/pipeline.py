"""Chart-independent, closed-bar feature pipeline for a single market series."""

from collections import OrderedDict
from threading import Lock

import duckdb
import numpy as np

from packages.data.catalog import path_for

from .engine import calculate
from .registry import REGISTRY, WARM, validate


class FrameCache:
    """Bounded by bytes across instruments and formula configurations."""

    def __init__(self, budget=128 * 1024 * 1024):
        self.budget = budget
        self.size = 0
        self.frames = OrderedDict()
        self.lock = Lock()

    def get(self, key, make):
        with self.lock:
            if key in self.frames:
                self.frames.move_to_end(key)
                return self.frames[key][0], True
        frame = make()
        cost = int(frame.memory_usage(deep=True).sum())
        with self.lock:
            if cost <= self.budget and key not in self.frames:
                while self.size + cost > self.budget:
                    self.size -= self.frames.popitem(last=False)[1][1]
                self.frames[key] = (frame, cost)
                self.size += cost
        return frame, False


def load(root, items, step):
    paths = [str(path_for(root, r["digest"])) for r in items]
    with duckdb.connect() as con:
        frame = (
            con.execute(
                """SELECT "timestamp",open::DOUBLE AS open,high::DOUBLE AS high,low::DOUBLE AS low,
            close::DOUBLE AS close,volume::DOUBLE AS volume,available_at
            FROM read_parquet(?) ORDER BY 1""",
                [paths],
            )
            .df()
            .set_index("timestamp")
        )
    # The M01 schema defines availability at the close. Later publication is never moved earlier.
    return frame.loc[frame.available_at == frame.index + step].drop(
        columns="available_at"
    )


def resample(data, small, large):
    if small == large:
        return data
    if small > large or large % small:
        raise ValueError("不相容的週期")
    bucket = data.groupby(data.index // large * large)
    result = bucket.agg(
        {"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"}
    )
    return result[bucket.size() == large // small]


def feature(
    data,
    version,
    step,
    indicator,
    params,
    target,
    cache,
    benchmark=None,
    reference_version=None,
):
    """Return outputs indexed by their actual confirmation, including warm-up rows."""
    meta = REGISTRY[indicator]
    p = validate(indicator, params)
    key = (
        version,
        step,
        target,
        indicator,
        meta["version"],
        tuple(sorted(p.items())),
        reference_version,
    )

    def make():
        bars = resample(data, step, target)
        if "benchmark" in meta["inputs"]:
            if benchmark is None:
                raise ValueError("請選取同來源基準商品")
            bars = bars.assign(benchmark=resample(benchmark, step, target).close)
        out = calculate(indicator, bars, p, target)
        out.index = out.index + target
        out.index.name = "confirmed_at"
        return out

    computed, hit = cache.get(key, make)
    return computed, WARM[indicator](**p), hit


def align(computed, available, target):
    # Exact lookup at the latest elapsed boundary, never forward-fill through a missing group.
    closed = np.asarray(available) // target * target
    return computed.reindex(closed)
