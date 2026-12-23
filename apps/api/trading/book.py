"""Single spot sleeve ledger. Decimal strings on disk and wire."""

import json
import sqlite3
from contextlib import closing

from .venue import D, money, ms, require, rounded


class Journal:
    def __init__(self, root):
        self.path = root / "trading.sqlite"
        self.lock = None

    def start(self):
        self.lock = sqlite3.connect(
            self.path.with_suffix(".lock"), timeout=0, check_same_thread=False
        )
        self.lock.execute("BEGIN EXCLUSIVE")
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS books (name TEXT PRIMARY KEY,payload TEXT)"
            )

    def read(self, name):
        with closing(sqlite3.connect(self.path)) as db:
            row = db.execute(
                "SELECT payload FROM books WHERE name=?", (name,)
            ).fetchone()
            return json.loads(row[0]) if row else None

    def paper_reports(self):
        with closing(sqlite3.connect(self.path)) as db:
            for row in db.execute(
                "SELECT payload FROM books WHERE name LIKE 'paper:%'"
            ):
                b = json.loads(row[0])
                if not b["events"] or not b["fills"]:
                    continue
                event = b["events"][-1]
                yield dict(
                    symbol=b["symbol"],
                    strategy=event.get("strategy", ""),
                    identity=b["identity"],
                    fees=b["fees"],
                    position=b["position"],
                    performance=performance(b),
                )

    def write(self, name, book):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute(
                "REPLACE INTO books VALUES(?,?)",
                (name, json.dumps(book, allow_nan=False)),
            )


def initial(symbol, cash, identity):
    return dict(
        symbol=symbol,
        identity=identity,
        initial=cash,
        cash=cash,
        position="0",
        cost="0",
        realized="0",
        fees={},
        orders=[],
        fills=[],
        alerts=[],
        last=0,
        signal="等待新收盤",
        rounds=0,
        events=[],
    )


def pending(b):
    if (
        b
        and b["orders"]
        and b["orders"][-1]["status"] in ("UNKNOWN", "NEW", "PARTIALLY_FILLED")
    ):
        return b["orders"][-1]


def marks(b, q):
    value = D(b["position"]) * D(q["bid"])
    equity = D(b["cash"]) + value
    return dict(
        value=money(value),
        equity=money(equity),
        weight=money(value * 100 / equity if equity else 0),
        pnl=money(equity - D(b["initial"])),
        unrealized=money(value - D(b["cost"])),
    )


def check_order(b, q, c, o):
    require(not pending(b), "尚有未結委託，請先對帳或撤單")
    qty, price = D(o["qty"]), D(o["limit"])
    amount = qty * price
    require(
        D(q["minQty"]) <= qty <= D(q["maxQty"]) and qty % D(q["step"]) == 0,
        "數量不符合交易單位",
    )
    require(
        D(q["minPrice"]) <= price <= D(q["maxPrice"]) and price % D(q["tick"]) == 0,
        "價格不符合跳動單位",
    )
    require(
        D(q["minimum"]) <= amount <= c.cap
        and (not D(q["maximum"]) or amount <= D(q["maximum"])),
        "未達最低金額或超過單筆限制",
    )
    if o["side"] == "BUY":
        require(price <= D(q["ask"]) * D("1.01"), "買價超過賣一 1%")
        require(amount * D("1.005") <= D(b["cash"]), "可用資金不足（保留 0.5%）")
        existing = D(b["position"]) * D(q["ask"])
        require(amount + existing <= c.position, "持倉超過限額")
        require(
            amount * D("1.005") <= c.principal, "超過單筆風險預算（本金含費用緩衝）"
        )
        require(
            (amount + existing) * 100
            <= (D(b["cash"]) + D(b["position"]) * D(q["bid"]) - amount * D("0.005"))
            * c.exposure,
            "超過總曝險比例",
        )
    else:
        require(qty <= D(b["position"]), "現貨不足，禁止放空")
        require(price >= D(q["bid"]) * D(".99"), "賣價低於買一 1%")


def fill(b, q, o, trade):
    key = o["id"] + "-" + str(trade["id"])
    if any(t["key"] == key for t in b["fills"]):
        return
    qty, price, amount, fee = [
        D(trade[k]) for k in ("qty", "price", "quoteQty", "commission")
    ]
    base, cash, cost, realized = [
        D(b[k]) for k in ("position", "cash", "cost", "realized")
    ]
    asset = trade["commissionAsset"]
    buy = o["side"] == "BUY"
    require(
        qty > 0
        and price > 0
        and amount > 0
        and fee >= 0
        and (price <= D(o["limit"]) if buy else price >= D(o["limit"])),
        "異常成交價格或數量",
    )
    require(
        not fee or asset in (q["base"], q["quote"]),
        "第三幣別手續費，請停用折抵並人工核帳",
    )
    delta = qty * (1 if buy else -1) - (fee if asset == q["base"] else 0)
    flow = amount * (-1 if buy else 1) - (fee if asset == q["quote"] else 0)
    require(base + delta >= 0 and cash + flow >= 0 and delta != 0, "帳本餘額異常")
    if buy:
        cost -= flow
    else:
        removed = cost if base == -delta else cost * (-delta) / base
        cost -= removed
        realized += flow - removed
        if base + delta < D(q["step"]):
            b["rounds"] += 1
    total = D(o["filled"]) + qty
    require(total <= D(o["qty"]), "成交數量超出委託")
    o["filled"] = money(total)
    b.update(
        position=money(base + delta),
        cash=money(cash + flow),
        cost=money(cost),
        realized=money(realized),
    )
    b["fees"][asset] = money(D(b["fees"].get(asset, 0)) + fee)
    b["fills"].append(
        dict(
            key=key,
            side=o["side"],
            price=money(price),
            qty=money(qty),
            fee=money(fee),
            asset=asset,
            amount=money(amount),
            at=trade["time"],
            realized=b["realized"],
            rounds=b["rounds"],
            cash=b["cash"],
            position=b["position"],
            bar=o["bar"],
        )
    )


def match(b, q):
    o = pending(b)
    if not o:
        return
    if q["update"] <= b.get(o["side"], -1):
        if o["tif"] == "IOC":
            o["status"] = "EXPIRED"
        return
    buy = o["side"] == "BUY"
    k = "ask" if buy else "bid"
    price = D(q[k])
    if price <= D(o["limit"]) if buy else price >= D(o["limit"]):
        qty = min(rounded(D(q[k + "Qty"]), D(q["step"])), D(o["qty"]) - D(o["filled"]))
        if qty:
            b[o["side"]] = q["update"]
            fill(
                b,
                q,
                o,
                dict(
                    id=q["update"],
                    qty=qty,
                    price=price,
                    quoteQty=price * qty,
                    commission=price * qty * D(".001"),
                    commissionAsset=q["quote"],
                    time=ms(),
                ),
            )
            o["status"] = (
                "FILLED" if D(o["qty"]) == D(o["filled"]) else "PARTIALLY_FILLED"
            )
    if pending(b) and o["tif"] == "IOC":
        o["status"] = "EXPIRED"


def reconcile(b, q, venue):
    o = pending(b)
    if not o:
        return
    r = venue.lookup(o)
    require(
        r["clientOrderId"] == o["id"]
        and r["symbol"] == o["symbol"]
        and r["side"] == o["side"]
        and D(r["origQty"]) == D(o["qty"])
        and D(r["price"]) == D(o["limit"]),
        "委託識別不符",
    )
    if D(r["executedQty"]):
        for t in venue.fills(o, r["orderId"]):
            require(
                t["orderId"] == r["orderId"]
                and t["symbol"] == o["symbol"]
                and t["isBuyer"] == (o["side"] == "BUY"),
                "成交識別不符",
            )
            fill(b, q, o, t)
    require(
        D(o["filled"]) == D(r["executedQty"])
        and r["status"]
        in (
            "FILLED",
            "PARTIALLY_FILLED",
            "CANCELED",
            "NEW",
            "REJECTED",
            "EXPIRED",
            "EXPIRED_IN_MATCH",
        ),
        "成交尚未完全對帳",
    )
    o["status"] = r["status"]


def observe(b, q, limit):
    """UTC observed-day ledger. Lock persists across reconnect and price recovery."""
    day = int(q["at"]) // 86400000
    cumulative = marks(b, q)["pnl"]
    old = b.get("daily")
    require(not old or old["day"] <= day, "行情日期倒退")
    if not old or day != old["day"]:
        b["daily"] = dict(
            day=day, base=old["last"] if old else cumulative, limit=limit, locked=False
        )
        if old:
            b["alerts"].append(
                dict(
                    at=ms(),
                    message=f"UTC 換日，前期損益 {old['pnl']}，以末次觀測淨值結轉",
                )
            )
    d = b["daily"]
    d["limit"] = min(d["limit"], limit)
    d["last"] = cumulative
    d["pnl"] = money(D(cumulative) - D(d["base"]))
    if D(d["pnl"]) <= -d["limit"]:
        d["locked"] = True
    return d


def performance(b):
    """Realized round equity only. No assumption about legacy partial fills."""
    capital = D(b["initial"])
    peak = capital
    worst = D(0)
    values = [capital]
    nets = []
    for f in b["fills"]:
        if "rounds" not in f:
            return None
        if f["rounds"] > len(nets):
            v = capital + D(f["realized"])
            nets.append(v - values[-1])
            values.append(v)
            peak = max(peak, v)
            worst = max(worst, 1 - v / peak)
    wins = [v for v in nets if v > 0]
    losses = [-v for v in nets if v < 0]
    return dict(
        trades=len(nets),
        net=float(sum(nets)),
        winRate=len(wins) / len(nets) if nets else None,
        payoff=float(sum(wins) * len(losses) / (sum(losses) * len(wins)))
        if wins and losses
        else None,
        drawdown=float(worst) if nets else None,
        equity=list(map(float, values)),
    )
