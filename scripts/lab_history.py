"""Build a private hourly research bundle from Binance Vision (never publish it)."""

import argparse
import concurrent.futures
import csv
import datetime as dt
import io
import json
import re
import time
import urllib.request
import zipfile
from pathlib import Path

cache = Path("local/lab")
base = "https://data.binance.vision/data/"


def get(path):
    target = cache / path.replace("/", "_")
    if not target.exists():
        for attempt in range(4):
            try:
                with urllib.request.urlopen(base + path, timeout=35) as response:
                    raw = response.read()
                with zipfile.ZipFile(io.BytesIO(raw)) as z:
                    if z.testzip():
                        raise ValueError("CRC")
                target.write_bytes(raw)
                break
            except (OSError, ValueError, zipfile.BadZipFile) as exc:
                if attempt == 3:
                    print(path, exc, flush=True)
                    return []
                time.sleep(2**attempt)
    with zipfile.ZipFile(target) as z:
        with z.open(z.namelist()[0]) as f:
            return [r for r in csv.reader(io.TextIOWrapper(f)) if r[0].isdigit()]


def month(symbol, date, spot):
    def bars(kind, market="futures/um"):
        return get(f"{market}/monthly/{kind}/{symbol}/1h/{symbol}-1h-{date}.zip")

    rows = bars("klines")
    if not rows:
        return []
    marks = bars("markPriceKlines")
    funding = get(
        f"futures/um/monthly/fundingRate/{symbol}/{symbol}-fundingRate-{date}.zip"
    )
    spots = bars("klines", "spot") if spot else []

    def hour(row):
        t = int(row[0])
        return t // (3600000000 if t > 10**15 else 3600000)

    m = {hour(r): r for r in marks}
    s = {hour(r): float(r[1]) for r in spots}
    f = {hour(r): [float(r[2]), int(r[1])] for r in funding}
    result = []
    for r in rows:
        t = hour(r)
        if t in m:
            result.append(
                [
                    t,
                    float(r[1]),
                    float(r[4]),
                    float(r[7]),
                    *map(float, m[t][1:5]),
                    *f.get(t, [None, None]),
                    s.get(t),
                ]
            )
    return result


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("start", help="YYYY-MM inclusive (include warmup)")
    ap.add_argument("end", help="YYYY-MM inclusive (include last exit)")
    ap.add_argument("symbols", help="comma separated USDT contracts or ARCHIVE")
    ap.add_argument("--spot", action="store_true")
    args = ap.parse_args()
    cache.mkdir(exist_ok=True, parents=True)
    symbols = args.symbols.split(",")
    if args.symbols == "ARCHIVE":
        url = "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?delimiter=/&prefix=data/futures/um/monthly/klines/"
        symbols = []
        while True:
            with urllib.request.urlopen(url, timeout=30) as response:
                xml = response.read().decode()
            symbols.extend(re.findall(r"/([A-Z0-9]+USDT)/</Prefix>", xml))
            if "<IsTruncated>true" not in xml:
                break
            url = (
                url.split("&marker=")[0]
                + "&marker="
                + re.search(r"<NextMarker>([^<]+)", xml)[1]
            )
    if not symbols or not all(re.fullmatch("[A-Z0-9]+USDT", s) for s in symbols):
        ap.error("USDT")
    date = dt.date.fromisoformat(args.start + "-01")
    dates = []
    while str(date)[:7] <= args.end:
        if "2025-10" <= str(date)[:7] <= "2025-12":
            ap.error("M07 locked")
        dates.append(str(date)[:7])
        date = (date.replace(day=28) + dt.timedelta(days=4)).replace(day=1)

    def load(symbol):
        rows = [r for d in dates for r in month(symbol, d, args.spot)]
        print(symbol, len(rows), flush=True)
        return symbol, rows

    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        data = dict(pool.map(load, dict.fromkeys(symbols)))
    out = cache / f"{args.start}_{args.end}.json"
    out.write_text(json.dumps(data, separators=(",", ":")))
    print(out)


if __name__ == "__main__":
    main()
