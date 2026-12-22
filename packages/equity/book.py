"""Cash equity day orders. Corporate entitlements belong to the prior closing holder."""

from datetime import UTC, date, datetime

import numpy as np
import pandas as pd

from packages.backtest.engine import Book, price
from packages.backtest.stats import report

from .rules import Actions, day, fees, limits, session, settle, tick


def run(data, signals, s, progress):
    from .registry import eligible

    if "eq" not in data.attrs or s.frame != "1d":
        raise ValueError("無股票版本")
    if eligible(data.attrs["eq"]):
        raise ValueError(eligible(data.attrs["eq"]))
    if len(data) < 2:
        raise ValueError("至少兩個交易日")
    meta = data.attrs["eq"]
    m, asset = meta["market"], meta["asset"]
    lot = 1000 if m == "TW" else 1
    book = Book(s.model_copy(update=dict(lot=lot, minimum=0)))
    actions = {}
    if "symbol" in meta and meta["symbol"] != s.symbol:
        raise ValueError("行情與策略商品不符")
    for event in Actions(meta | dict(symbol=s.symbol)).events(
        s.symbol,
        datetime.fromtimestamp(int(data.index[0]), UTC),
        datetime.fromtimestamp(int(data.index[-1]) + 86400, UTC),
    ):
        actions.setdefault(event["ex"], []).append(event)
    from packages.advanced.regime import risk_model

    risk = risk_model(data, s)
    due = []
    ledger = []
    events = []
    previous = 0
    net = 0
    basis = 0
    if s.engine == "vector":
        state = pd.Series(signals).replace(-1, np.nan).ffill().fillna(0).to_numpy()
        changes = np.diff(np.r_[0, state])
    names = sorted(
        (e for e in meta["events"] if e["kind"] == "rename"), key=lambda e: e["ex"]
    )
    for i, (t, op, h, low, c, v) in enumerate(data.itertuples(name=None)):
        if risk:
            s = risk(i)
            book.s = s.model_copy(update=dict(lot=lot, minimum=0))
        d = day(t)
        opening, close = session(m, d)
        if i % 32 == 0:
            progress(i / len(data))
        book.cash += sum(x for k, x in due if k <= d)
        due = [r for r in due if r[0] > d]
        ref = float(data.close.iloc[i - 1]) if i else c
        exempt = False
        for e in actions.get(str(d), []):
            exempt |= e["kind"] == "exception"
            ref = e["reference"] or (ref - e["amount"]) / e["ratio"]
            income = e["amount"] * book.lots * lot
            if income:
                pay = date.fromisoformat(e["pay"])
                if pay == d:
                    book.cash += income
                else:
                    due.append((pay, income))
                net += income
            if e["ratio"] != 1:
                q = book.lots * e["ratio"]
                if abs(q - round(q)) > 1e-8:
                    raise ValueError("公司行為產生零股或碎股，停止模擬")
                book.lots = round(q)
                book.average /= e["ratio"]
            events.append(
                dict(**e, income=income, shares=book.lots * lot, average=book.average)
            )
        if i:
            if s.engine == "vector":
                change = changes[i - 1]
            else:
                signal = signals[i - 1]
                change = signal - previous if signal >= 0 else 0
                previous += change
            buy = not book.lots
            kind = s.order
            base = op
            held = 0 if buy else i - book.entry_index
            requested = (buy and change > 0) or (not buy and change < 0)
            if (
                not buy
                and s.program
                and s.program.maxHold
                and held >= s.program.maxHold
            ):
                requested = True
                kind = "timeout"
            if not buy and (not requested or kind == "limit"):
                stop = book.average * (1 - s.stop / 100)
                take = book.average * (1 + s.take / 100)
                down = s.stop and low <= stop
                up = s.take and h >= take
                if up and down:
                    book.ambiguities.append(t)
                if down or up:
                    requested = True
                    kind = "stop" if down else "take"
                    base = (
                        low
                        if down and up and s.policy == "worst"
                        else min(op, stop)
                        if down
                        else max(op, take)
                    )
            if requested:
                book.s = book.s.model_copy(update=dict(tick=tick(m, asset, ref)))
                book.place(i, t, buy, kind, ref, op)
                order = book.orders[-1]
                order.update(held=held, session_open=opening)
                limit = order["limit"]
                if limit is not None:
                    limit = price(limit, tick(m, asset, limit), not buy)
                    order["limit"] = limit
                    if low > limit if buy else h < limit:
                        book.cancel("unfilled")
                    base = min(base, limit) if buy else max(base, limit)
                if m == "TW" and not exempt:
                    bottom, high = limits(asset, ref)
                    if (
                        (buy and base >= high)
                        or (not buy and base <= bottom)
                        or not bottom <= base <= high
                    ):
                        book.cancel("price_band")
                sign = 1 if buy else -1
                px = base * (1 + sign * (s.slip + s.spread / 2) / 10000)
                px = price(px, tick(m, asset, px), buy)
                if limit is not None:
                    px = min(limit, px) if buy else max(limit, px)
                if not low <= px <= h or (
                    m == "TW" and not exempt and not bottom <= px <= high
                ):
                    book.cancel("unobserved_price")
                capacity = (
                    int(data.volume.iloc[i - 1] * s.participation / 100 / lot)
                    if v
                    else 0
                )
                capacity = min(capacity, int(v // lot))
                if not capacity:
                    book.cancel("liquidity")
                if book.pending:
                    q = min(order["remaining"], capacity)
                    while q:
                        qty = q * lot
                        amount = qty * px
                        commission, tax = fees(m, asset, d, buy, qty, amount)
                        surcharge = (
                            amount * (s.maker if limit is not None else s.taker) / 10000
                        )
                        fee = commission + tax + surcharge
                        if not buy or amount + fee <= book.cash:
                            break
                        q = min(q - 1, int(max(0, book.cash - fee) / (px * lot)))
                    if not q:
                        book.reject("cash")
                    else:
                        if buy:
                            book.cash -= amount + fee
                            book.entry = t
                            book.entry_index = i
                            book.average = px
                            book.entries[t // 86400] = 1
                            basis = amount + fee
                            net = -basis
                        else:
                            due.append((settle(m, d), amount - fee))
                            net += amount - fee
                        book.lots += sign * q
                        if not book.lots:
                            book.trades.append(
                                dict(
                                    entry=book.entry,
                                    exit=t,
                                    seconds=t - book.entry,
                                    net=net,
                                    capital=basis,
                                )
                            )
                            book.average = 0
                            book.last_exit = i
                        drag = max(0, sign * (px - base)) * qty
                        spread = min(drag, base * qty * s.spread / 20000)
                        book.fills.append(
                            dict(
                                order=order["id"],
                                time=t,
                                bar=i,
                                buy=buy,
                                kind=kind,
                                maker=limit is not None,
                                price=px,
                                qty=qty,
                                fee=fee,
                                commission=commission,
                                tax=tax,
                                spread=spread,
                                slippage=drag - spread,
                                cash=book.cash,
                                position=book.lots * lot,
                                settlement=str(settle(m, d)),
                            )
                        )
                        order["remaining"] -= q
                        order["status"] = "partial" if order["remaining"] else "filled"
                        if order["remaining"]:
                            order["reason"] = "day_expired"
                        book.pending = None
                order["remaining"] *= lot
        pos = book.lots * lot
        pending = sum(v for _, v in due)
        ledger.append(
            dict(
                time=t,
                symbol=next(
                    (e["previous"] for e in names if e["ex"] > str(d)), s.symbol
                ),
                open=op,
                high=h,
                low=low,
                close=c,
                volume=v,
                cash=book.cash,
                position=pos,
                receivable=pending,
                equity=book.cash + pos * c + pending,
                signal=int(signals[i]),
                confirmed_at=close + 1800,
            )
        )
    frame = pd.DataFrame(ledger)
    stats, dd = report(
        frame.equity.values,
        frame.position.values,
        frame.close.values,
        book.fills,
        book.trades,
        s.cash,
        86400,
        252,
    )
    frame["drawdown"] = -dd
    progress(1)
    return dict(
        stats=stats,
        orders=book.orders,
        fills=book.fills,
        trades=book.trades,
        ambiguities=book.ambiguities,
        ledger=frame,
        corporate=events,
        totalReturnVerified=False,
    )
