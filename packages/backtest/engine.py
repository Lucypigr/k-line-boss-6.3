"""Single spot instrument. All order times identify UTC bar buckets."""

from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal

import numpy as np
import pandas as pd

from packages.data.quality import STEPS

from .model import validate_bars
from .stats import report


def units(x, unit, up=False):
    return int(
        (Decimal(str(x)) / Decimal(str(unit))).to_integral_value(
            rounding=ROUND_CEILING if up else ROUND_FLOOR
        )
    )


def price(x, tick, up=False):
    return float(Decimal(str(tick)) * units(x, tick, up))


class Book:
    def __init__(self, s):
        self.s = s
        self.cash = s.cash
        self.lots = 0
        self.average = 0
        self.orders = []
        self.fills = []
        self.trades = []
        self.pending = None
        self.ambiguities = []
        self.last_exit = None
        self.entries = {}

    def cancel(self, why):
        if self.pending:
            self.pending.update(status="cancelled", reason=why)
            self.pending = None

    def place(self, i, t, buy, kind, reference, opening=None):
        s = self.s
        self.cancel("replaced")
        limit = None
        if kind == "limit":
            limit = price(
                reference * (1 + (-1 if buy else 1) * s.offset / 10000), s.tick, not buy
            )
        basis = limit if limit is not None else reference
        reserve = (1 + (s.spread / 2 + s.slip) / 10000) * (1 + s.taker / 10000)
        lots = (
            units(self.cash * s.size / 100 / (basis * reserve), s.lot)
            if buy and basis > 0
            else self.lots
        )
        if (
            buy
            and kind == "market"
            and (s.strategy == "Hold" or (s.program and s.program.quoteBudget))
        ):
            # Fixed quote budget decided at close, converted at the first executable ask.
            basis = price(opening * (1 + (s.spread / 2 + s.slip) / 10000), s.tick, True)
            lots = units(
                self.cash * s.size / 100 / (basis * (1 + s.taker / 10000)), s.lot
            )
        self.pending = dict(
            id=len(self.orders) + 1,
            time=t,
            bar=i,
            buy=buy,
            kind=kind,
            limit=limit,
            reference=reference,
            qty=lots * s.lot,
            remaining=lots,
            status="open",
            reason="",
        )
        self.orders.append(self.pending)
        if buy and s.program:
            if self.last_exit is not None and i - self.last_exit <= s.program.cooldown:
                self.reject("cooldown")
                return
            if s.program.perDay and self.entries.get(t // 86400, 0) >= s.program.perDay:
                self.reject("frequency")
                return
        if lots <= 0 or basis <= 0 or basis * lots * s.lot < s.minimum:
            self.reject("minimum")

    def reject(self, why):
        self.pending.update(status="rejected", reason=why)
        self.pending = None

    def match(self, i, t, op, hi, lo, capacity):
        o = self.pending
        if not o:
            return capacity
        s = self.s
        buy = o["buy"]
        sign = 1 if buy else -1
        limit = o["limit"]
        maker = False
        base = op
        if limit is not None:
            if lo > limit if buy else hi < limit:
                return capacity
            maker = i > o["bar"] or sign * (op - limit) > 0
            base = min(op, limit) if buy else max(op, limit)
        q = min(o["remaining"], capacity)
        if not q:
            return capacity
        spread = 0 if maker else base * s.spread / 20000
        slip = 0 if maker else base * s.slip / 10000
        px = price(base + sign * (spread + slip), s.tick, buy)
        if limit is not None:
            px = min(limit, px) if buy else max(limit, px)
        amount = q * s.lot
        cost = amount * px
        fee = cost * (s.maker if maker else s.taker) / 10000
        if px <= 0 or (buy and cost + fee > self.cash + 1e-10):
            self.reject("cash" if px > 0 else "tick")
            return capacity
        if buy:
            if not self.lots:
                self.entry = t
                self.entry_index = i
                self.entries[t // 86400] = self.entries.get(t // 86400, 0) + 1
                self.start_cash = self.cash
                self.round_cost = 0
            self.average = (self.lots * self.average + q * px) / (self.lots + q)
            self.round_cost += cost + fee
        self.cash = max(0.0, self.cash - sign * cost - fee)
        self.lots += sign * q
        if self.lots == 0:
            self.last_exit = i
            self.trades.append(
                dict(
                    entry=self.entry,
                    exit=t,
                    seconds=t - self.entry,
                    net=self.cash - self.start_cash,
                    capital=self.round_cost,
                )
            )
            self.average = 0
        drag = max(0, sign * (px - base))
        self.fills.append(
            dict(
                order=o["id"],
                time=t,
                bar=i,
                buy=buy,
                kind=o["kind"],
                maker=maker,
                price=px,
                qty=amount,
                fee=fee,
                spread=min(spread, drag) * amount,
                slippage=min(slip, max(0, drag - spread)) * amount,
                cash=self.cash,
                position=self.lots * s.lot,
            )
        )
        o["remaining"] -= q
        o["status"] = "partial" if o["remaining"] else "filled"
        if not o["remaining"]:
            self.pending = None
        return capacity - q

    def protect(self, i, t, op, hi, lo, capacity, intrabar):
        s = self.s
        if not self.lots or (
            self.pending and self.pending["kind"] in ("stop", "take", "timeout")
        ):
            return
        stop = max(
            s.tick,
            price(
                Decimal(str(self.average)) * (1 - Decimal(str(s.stop)) / 100), s.tick
            ),
        )
        take = price(
            Decimal(str(self.average)) * (1 + Decimal(str(s.take)) / 100), s.tick, True
        )
        a = s.stop and lo <= stop
        b = s.take and hi >= take
        if not (a or b):
            return
        if a and b and (intrabar or stop < op < take):
            self.ambiguities.append(t)
            fill = lo if s.policy == "worst" else stop
            kind = "stop"
        elif a and (intrabar or not b or op < take):
            fill, kind = min(op, stop), "stop"
        elif intrabar:
            # A touched high might precede an intrabar limit entry.
            return
        else:
            fill, kind = max(op, take), "take"
        self.place(i, t, False, kind, fill)
        self.match(i, t, fill, hi, lo, capacity)


def simulate(data, signals, s, progress=lambda p: None, *, book_factory=Book):
    if s.source.startswith("eq-"):
        from packages.equity.book import run

        return run(data, signals, s, progress)
    """Vector mode skips idle spans. Resting orders and barriers retain event semantics."""
    step = STEPS[s.frame]
    validate_bars(data, step)
    from packages.advanced.regime import risk_model

    risk = risk_model(data, s)
    n = len(data)
    ts = data.index.tolist()
    op, hi, lo, close, volume = (
        data[k].to_numpy(float) for k in ("open", "high", "low", "close", "volume")
    )
    if s.engine == "vector":
        state = pd.Series(signals).replace(-1, np.nan).ffill().fillna(0).to_numpy()
        actions = np.r_[0, np.diff(np.r_[0, state[:-1]])]
    sparse = s.engine == "vector"
    if sparse:
        events = np.flatnonzero(actions).tolist() + [n]
    else:
        previous = 0
        cash = np.full(n, s.cash, dtype=float)
        pos = np.zeros(n)
    book = book_factory(s)
    i = 1
    cursor = 0
    last = -1
    while i < n:
        if (
            sparse
            and not book.pending
            and not (
                book.lots and (s.stop or s.take or (s.program and s.program.maxHold))
            )
        ):
            while events[cursor] < i:
                cursor += 1
            i = events[cursor]
            if i == n:
                break
        if i // 256 != last:
            progress(i / n)
            last = i // 256
        if risk:
            book.s = s = risk(i)
        t = int(ts[i])
        if sparse:
            action = actions[i]
        else:
            cash[i - 1], pos[i - 1] = book.cash, book.lots * s.lot
            current = signals[i - 1]
            action = 0 if current < 0 else current - previous
            previous += action
        if (
            s.program
            and s.program.maxHold
            and book.lots
            and i - book.entry_index >= s.program.maxHold
            and not (
                book.pending and book.pending["kind"] in ("stop", "take", "timeout")
            )
        ):
            book.place(i, t, False, "timeout", float(close[i - 1]))
            book.orders[-1]["held"] = i - book.entry_index
        if action and not (
            book.pending and book.pending["kind"] in ("stop", "take", "timeout")
        ):
            book.cancel("signal")
            if (action > 0) == (book.lots == 0):
                book.place(
                    i, t, bool(action > 0), s.order, float(close[i - 1]), float(op[i])
                )
        capacity = units(float(volume[i - 1]) * s.participation / 100, s.lot)
        opening, high, low = map(float, (op[i], hi[i], lo[i]))
        before = book.lots
        resting = book.pending and book.pending["limit"]
        if before and (s.stop or s.take) and resting:
            # A resting exit above the open cannot outrank an ambiguous downside stop.
            uncertain_exit = (
                not book.pending["buy"]
                and opening < resting <= high
                and s.stop
                and low
                <= max(
                    s.tick,
                    price(
                        Decimal(str(book.average)) * (1 - Decimal(str(s.stop)) / 100),
                        s.tick,
                    ),
                )
            )
            if uncertain_exit:
                book.protect(i, t, opening, high, low, capacity, False)
                if t not in book.ambiguities:
                    book.ambiguities.append(t)
            else:
                book.protect(i, t, opening, opening, opening, capacity, False)
            if not book.lots or (
                book.pending and book.pending["kind"] in ("stop", "take", "timeout")
            ):
                i += 1
                continue
        left = book.match(i, t, opening, high, low, capacity)
        if book.lots and (s.stop or s.take):
            book.protect(
                i,
                t,
                opening,
                high,
                low,
                left,
                bool(resting and book.lots > before and opening > resting),
            )
        if (
            book.pending
            and i - book.pending["bar"] + 1 >= s.ttl
            and book.pending["kind"] not in ("stop", "take", "timeout")
        ):
            book.cancel("expired")
        i += 1
    book.cancel("end")
    progress(1)
    # Scatter sparse post-fill balances, including both legs of same-bar exits.
    if sparse:
        ix = np.searchsorted([f["bar"] for f in book.fills], np.arange(n), side="right")
        cash = np.array([s.cash] + [f["cash"] for f in book.fills])[ix]
        pos = np.array([0.0] + [f["position"] for f in book.fills])[ix]
    else:
        cash[-1], pos[-1] = book.cash, book.lots * s.lot
    equity = cash + pos * close
    stats, dd = report(equity, pos, close, book.fills, book.trades, s.cash, step)
    for order in book.orders:
        order["remaining"] *= s.lot
    return dict(
        stats=stats,
        orders=book.orders,
        fills=book.fills,
        trades=book.trades,
        ambiguities=book.ambiguities,
        ledger=pd.DataFrame(
            dict(
                time=ts,
                open=op,
                high=hi,
                low=lo,
                close=close,
                volume=volume,
                cash=cash,
                position=pos,
                equity=equity,
                drawdown=-dd,
                signal=signals,
            )
        ),
    )
