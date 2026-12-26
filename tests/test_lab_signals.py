"""Offline native candle alignment, catalog and parity with the scanner."""

import json
import math
from pathlib import Path

import pytest

from packages.lab_signals import catalog, evaluate
from packages.scanner import scan
from packages.strategy.registry import term


def bars(n=260):
    out = []
    for i in range(n):
        v = 100 + 8 * math.sin(i * 0.24) + 0.03 * i
        out.append(
            [1704067200 + 3600 * i, v - 0.3, v + 1, v - 1, v, 100 + i, (100 + i) * v]
        )
    return out


def rule(key, out, params=None):
    return dict(
        id=1,
        left=dict(key=key, out=out, params=params or {}),
        mode="state",
        bars=1,
        level=0,
        op="gt",
    )


def calc(x, rows):
    return evaluate(dict(frame="1h", rules=[x], rows=rows))


def test_full_catalog_and_truncation():
    c = catalog()
    assert c == json.loads(
        Path("apps/web/src/labCatalog.json").read_text(encoding="utf8")
    )
    assert len(c["shapes"]) == 23 and len(c["groups"]) == 53
    for item in c["items"]:
        for start in range(0, len(item["outputs"]), 16):
            rules = [
                rule(item["key"], k, item["params"]) | dict(id=i + 1)
                for i, k in enumerate(item["outputs"][start : start + 16])
            ]

            def run(n, rules=rules):
                return evaluate(dict(frame="1h", rules=rules, rows=bars(n)))

            full = run(260)
            for k, v in run(230).items():
                assert v == full[k][:230], (item["key"], k)


def test_scanner_and_lab_agree():
    rows = bars()
    for key, out, params in [
        ("SMA", "value", {"n": 20}),
        ("TrendLine", "趨勢線", {"n": 20}),
        ("RSI", "value", {"n": 14}),
        ("K棒", "看跌吞噬", {}),
        ("PA", "BreakUp", {}),
    ]:
        value = 50 if key == "RSI" else 0 if key in ("K棒", "PA") else 100
        r = rule(key, out, params) | dict(level=value, mode="recent", bars=3)
        a = calc(r, rows)
        cond = dict(
            left=term(key, out, params=params),
            op="gt",
            right=value,
            timing=dict(mode="recent", bars=3),
        )
        for n in (157, 175, 221, 260):
            p = dict(
                market="CRYPTO",
                symbol="TESTUSDT",
                source="binance",
                frame="1h",
                rows=[x[:6] for x in rows[:n]],
                asof=rows[n - 1][0] + 3600,
                program=dict(
                    name="Test",
                    category="Test",
                    entry=cond,
                    exit=dict(op="not", children=[cond]),
                ),
            )
            assert scan(p)["matched"] == (a["1:met"][n - 1] == 1)


def test_gap_unknown_and_invalid():
    rows = bars()
    r = rule("SMA", "value", {"n": 20})
    assert calc(r, rows[:80] + rows[81:])["1:met"][80] is None
    rows[-1][2] = 0
    with pytest.raises(ValueError):
        calc(r, rows)
