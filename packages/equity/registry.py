"""Shared discovery across isolated physical catalogues. No implicit FX conversion."""

from packages.equity.rules import CURRENCY
from packages.indicators.registry import WARM
from packages.strategy.registry import REGISTRY
from packages.strategy.schema import Program

DATA_TYPES = (
    "1d",
    "minute",
    "institutional",
    "ownership",
    "financials",
    "disclosures",
    "odd_lot",
    "after_hours",
)


def instrument_id(venue, symbol):
    return f"{venue}:{symbol}"


def eligible(meta):
    if meta["market"] == "TW" and meta["asset"] == "ETF":
        if not meta["symbol"].isdigit() or any(
            word in meta["name"]
            for word in (
                "債",
                "正2",
                "反1",
                "期貨",
                "海外",
                "美國",
                "日本",
                "中國",
                "印度",
                "全球",
            )
        ):
            return "特殊或境外 ETF 規則待核對"
    if meta.get("gaps"):
        return "交易日缺漏"
    return ""


def required(program):
    return max(
        [2]
        + [
            t.lag
            + t.window
            + (
                WARM[t.key](**t.params)
                if t.key in WARM
                else 52 + t.params["confirm"]
                if t.key == "Regime"
                else 1
            )
            for t in program.terms()
        ]
    )


MINIMUM = {
    key: required(Program.model_validate(r["program"])) for key, r in REGISTRY.items()
}


def matrix(meta):
    block = eligible(meta)
    return dict(
        instrument=instrument_id(meta["venue"], meta["symbol"]),
        currency=CURRENCY[meta["market"]],
        types={k: k == "1d" for k in DATA_TYPES},
        strategies={
            key: block or (f"至少 {n} 根" if meta["count"] < n else "可研究")
            for key, n in MINIMUM.items()
        },
    )


def samples(venue, symbol):
    """Narrow dated reference cases. No inference from a price change."""
    if venue == "TWSE" and symbol == "2330":
        return [
            dict(
                kind="cash",
                ex="2025-" + d,
                pay=pay,
                amount=x,
                source="https://investor.tsmc.com/english/dividends",
            )
            for d, pay, x in [
                ("03-18", "2025-04-10", 4.50002042),
                ("06-12", "2025-07-10", 4.50002042),
                ("09-16", "2025-10-09", 5.00001754),
                ("12-11", "2026-01-08", 5.00001118),
            ]
        ]
    if venue == "TWSE" and symbol == "0050":
        return [
            dict(
                kind="halt", ex="2025-06-" + str(i), source="TWSE STOCK_DAY 0050 / 分割"
            )
            for i in (11, 12, 13, 16, 17)
        ] + [
            dict(
                kind="split", ex="2025-06-18", ratio=4, source="元大台灣50 2025/06 分割"
            )
        ]
    return []
