"""Compare two scanner conditions with native Lab columns on the March 2026 fixture."""

import json

from packages.lab_signals import evaluate
from packages.scanner import scan
from packages.strategy.registry import term


def main():
    data = json.load(open("local/lab/2026-02_2026-04.frames.json"))
    checks = hits = 0
    for s, frames in data["frames"].items():
        for f, sec in [("4h", 14400), ("15m", 900)]:
            rows = [r for r in frames[f] if 1772323200 - 160 * sec <= r[0] < 1775001600]
            if f == "4h":
                raw = dict(
                    left=term("close"),
                    op="down",
                    right=term("TrendLine", "趨勢線", params={"n": 20}),
                )
                r = dict(
                    left=dict(key="Basic", out="close", params={"n": 20}),
                    op="down",
                    right=dict(key="TrendLine", out="趨勢線", params={"n": 20}),
                )
            else:
                raw = dict(left=term("K棒", "看跌吞噬"), op="ge", right=1)
                r = dict(
                    left=dict(key="K棒", out="看跌吞噬", params={}), op="ge", level=1
                )
            timing = dict(
                mode="recent" if f == "15m" else "state", bars=4 if f == "15m" else 1
            )
            a = evaluate(dict(frame=f, rows=rows, rules=[r | timing | dict(id=1)]))
            raw["timing"] = timing
            for i in range(160, len(rows), 86400 // sec):
                p = dict(
                    market="CRYPTO",
                    symbol=s,
                    source="binance",
                    frame=f,
                    rows=[x[:6] for x in rows[:i]],
                    asof=rows[i - 1][0] + sec,
                    program=dict(
                        name="Test",
                        category="Test",
                        entry=raw,
                        exit=dict(op="not", children=[raw]),
                    ),
                )
                m = scan(p)["matched"]
                assert m == (a["1:met"][i - 1] == 1), (s, f, i)
                checks += 1
                hits += m
    print(checks, hits)


if __name__ == "__main__":
    main()
