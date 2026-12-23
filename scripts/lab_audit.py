"""Independent Decimal reproduction of daily top-ten, default rules only."""

import datetime as dt
import json
import sys
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal
from pathlib import Path


def reproduce(filename, start, days):
    rows = json.loads(Path(filename).read_text(), parse_float=Decimal)
    db = {s: {r[0]: r for r in v} for s, v in rows.items()}
    a = int(dt.datetime.fromisoformat(start + "T00:00:00+00:00").timestamp() / 3600)
    cash = Decimal(10000)
    tick = Decimal("0.000001")
    fee = Decimal("0.0005")
    slip = Decimal("0.0002")
    for day in range(days):
        t = a + 24 * day
        ranks = sorted(
            db, key=lambda s: (-Decimal(db[s][t - 1][2]) / db[s][t - 24][1], s)
        )
        budget = cash / 10
        for s in ranks[:10]:
            m = db[s]
            price = (m[t + 1][1] * (1 - slip)).quantize(tick, ROUND_FLOOR)
            close = (m[t + 25][1] * (1 + slip)).quantize(tick, ROUND_CEILING)
            amount = (budget / price / (1 + fee)).quantize(tick, ROUND_FLOOR)
            income = sum(m[j][4] * (m[j][8] or 0) for j in range(t + 2, t + 26))
            if any(
                m[j][5] * Decimal("1.005") >= price * 2 for j in range(t + 1, t + 25)
            ):
                raise ValueError("audit excludes liquidation")
            cash += amount * (price - close + income - (price + close) * fee)
    return cash


if __name__ == "__main__":
    print(reproduce(sys.argv[1], sys.argv[2], int(sys.argv[3])))
