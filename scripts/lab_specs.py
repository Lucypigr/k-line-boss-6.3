"""Record public USDT perpetual filters from receipt onward. Never backdate them."""

import json
import time
import urllib.request
from pathlib import Path


def main():
    url = "https://fapi.binance.com/fapi/v1/exchangeInfo"
    with urllib.request.urlopen(url, timeout=30) as r:
        data = json.load(r)
    now = int(time.time() // 3600) + 1
    rules = {}
    for row in data["symbols"]:
        if row["quoteAsset"] != "USDT" or row["contractType"] != "PERPETUAL":
            continue
        if row["status"] != "TRADING":
            continue
        f = {x["filterType"]: x for x in row["filters"]}
        lot = f["MARKET_LOT_SIZE"]
        rules[row["symbol"]] = [
            dict(
                tick=float(f["PRICE_FILTER"]["tickSize"]),
                lot=float(lot["stepSize"] or f["LOT_SIZE"]["stepSize"]),
                minQty=float(lot["minQty"]),
                min=float(f["MIN_NOTIONAL"]["notional"]),
                **{"from": now},
            )
        ]
    path = Path(f"local/lab/filters-{now}.json")
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text(json.dumps(dict(rules=rules, source=url, strict=True)))
    print(path, len(rules))


if __name__ == "__main__":
    main()
