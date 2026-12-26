"""Add genuine trade candles to a private Lab 1 hourly bundle."""

import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from scripts.lab_history import get


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tape")
    parser.add_argument("months", help="comma separated YYYY-MM")
    parser.add_argument("frames", help="comma separated intervals")
    parser.add_argument("--symbols", default="")
    args = parser.parse_args()
    tape = json.loads(Path(args.tape).read_text())
    symbols = args.symbols.split(",") if args.symbols else list(tape)
    frames = args.frames.split(",")
    months = args.months.split(",")
    import re

    if (
        not all(re.fullmatch("[A-Z0-9]+USDT", s) and s in tape for s in symbols)
        or not set(frames) <= set("1m 5m 15m 30m 1h 4h 1d".split())
        or not all(
            re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", m)
            and not "2025-10" <= m <= "2025-12"
            for m in months
        )
    ):
        parser.error("Invalid selection or frozen M07 window")

    def collect(symbol):
        data = {}
        for f in frames:
            rows = []
            for m in months:
                raw = get(
                    f"futures/um/monthly/klines/{symbol}/{f}/{symbol}-{f}-{m}.zip"
                )
                rows.extend(
                    [[int(r[0]) // 1000, *map(float, r[1:6]), float(r[7])] for r in raw]
                )
            data[f] = rows
        print(symbol, {k: len(v) for k, v in data.items()}, flush=True)
        return symbol, data

    with ThreadPoolExecutor(4) as pool:
        result = dict(pool.map(collect, symbols))
    target = Path(args.tape).with_suffix(".frames.json")
    target.write_text(
        json.dumps(
            dict(tape={s: tape[s] for s in symbols}, frames=result),
            separators=(",", ":"),
        )
    )


if __name__ == "__main__":
    main()
