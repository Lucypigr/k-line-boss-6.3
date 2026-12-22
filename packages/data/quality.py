"""Immutable UTC bars. Time represented as integer seconds at the storage boundary."""

import re
import time
from collections import Counter
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation, localcontext
from itertools import groupby

STEPS = {"1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400}
FIELDS = ["timestamp", "open", "high", "low", "close", "volume"]
SCALE = {10: 1, 13: 1000, 16: 1000000}


class DataError(ValueError):
    pass


def epoch(value):
    text = str(value).strip()
    if text.isdigit():
        factor = SCALE[len(text)]
        if int(text) % factor:
            raise ValueError
        return int(text) // factor
    dt = datetime.fromisoformat(text)
    if not dt.tzinfo or dt.microsecond:
        raise ValueError
    return int(dt.timestamp())


def price(value):
    if not re.fullmatch(
        r"[+-]?\d{1,20}(?:\.\d{1,18})?(?:[Ee][+-]?\d{1,2})?", str(value)
    ):
        raise ValueError
    x = Decimal(str(value))
    if x.adjusted() > 19 or x.as_tuple().exponent < -18:
        raise ValueError
    return x


def clean(records, frame, day=None, now=None):
    step = STEPS[frame]
    now = int(time.time()) if now is None else now
    report = Counter(input=0)
    rows = {}
    for raw in records:
        report["input"] += 1
        try:
            t = epoch(raw[0])
            if t < 1483228800 or t % step or t > now + 86400:
                raise ValueError
            if day is not None:
                factor = 1000000 if day >= 1735689600 else 1000
                if (
                    not day <= t < day + 86400
                    or int(raw[0]) != t * factor
                    or int(raw[6]) != (t + step) * factor - 1
                ):
                    raise ValueError
        except (IndexError, KeyError, TypeError, ValueError, OverflowError):
            report["timestamp"] += 1
            continue
        if t + step > now:
            report["unfinished"] += 1
            continue
        try:
            o, h, low, c = map(price, raw[1:5])
            if not 0 < low <= min(o, c) <= max(o, c) <= h:
                raise ValueError
        except (ValueError, InvalidOperation):
            report["ohlc"] += 1
            continue
        try:
            v = price(raw[5])
            if v < 0:
                raise ValueError
        except (IndexError, ValueError, InvalidOperation):
            report["volume"] += 1
            continue
        row = (t, o, h, low, c, v)
        if t in rows:
            report["duplicate" if rows[t] == row else "conflict"] += 1
            continue
        rows[t] = row
    result = sorted(rows.values())
    report["accepted"] = len(result)
    report["gaps"] = (
        86400 // step
        if day is not None
        else ((result[-1][0] - result[0][0]) // step + 1 if result else 0)
    ) - len(result)
    return result, dict(report)


def aggregate(rows, source, target):
    """Only complete aligned groups of contiguous final bars are eligible."""
    a, b = STEPS[source], STEPS[target]
    if a >= b or b % a:
        raise DataError("invalid_aggregation")
    for t, group in groupby(rows, lambda r: r[0] // b * b):
        part = list(group)
        if [r[0] for r in part] != list(range(t, t + b, a)):
            continue
        with localcontext() as context:
            context.prec = 48
            volume = sum(r[5] for r in part)
        yield (
            t,
            part[0][1],
            max(r[2] for r in part),
            min(r[3] for r in part),
            part[-1][4],
            volume,
        )


def iso(t):
    return datetime.fromtimestamp(t, UTC).isoformat().replace("+00:00", "Z")
