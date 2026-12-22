"""Isolated research execution, sharing only confirmed features within one frozen plan."""

import hashlib
import os
import time
from datetime import timedelta

import numpy as np
import pandas as pd
import psutil

from packages.backtest.engine import simulate
from packages.backtest.model import Spec
from packages.data.quality import STEPS
from packages.indicators.pipeline import FrameCache, load, resample
from packages.strategy.evaluate import evaluate
from packages.strategy.schema import digest

from .space import Plan, score


class Cache(FrameCache):
    def __init__(self, budget):
        super().__init__(budget)
        self.hits = self.misses = 0

    def get(self, key, make):
        frame, hit = super().get(key, make)
        self.hits += int(hit)
        self.misses += int(not hit)
        return frame, hit


def stamp(day):
    return (day.toordinal() - 719163) * 86400


class Runner:
    def __init__(self, root, plan, snaps):
        self.root = root
        self.plan = plan
        self.snaps = snaps
        self.cache = Cache(plan.ram * 1024**2 // plan.cores // 4 if plan.cache else 0)

    def period(self, s, index, validation=False):
        plan = self.plan
        step = STEPS[s.frame]
        m = self.snaps[index]
        if m.get("error"):
            raise ValueError(m["error"])
        key = "validation" if validation else "train"
        version = m[key]["version"]
        start = stamp(plan.validation if validation else plan.start)
        end = stamp(plan.holdout if validation else plan.validation)

        def dataset(symbol):
            def make():
                if "equity" in m:
                    from packages.equity.store import read as equities

                    meta = m if symbol == s.symbol else m["reference"]
                    return equities(self.root, meta["equity"], stamp(plan.start), end)
                parts = m["train"][symbol] + (
                    m["validation"][symbol] if validation else []
                )
                small = STEPS[m["base"]]
                frame = resample(load(self.root, parts, small), small, step)
                frame = frame.loc[
                    (frame.index >= stamp(plan.start)) & (frame.index + step <= end)
                ]
                if len(frame) != (end - stamp(plan.start)) // step or not np.all(
                    np.diff(frame.index) == step
                ):
                    raise ValueError("資料缺漏或不完整")
                return frame

            return self.cache.get(("data", version, symbol), make)[0]

        data = dataset(s.symbol)
        ref = dataset(s.reference) if s.reference else None

        def signals():
            out, _ = evaluate(data, s, ref, shared=self.cache, version=version)
            return pd.DataFrame(dict(signal=out), index=data.index)

        target = self.cache.get(
            ("signals", version, digest(s.program.model_dump())), signals
        )[0].signal
        sample = data.loc[start:]
        r = simulate(sample, target.loc[start:].to_numpy(), s)
        stats = r["stats"]

        def baseline():
            b = s.model_copy(
                update=dict(
                    strategy="Hold",
                    program=None,
                    stop=0,
                    take=0,
                    size=100,
                    order="market",
                    engine="vector",
                )
            )
            result = simulate(sample, np.ones(len(sample), dtype=int), b)
            return pd.DataFrame(
                {"value": [result["stats"]["total"] if result["fills"] else np.nan]}
            )

        settings = s.model_dump(
            mode="json",
            exclude={"program", "revision", "engine", "stop", "take", "size"},
        )
        base = self.cache.get(("base", version, digest(settings)), baseline)[
            0
        ].value.iloc[0]
        cost = stats["fees"] + stats["slippage"] + stats["spread"]
        stats.update(
            cost=cost,
            costRatio=cost / s.cash,
            benchmark=None if np.isnan(base) else float(base),
            excess=None if np.isnan(base) else float(stats["total"] - base),
        )
        value, reason = score(stats, plan)
        return dict(
            ledgerHash=hashlib.sha256(
                r["ledger"][["cash", "position", "equity", "signal"]]
                .to_numpy(dtype="<f8")
                .tobytes()
            ).hexdigest(),
            fillHash=digest(r["fills"]),
            metrics=stats,
            score=value,
            reason=reason,
            version=version,
            engine=s.engine,
        )

    def run(self, s, index, verify):
        train = self.period(s, index)
        if not verify:
            return train
        valid = self.period(
            s.model_copy(
                update={
                    "start": self.plan.validation,
                    "end": self.plan.holdout - timedelta(days=1),
                }
            ),
            index,
            True,
        )
        return dict(train=train, validation=valid)


def worker(pipe, root, raw, snaps, core):
    proc = psutil.Process()
    try:
        if hasattr(proc, "cpu_affinity"):
            proc.cpu_affinity([core])
    except (psutil.Error, OSError, ValueError):
        pass
    runner = Runner(root, Plan.model_validate_json(raw), snaps)
    while True:
        try:
            task = pipe.recv()
        except EOFError:
            return
        if task is None:
            return
        spec, index, verify = task
        start = time.perf_counter()
        cpu = time.process_time()
        hits = runner.cache.hits
        misses = runner.cache.misses
        try:
            result = runner.run(Spec.model_validate_json(spec), index, verify)
            error = None
        except Exception as exc:  # noqa: BLE001
            result = None
            error = (
                str(exc)[:200] if isinstance(exc, ValueError) else type(exc).__name__
            )
        pipe.send(
            dict(
                result=result,
                error=error,
                seconds=time.perf_counter() - start,
                cpu=time.process_time() - cpu,
                hits=runner.cache.hits - hits,
                misses=runner.cache.misses - misses,
                rss=proc.memory_info().rss,
                pid=os.getpid(),
            )
        )
