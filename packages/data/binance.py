import csv
import hashlib
import io
import json
import threading
import time
import zipfile
from datetime import UTC, datetime

import httpx

from .provider import Bar
from .quality import STEPS, DataError, clean

INFO = "https://data-api.binance.vision/api/v3/exchangeInfo"
ARCHIVE = "https://data.binance.vision/data/spot"
_lock = threading.Lock()
_next = 0.0


def fetch(url, cancel=lambda: None):
    global _next
    for attempt in range(4):
        while True:
            cancel()
            with _lock:
                delay = _next - time.monotonic()
                if delay <= 0:
                    _next = time.monotonic() + 0.4
                    break
            if delay > 120:
                raise DataError("rate_limited")
            time.sleep(min(delay, 0.2))
        try:
            with httpx.stream("GET", url, timeout=25) as response:
                code = response.status_code
                if code == 200:
                    buf = bytearray()
                    for chunk in response.iter_bytes():
                        cancel()
                        buf.extend(chunk)
                        if len(buf) > 64 * 1024 * 1024:
                            raise DataError("oversized")
                    return bytes(buf)
                if code in (429, 418):
                    retry = response.headers.get("retry-after", "")
                    seconds = int(retry) if retry.isdigit() else 60
                    with _lock:
                        _next = max(_next, time.monotonic() + seconds)
                    if code == 418:
                        raise DataError("rate_limited")
                elif code < 500:
                    raise DataError(f"http_{code}")
        except httpx.HTTPError:
            code = "network"
        if attempt < 3:
            with _lock:
                _next = max(_next, time.monotonic() + 2**attempt)
    raise DataError(f"http_{code}")


def instruments():
    data = json.loads(fetch(INFO))
    for s in data["symbols"]:
        if s.get("isSpotTradingAllowed"):
            filters = {f["filterType"]: f for f in s["filters"]}
            yield (
                s["symbol"],
                s["baseAsset"],
                s["quoteAsset"],
                s["status"],
                filters.get("PRICE_FILTER", {}).get("tickSize"),
                filters.get("LOT_SIZE", {}).get("stepSize"),
            )


def archive(symbol, frame, stamp, period, cancel):
    filename = f"{symbol}-{frame}-{stamp}.zip"
    url = f"{ARCHIVE}/{period}/klines/{symbol}/{frame}/{filename}"
    proof = fetch(url + ".CHECKSUM", cancel).decode("ascii").split()
    blob = fetch(url, cancel)
    if (
        len(proof) != 2
        or proof[1].lstrip("*") != filename
        or proof[0] != hashlib.sha256(blob).hexdigest()
    ):
        raise DataError("checksum")
    return url, blob


def unzip(blob):
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        if len(z.infolist()) != 1 or z.infolist()[0].file_size > 32 * 1024 * 1024:
            raise DataError("archive")
        with z.open(z.infolist()[0]) as stream:
            for row in csv.reader(io.TextIOWrapper(stream, encoding="utf-8-sig")):
                if len(row) != 12:
                    raise DataError("archive_format")
                yield row


class BinanceSpot:
    source = "binance"
    market = "CRYPTO"

    def __init__(self, frame, currency):
        self.frame = frame
        self.currency = currency

    def bundle(self, symbol, d, monthly, cancel):
        return archive(
            symbol,
            self.frame,
            d.strftime("%Y-%m") if monthly else d,
            "monthly" if monthly else "daily",
            cancel,
        )

    def bars(self, instrument, timeframe, start, end):
        if start.tzinfo is None or end.tzinfo is None:
            raise DataError("timezone")
        t = int(start.timestamp()) // 86400 * 86400
        while t < end.timestamp():
            _, blob = archive(
                instrument,
                timeframe,
                datetime.fromtimestamp(t, UTC).date(),
                "daily",
                lambda: None,
            )
            rows, _ = clean(unzip(blob), timeframe, t)
            for ts, o, h, low, c, v in rows:
                if start.timestamp() <= ts < end.timestamp():
                    yield Bar(
                        instrument=instrument,
                        venue="BINANCE",
                        currency=self.currency,
                        timeframe=timeframe,
                        opened_at=datetime.fromtimestamp(ts, UTC),
                        available_at=datetime.fromtimestamp(ts + STEPS[timeframe], UTC),
                        open=o,
                        high=h,
                        low=low,
                        close=c,
                        volume=v,
                    )
            t += 86400
