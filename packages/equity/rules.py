from datetime import UTC, date, datetime, timedelta
from math import ceil, floor
from zoneinfo import ZoneInfo

TW = set(
    "2024-01-01 2024-02-06 2024-02-07 2024-02-08 2024-02-09 2024-02-10 2024-02-11 2024-02-12 2024-02-13 2024-02-14 2024-02-28 2024-04-04 2024-04-05 2024-05-01 2024-06-10 2024-09-17 2024-10-10 2025-01-01 2025-01-23 2025-01-24 2025-01-27 2025-01-28 2025-01-29 2025-01-30 2025-01-31 2025-02-28 2025-04-03 2025-04-04 2025-05-01 2025-05-30 2025-05-31 2025-09-28 2025-09-29 2025-10-06 2025-10-10 2025-10-24 2025-10-25 2025-12-25 2026-01-01 2026-02-12 2026-02-13 2026-02-15 2026-02-16 2026-02-17 2026-02-18 2026-02-19 2026-02-20 2026-02-27 2026-02-28 2026-04-03 2026-04-04 2026-04-05 2026-04-06 2026-05-01 2026-06-19 2026-09-25 2026-09-28 2026-10-09 2026-10-10 2026-10-25 2026-10-26 2026-12-25".split()
)
TW.update("2024-07-24 2024-07-25 2024-10-02 2024-10-03 2024-10-31".split())
US = set(
    """2024-01-01 2024-01-15 2024-02-19 2024-03-29 2024-05-27 2024-06-19 2024-07-04 2024-09-02 2024-11-28 2024-12-25
2025-01-01 2025-01-09 2025-01-20 2025-02-17 2025-04-18 2025-05-26 2025-06-19 2025-07-04 2025-09-01 2025-11-27 2025-12-25
2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25""".split()
)
EARLY = set(
    "2024-07-03 2024-11-29 2024-12-24 2025-07-03 2025-11-28 2025-12-24 2026-11-27 2026-12-24".split()
)
CURRENCY = {"TW": "TWD", "US": "USD", "CRYPTO": "quote"}
VENUES = {
    "TWSE": "TW",
    "TPEX": "TW",
    "NYSE": "US",
    "NASDAQ": "US",
    "ARCA": "US",
    "AMEX": "US",
    "BATS": "US",
}
RULES = "EQ-2026.1"
DAY = 86400


def day(t):
    return datetime.fromtimestamp(int(t), UTC).date()


def stamp(d):
    return (d - date(1970, 1, 1)).days * DAY


def session(m, d):
    if not 2024 <= d.year <= 2026:
        raise ValueError("交易日曆僅支援 2024–2026")
    tw = m == "TW"
    if d.weekday() > 4 or str(d) in (TW if tw else US):
        return None
    zone = ZoneInfo("Asia/Taipei" if tw else "America/New_York")

    def at(h, n):
        return int(datetime(d.year, d.month, d.day, h, n, tzinfo=zone).timestamp())

    return at(9, 0 if tw else 30), at(
        13 if tw or str(d) in EARLY else 16, 30 if tw else 0
    )


def settle(m, d):
    n = 2 if m == "TW" or str(d) < "2024-05-28" else 1
    while n:
        d += timedelta(days=1)
        if d.year > 2026:
            return date.max
        if (
            m == "TW"
            and str(d)
            in "2024-02-06 2024-02-07 2025-01-23 2025-01-24 2026-02-12 2026-02-13".split()
        ):
            n -= 1
        elif session(m, d) and not (
            m == "US"
            and str(d)
            in "2024-10-14 2024-11-11 2025-10-13 2025-11-11 2026-10-12 2026-11-11".split()
        ):
            n -= 1
    return d


def tick(m, asset, p):
    if m == "US":
        return 0.01 if p >= 1 else 0.0001
    if asset == "ETF":
        return 0.01 if p < 50 else 0.05
    return next(
        v
        for edge, v in [
            (10, 0.01),
            (50, 0.05),
            (100, 0.1),
            (500, 0.5),
            (1000, 1),
            (float("inf"), 5),
        ]
        if p < edge
    )


def limits(asset, p):
    lo, hi = p * 0.9, p * 1.1
    a, b = tick("TW", asset, lo), tick("TW", asset, hi)
    return round(ceil(lo / a - 1e-8) * a, 4), round(floor(hi / b + 1e-8) * b, 4)


def fees(m, asset, d, buy, qty, value):
    if m == "TW":
        return max(20, floor(value * 0.001425)), 0 if buy else floor(
            value * (0.001 if asset == "ETF" else 0.003)
        )
    sec = (
        20.6
        if str(d) >= "2026-04-04"
        else 0
        if str(d) >= "2025-05-14"
        else 27.8
        if str(d) >= "2024-05-22"
        else 8
    )
    rate, cap = (0.000195, 9.79) if d.year >= 2026 else (0.000166, 8.30)
    return round(min(value * 0.01, max(1, qty * 0.005)), 2), 0 if buy else (
        ceil(value * sec / 10000) + ceil(min(cap, qty * rate) * 100)
    ) / 100


class ExchangeCalendar:
    def __init__(self, market):
        self.market = market

    def is_open(self, instant):
        if instant.tzinfo is None:
            raise ValueError("時間須含時區")
        if self.market == "CRYPTO":
            return True
        local = instant.astimezone(
            ZoneInfo("Asia/Taipei" if self.market == "TW" else "America/New_York")
        )
        hours = session(self.market, local.date())
        return bool(hours and hours[0] <= instant.timestamp() < hours[1])


class Actions:
    def __init__(self, meta):
        self.meta = meta

    def events(self, instrument, start, end):
        if not start.tzinfo or not end.tzinfo or self.meta["symbol"] != instrument:
            raise ValueError("事件商品或時區不符")
        for event in self.meta["events"]:
            d = date.fromisoformat(event["ex"])
            hours = session(self.meta["market"], d)
            t = hours[0] if hours else stamp(d)
            if start.timestamp() <= t < end.timestamp():
                yield event
