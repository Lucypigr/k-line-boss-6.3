"""Recheck exposed datasets in a disposable copy, never a fresh holdout."""

import csv
import sys
from pathlib import Path

from apps.api.backtest import compute, snapshot
from apps.api.store import connect
from packages.backtest.model import Spec
from packages.strategy.registry import REGISTRY


def verify(root, output):
    with connect(root) as db:
        w = csv.writer(output)
        w.writerow(
            [
                "商品",
                "來源",
                "年度",
                "策略",
                "成交",
                "完整交易",
                "成本含稅費",
                "淨利",
                "期間報酬",
                "最大回撤",
                "雙引擎",
            ]
        )
        for symbol, src in [
            ("BTCUSDT", "binance"),
            ("ETHUSDT", "binance"),
            ("2330", "eq-TWSE-TWSE"),
            ("0050", "eq-TWSE-TWSE"),
            ("6488", "eq-TPEX-TPEX"),
            ("IBM", "eq-NYSE-AVdemo"),
        ]:
            eq = src.startswith("eq-")
            year = 2025 if eq else 2024
            for k, item in REGISTRY.items():
                opts = dict(stop=5, take=12) if k.startswith("State") else {}
                s = Spec(
                    symbol=symbol,
                    source=src,
                    frame="1d",
                    start=f"{year}-01-01",
                    end=f"{year}-12-31",
                    strategy="Rules",
                    program=item["program"],
                    cash=5000000 if symbol.isdigit() else 100000,
                    maker=0 if eq else 5,
                    taker=0 if eq else 10,
                    **opts,
                )
                sn = snapshot(db, s)
                a, x = compute(root, s, sn, lambda p: None)
                b, y = compute(
                    root, s.model_copy(update=dict(engine="vector")), sn, lambda p: None
                )
                assert (
                    a["fills"] == b["fills"]
                    and x.equals(y)
                    and a["stats"] == b["stats"]
                )
                assert (x.cash >= 0).all() and (x.position >= 0).all()
                q = a["stats"]
                w.writerow(
                    [
                        symbol,
                        src,
                        year,
                        k,
                        len(a["fills"]),
                        q["trades"],
                        q["fees"],
                        q["net"],
                        q["total"],
                        q["drawdown"],
                        "一致",
                    ]
                )


if __name__ == "__main__":
    verify(Path(sys.argv[1]), sys.stdout)
