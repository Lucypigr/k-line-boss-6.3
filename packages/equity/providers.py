"""Only public data hosts. No trading endpoints or user-selected URLs."""

import csv
import json
import os
import re
import time
from datetime import date, timedelta

import httpx

from packages.data.binance import fetch

from .rules import VENUES

PROVIDERS = {
    "TW": ["TWSE", "TPEX", "file"],
    "US": ["IEX", "AVdemo", "file"],
    "CRYPTO": ["binance", "local"],
}
IBM = "https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=IBM&outputsize=full&apikey=demo"
KEYS = ("APCA_API_KEY_ID", "APCA_API_SECRET_KEY")


_credentials = ()


def configure(interactive=False):
    """Capture credentials in this process only, never in argv or browser settings."""
    global _credentials
    values = tuple(os.environ.pop(k, "") for k in KEYS)
    if interactive:
        import getpass
        import sys

        if not sys.stdin.isatty():
            raise SystemExit("IEX 需本機互動終端機")
        values = tuple(getpass.getpass(k + " ") for k in KEYS)
        if not all(values):
            raise SystemExit("IEX 未設定")
    _credentials = values


def configured():
    return all(_credentials) if _credentials else all(os.getenv(k) for k in KEYS)


def catalog(m, get=fetch):
    if m == "TW":
        for venue, mode in [("TWSE", 2), ("TPEX", 4)]:
            text = get(
                f"https://isin.twse.com.tw/isin/C_public.jsp?strMode={mode}"
            ).decode("cp950", "replace")
            group = ""
            for row in re.split("</tr>", text, flags=re.I):
                cells = [
                    re.sub("<.*?>", "", v).strip()
                    for v in re.findall("<td[^>]*>(.*?)</td>", row, re.I | re.S)
                ]
                if len(cells) == 1:
                    group = cells[0]
                if group not in ("股票", "ETF") or len(cells) < 6:
                    continue
                parts = cells[0].split(maxsplit=1)
                if len(parts) == 2 and re.fullmatch("[0-9A-Z]+", parts[0]):
                    yield (
                        venue,
                        parts[0],
                        parts[1],
                        ("ETF" if group == "ETF" else "stock"),
                        cells[1],
                        cells[2].replace("/", "-"),
                    )
    else:
        for key in ["nasdaqlisted", "otherlisted"]:
            data = get("https://www.nasdaqtrader.com/dynamic/SymDir/" + key + ".txt")
            for r in csv.DictReader(data.decode("utf8").splitlines(), delimiter="|"):
                s = r.get("Symbol") or r.get("ACT Symbol")
                venue = (
                    {"N": "NYSE", "A": "AMEX", "P": "ARCA", "Z": "BATS"}.get(
                        r.get("Exchange")
                    )
                    if key == "otherlisted"
                    else "NASDAQ"
                )
                if (
                    not venue
                    or r.get("Test Issue") != "N"
                    or not re.fullmatch("[A-Z]{1,6}(?:[.][A-Z])?", s)
                ):
                    continue
                name = r["Security Name"]
                if r["ETF"] != "Y" and (
                    not re.search(
                        "common stock|ordinary shares|common shares", name, re.I
                    )
                    or re.search("preferred|warrant|units|rights", name, re.I)
                ):
                    continue
                yield venue, s, name, "ETF" if r["ETF"] == "Y" else "stock", "", ""


def parse_day(v):
    y, m, d = map(int, str(v).strip().replace("/", "-").split("-"))
    return date(y + 1911 if y < 1000 else y, m, d)


def month(blob, venue, symbol):
    obj = json.loads(blob)
    table = obj["tables"][0] if venue == "TPEX" else obj
    if symbol not in table.get("subtitle", table["title"]).split():
        raise ValueError("商品不符")
    unit = {"成交張數": 1000, "成交股數": 1}[table["fields"][1]]
    for r in table["data"]:

        def num(i, row=r):
            return float(row[i].replace(",", ""))

        yield parse_day(r[0]), [num(i) for i in range(3, 7)] + [num(1) * unit]


def history(venue, s, a, b, get=fetch):
    if VENUES[venue] == "TW":
        d = a.replace(day=1)
        while d <= b:
            url = (
                f"https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock?code={s}&date={d:%Y/%m/01}&response=json"
                if venue == "TPEX"
                else f"https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?date={d:%Y%m01}&stockNo={s}&response=json"
            )
            yield from month(get(url), venue, s)
            d = (d + timedelta(days=32)).replace(day=1)
    elif s == "IBM" and venue == "NYSE" and not configured():
        obj = json.loads(get(IBM))
        if obj["Meta Data"]["2. Symbol"] != s:
            raise ValueError("IBM 來源不符")
        for k, r in obj["Time Series (Daily)"].items():
            yield (
                parse_day(k),
                [
                    float(r[f"{i}. {field}"])
                    for i, field in enumerate("open high low close volume".split(), 1)
                ],
            )
    else:
        if not configured():
            raise ValueError("後端未設定 IEX，請使用授權檔案")
        headers = dict(
            zip(
                ("APCA-API-KEY-ID", "APCA-API-SECRET-KEY"),
                _credentials or tuple(os.environ[k] for k in KEYS),
                strict=True,
            )
        )
        for attempt in range(3):
            response = httpx.get(
                f"https://data.alpaca.markets/v2/stocks/{s}/bars",
                headers=headers,
                params=dict(
                    timeframe="1Day",
                    start=str(a),
                    end=str(b + timedelta(days=1)),
                    feed="iex",
                    adjustment="raw",
                    limit=10000,
                ),
                timeout=20,
            )
            if response.status_code == 200:
                break
            time.sleep(2**attempt)
        else:
            raise ValueError("IEX 無法取得")
        obj = response.json()
        if obj["symbol"] != s or obj.get("next_page_token"):
            raise ValueError("IEX 回應不完整")
        for row in obj["bars"]:
            yield parse_day(row["t"][:10]), [row[k] for k in "ohlcv"]


class DailyProvider:
    """M00 Provider adapter. Filter by actual session opens in a half-open UTC range."""

    def __init__(self, venue, source, loader=history):
        self.market = VENUES[venue]
        self.source = source
        self.venue = venue
        self.loader = loader

    def bars(self, instrument, timeframe, start, end):
        from datetime import UTC, datetime

        from packages.data.provider import Bar

        from .rules import CURRENCY, session

        if (
            timeframe != "1d"
            or not start.tzinfo
            or not end.tzinfo
            or start >= end
            or not re.fullmatch("[A-Z0-9][A-Z0-9.-]{0,15}", instrument)
        ):
            raise ValueError("需指定日線、有效商品與時區")
        first = start.astimezone(UTC).date()
        last = (end.astimezone(UTC) - timedelta(microseconds=1)).date()
        for d, values in self.loader(self.venue, instrument, first, last):
            if not first <= d <= last:
                continue
            hours = session(self.market, d)
            if not hours:
                raise ValueError("來源包含非交易日")
            opening = datetime.fromtimestamp(hours[0], UTC)
            if start <= opening < end:
                yield Bar(
                    instrument=instrument,
                    venue=self.venue,
                    currency=CURRENCY[self.market],
                    timeframe=timeframe,
                    opened_at=opening,
                    available_at=datetime.fromtimestamp(hours[1] + 1800, UTC),
                    **dict(
                        zip(
                            ("open", "high", "low", "close", "volume"),
                            values,
                            strict=True,
                        )
                    ),
                )
