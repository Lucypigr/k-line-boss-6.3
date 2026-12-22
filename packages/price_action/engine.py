"""Streaming closed-bar recognizer. Past observations are never rewritten."""

import hashlib
import json
from collections import deque
from math import isfinite
from statistics import fmean

import numpy as np
import pandas as pd

from .registry import FIELDS, REGISTRY, VERSION, Settings


def fit(points, now):
    xs = [p[0] - now for p in points]
    ys = [p[1] for p in points]
    mx, my = fmean(xs), fmean(ys)
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys, strict=True)) / sum(
        (x - mx) ** 2 for x in xs
    )
    intercept = my - slope * mx
    residual = [abs(y - intercept - slope * x) for x, y in zip(xs, ys, strict=True)]
    return slope, intercept, residual


class Engine:
    def __init__(self, step, params=None, market="local"):
        self.step = step
        self.p = Settings.model_validate(params or {})
        self.params = self.p.model_dump()
        self.scope = json.dumps([VERSION, market, step, self.params], sort_keys=True)
        self.last = None
        self.reset()

    def reset(self):
        self.bars = deque(maxlen=82)
        self.tr = deque(maxlen=20)
        self.pivots = {1: deque(maxlen=12), -1: deque(maxlen=12)}
        self.zones = {}
        self.pending = {}
        self.broken = set()
        self.trend = 0
        self.shape = None
        self.range = None
        self.flags = set()
        self.active = {}
        self.since = 0

    def push(self, t, o, h, low, c, v, record=True):
        t = int(t)
        if (
            t % self.step
            or (self.last is not None and t <= self.last)
            or not all(map(isfinite, (o, h, low, c, v)))
            or not (0 < low <= min(o, c) <= max(o, c) <= h and v >= 0)
        ):
            raise ValueError("價格行為需要依序排列的有效 OHLCV")
        gap = self.last is not None and t != self.last + self.step
        if gap:
            self.reset()
        self.last = t
        p = self.p
        n = p.swing
        step = self.step
        i = t // step

        b = self.bars
        prev = b[-1][3] if b else c
        prior = fmean(self.tr) if len(self.tr) == 20 else None
        self.tr.append(max(h - low, abs(h - prev), abs(low - prev)))
        atr = fmean(list(self.tr)[-14:])
        eps = max(p.bp * c / 10000, p.atr * atr, 1e-12)
        unit = max(atr, eps)
        point = (i, c)
        row = dict.fromkeys(REGISTRY, 0)
        events = []
        dead = []

        def retire(slot):
            old = self.active.pop(slot, None)
            if old:
                dead.append(old)

        def emit(key, points, slot=None, rule="單根事件，下一根失效", **metrics):
            row[key] = 1
            if not record:
                return
            evidence = [dict(time=j * step, price=y) for j, y, *_ in points]
            pid = hashlib.sha256(
                f"{self.scope}/{t}/{key}/{evidence}".encode()
            ).hexdigest()[:24]
            if slot:
                retire(slot)
                self.active[slot] = pid
            events.append(
                dict(
                    pattern_id=pid,
                    kind=key,
                    formed_at=min(x["time"] for x in evidence),
                    confirmed_at=t + step,
                    available_at=t + step,
                    evidence_points=evidence,
                    parameters=self.params,
                    invalidation_rule=rule,
                    persistent=bool(slot),
                    metrics=metrics,
                )
            )

        def state(key, on, points, **metrics):
            if on:
                row[key] = 1
                if key not in self.flags:
                    emit(key, points, key, "條件不再成立或資料中斷", **metrics)
                    self.flags.add(key)
            elif key in self.flags:
                self.flags.remove(key)
                retire(key)

        if len(self.tr) >= 14:
            row["atr14"] = atr
        if prior and len(b) >= 20:
            vol = fmean(list(self.tr)[-5:]) / prior
            row["volatility"] = vol
            a = (i - 20, b[-20][3])
            state("Compression", vol <= 1 / p.factor, [a, point], ratio=vol)
            state("Expansion", vol >= p.factor, [a, point], ratio=vol)
        elif len(b) >= 20:
            for key in ("Compression", "Expansion"):
                state(key, False, [])
        if len(b) >= 20:
            mean = fmean(x[4] for x in list(b)[-20:])
            ratio = v / mean if mean else None
            if ratio is not None:
                row["volumeRatio"] = ratio
            for key, on in [
                ("VolumeSurge", ratio is not None and ratio >= p.factor),
                ("VolumeDry", ratio is not None and ratio <= 1 / p.factor),
            ]:
                state(key, on, [(i - 20, b[-20][3]), point], ratio=ratio)
        if len(b) >= 10:
            diff = c - b[-5][3]
            old = b[-5][3] - b[-10][3]
            row["slope"] = diff / (5 * unit)
            for d, key in [(1, "WeakUp"), (-1, "WeakDown")]:
                state(
                    key,
                    d * old > eps and 0 <= d * diff < d * old / 2,
                    [(i - 10, b[-10][3]), (i - 5, b[-5][3]), point],
                    previous=old,
                    current=diff,
                )
        span = h - low
        body = abs(c - o)
        if span > eps:
            top = (h - max(c, o)) / span
            bottom = (min(c, o) - low) / span
            for key, on in [
                ("Doji", body <= 0.1 * span),
                ("LongUpper", top >= p.wick),
                ("LongLower", bottom >= p.wick),
                ("BullPin", bottom >= p.wick and c > o and top <= 0.15),
                ("BearPin", top >= p.wick and c < o and bottom <= 0.15),
            ]:
                if on:
                    emit(key, [(i, h), (i, low), point], open=o)
        if b and body > eps:
            po = b[-1][0]
            if (
                (c - o) * (prev - po) < 0
                and min(c, o) <= min(prev, po)
                and max(c, o) >= max(prev, po)
            ):
                emit(
                    "BullEngulf" if c > o else "BearEngulf",
                    [(i - 1, prev), point],
                    priorOpen=po,
                    open=o,
                )
        b.append((o, h, low, c, v))
        # Test previously known boundaries before incorporating today's pivot.
        for d, side in [(1, "Up"), (-1, "Down")]:
            ps = self.pivots[d]
            while ps and i - ps[0][0] > p.life:
                self.broken.discard((d, ps.popleft()[0]))
            if not ps:
                retire(("pivot", d))
            if ps and (d, ps[-1][0]) not in self.broken and d * (c - ps[-1][1]) > eps:
                self.broken.add((d, ps[-1][0]))
                pts = [ps[-1], point]
                if self.trend == -d:
                    emit("Invalid" + ("Down" if d == 1 else "Up"), pts)
                    emit("CHoCH" + side, pts)
                else:
                    emit("BOS" + side, pts)
                    if self.trend == d:
                        emit("Continue" + side, pts)
                self.trend = d
                self.since = i
            if d in self.pending:
                start, level, width, pts = self.pending[d]
                if i - start > p.wait:
                    del self.pending[d]
                elif d * (c - level) < -width:
                    emit("False" + side, [*pts, point], level=level)
                    del self.pending[d]
                elif (
                    low <= level + width
                    and h >= level - width
                    and d * (c - level) > width
                ):
                    emit("Retest" + side, [*pts, point], level=level)
                    key = "FlipSupport" if d == 1 else "FlipResistance"
                    emit(
                        key,
                        [*pts, point],
                        ("zone", -d),
                        "反向收盤穿越區域、被替換或逾期",
                        level=level,
                        width=width,
                    )
                    self.zones[-d] = (i, level, width, [*pts, point])
                    del self.pending[d]
            if d in self.zones:
                born, level, width, pts = self.zones[d]
                if i - born > p.life or d * (c - level) > width:
                    retire(("zone", d))
                    del self.zones[d]
                    if i - born <= p.life:
                        emit("Break" + side, [*pts, point], level=level, width=width)
                        self.pending[d] = (i, level, width, [*pts, point][-4:])
        if self.trend and i - self.since > p.life:
            emit(
                "Invalid" + ("Up" if self.trend > 0 else "Down"),
                [(self.since, self.trend_price), point],
            )
            self.trend = 0
        if self.trend and self.since == i:
            self.trend_price = c
        changed = False
        if len(b) >= 2 * n + 1:
            window = list(b)[-2 * n - 1 :]
            for d, k, name in [(1, 1, "High"), (-1, 2, "Low")]:
                y = window[n][k]
                if any(d * (y - x[k]) <= 0 for j, x in enumerate(window) if j != n):
                    continue
                if max(d * (y - x[3 - k]) for x in window[n + 1 :]) < eps:
                    continue
                ps = self.pivots[d]
                if ps and i - n - ps[-1][0] <= n:
                    continue
                mom = window[n][3] - b[-n - 6][3] if len(b) >= n + 6 else None
                pivot = (i - n, y, mom)
                emit(
                    "Swing" + name,
                    [pivot, point],
                    ("pivot", d),
                    "更新同側轉折、逾期或中斷",
                    delay=n,
                )
                if ps:
                    delta = y - ps[-1][1]
                    if abs(delta) > eps:
                        key = ("H" if delta > 0 else "L") + name[0]
                        emit(key, [ps[-1], pivot])
                        if (
                            d * delta > 0
                            and mom is not None
                            and ps[-1][2] is not None
                            and d * (mom - ps[-1][2]) < 0
                        ):
                            emit(
                                "BearDivergence" if d == 1 else "BullDivergence",
                                [ps[-1], pivot],
                                previous=ps[-1][2],
                                current=mom,
                            )
                ps.append(pivot)
                changed = True
                hits = [x for x in ps if abs(x[1] - y) <= eps]
                if len(hits) >= 2:
                    level = fmean(x[1] for x in hits)
                    width = max(eps, max(abs(x[1] - level) for x in hits))
                    if d * (c - level) <= width:
                        self.zones[d] = (i, level, width, hits)
                        emit(
                            "Resistance" if d == 1 else "Support",
                            hits,
                            ("zone", d),
                            "收盤穿越外緣、被替換或逾期",
                            level=level,
                            width=width,
                            touches=len(hits),
                        )
        hi, lo = self.pivots[1], self.pivots[-1]
        if changed and len(hi) >= 2 and len(lo) >= 2:
            for d in (1, -1):
                if all(
                    d * (ps[-1][1] - ps[-2][1]) > eps for ps in (hi, lo)
                ) and self.trend in (0, d):
                    self.trend = d
                    self.since = i
                    self.trend_price = c
        row["trend"] = self.trend
        for d, key in [(1, "Uptrend"), (-1, "Downtrend")]:
            state(key, self.trend == d, [*list(hi)[-2:], *list(lo)[-2:], point])
        for d, key in [(1, "resistance"), (-1, "support")]:
            if d in self.zones:
                _, level, width, _ = self.zones[d]
                row[key] = level
                row[key + "Distance"] = d * (level - c) / unit
                row[key + "Band"] = width
        pair = (
            tuple(self.zones[d][0] for d in (1, -1))
            if len(self.zones) == 2
            and row["resistance"] - row["support"]
            > row["resistanceBand"] + row["supportBand"]
            else None
        )
        if pair != self.range:
            retire("range")
            self.range = pair
            if pair:
                emit(
                    "Range",
                    self.zones[1][3] + self.zones[-1][3],
                    "range",
                    "任一區域更新或失效",
                )
        if pair:
            row.update(
                Range=1,
                rangeWidth=row["resistance"] - row["support"],
                duration=i - max(pair) + 1,
            )
        if hi and lo:
            recent, priorpivot = (
                (hi[-1], lo[-1]) if hi[-1][0] > lo[-1][0] else (lo[-1], hi[-1])
            )
            leg = recent[1] - priorpivot[1]
            if abs(leg) > eps:
                row.update(impulse=leg / unit, retracement=(recent[1] - c) / leg)
        self.geometry(i, c, unit, eps, changed, row, emit, retire)
        return row, events, dead, gap

    def geometry(self, i, c, unit, eps, changed, row, emit, retire):
        ps = [list(self.pivots[d])[-3:] for d in (1, -1)]
        p = self.p
        if self.shape:
            key, start, top, bot, u, low, pts, metrics = self.shape
            upper = top + u * (i - start)
            lower = bot + low * (i - start)
            if (
                upper <= lower
                or i - min(x[0] for x in pts) > p.life
                or c > upper + eps
                or c < lower - eps
                or changed
            ):
                if (
                    key.endswith(("Wedge", "Channel"))
                    and upper > lower
                    and i - min(x[0] for x in pts) <= p.life
                    and (c > upper + eps or c < lower - eps)
                ):
                    emit(
                        ("Wedge" if key.endswith("Wedge") else "Channel")
                        + ("Up" if c > upper else "Down"),
                        [*pts, (i, c)],
                        upper=upper,
                        lower=lower,
                        **metrics,
                    )
                retire("shape")
                self.shape = None
        if changed and all(len(x) == 3 for x in ps):
            pts = ps[0] + ps[1]
            span = i - min(x[0] for x in pts)
            u, top, a = fit(ps[0], i)
            low, bot, b = fit(ps[1], i)
            error = max(a + b) / unit
            initial = top - bot - (u - low) * span
            if (
                error <= p.fit
                and min(top - bot, initial) > 2 * eps
                and bot - eps <= c <= top + eps
            ):
                conv = 1 - (top - bot) / initial
                if conv >= 0.15:
                    key = (
                        "RisingWedge"
                        if u > 0 and low > 0
                        else "FallingWedge"
                        if u < 0 and low < 0
                        else "Converging"
                    )
                elif conv <= -0.15:
                    key = "Expanding"
                else:
                    move = (u + low) * span / 2
                    key = (
                        "FlatChannel"
                        if abs(move) <= unit
                        else "UpChannel"
                        if move > 0
                        else "DownChannel"
                    )
                metrics = dict(
                    slopeHigh=u,
                    slopeLow=low,
                    error=error,
                    touches=sum(x <= p.fit * unit for x in a + b),
                    convergence=conv,
                )
                self.shape = key, i, top, bot, u, low, pts, metrics
                emit(
                    key,
                    pts,
                    "shape",
                    "越界收盤、交會、新轉折或逾期",
                    upper=top,
                    lower=bot,
                    **metrics,
                )
        if self.shape:
            key, start, top, bot, u, low, pts, metrics = self.shape
            upper = top + u * (i - start)
            lower = bot + low * (i - start)
            row.update(metrics)
            row.update(
                upper=upper,
                lower=lower,
                distanceHigh=(upper - c) / unit,
                distanceLow=(c - lower) / unit,
                position=(c - lower) / (upper - lower),
                channel={"UpChannel": 1, "DownChannel": -1, "FlatChannel": 0}.get(key),
                wedge={"RisingWedge": 1, "FallingWedge": -1}.get(key),
            )
            row[key] = 1


def analyze(data, step, params, market="local", since=None, sink=None, outputs=None):
    engine = Engine(step, params, market)
    columns = outputs or [*REGISTRY, *FIELDS]
    if since is None:
        rows = np.empty((len(data), len(columns)))
    history = []
    for index, (t, o, h, low, c, v) in enumerate(data.itertuples(name=None)):
        record = since is not None or sink is not None
        row, events, dead, gap = engine.push(t, o, h, low, c, v, record)
        if since is None:
            rows[index] = [row.get(k, np.nan) for k in columns]
            if sink is not None:
                sink(
                    dict(
                        time=int(t),
                        step=step,
                        parameters=engine.params,
                        events=events,
                        invalidated=dead,
                        gap=gap,
                    )
                )
        elif t >= since:
            history.append(
                dict(time=int(t), values=row, events=events, invalidated=dead, gap=gap)
            )
    if since is not None:
        return history
    return pd.DataFrame(rows, index=data.index + step, columns=columns, dtype=float)
