"""Read-only analyses with durable exposure records and versioned public inputs."""

import json
import time
from datetime import date
from typing import Literal
from zipfile import BadZipFile

import httpx
import numpy as np
import pandas as pd
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from packages.advanced.feeds import PATHS, archive, micro, sec_events
from packages.advanced.regime import LABELS, Config, classify
from packages.advanced.research import DEFINITIONS, factors, matrix, pair, records
from packages.backtest.engine import simulate
from packages.backtest.model import Spec
from packages.data.catalog import current
from packages.data.quality import STEPS
from packages.equity.rules import DAY, day, session, stamp
from packages.equity.store import adjusted, contiguous, freeze, read
from packages.indicators.pipeline import load
from packages.research.space import Market
from packages.strategy.evaluate import evaluate
from packages.strategy.registry import REGISTRY
from packages.strategy.schema import digest

from .exposure import record
from .store import connect

DDL = """CREATE TABLE IF NOT EXISTS advanced_feeds(id INTEGER PRIMARY KEY,kind TEXT,hash TEXT,body TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(kind,hash))"""


class Study(BaseModel, extra="forbid"):
    assets: list[Market] = Field(min_length=1, max_length=8)
    start: date
    end: date
    window: int = Field(20, ge=5, le=120)
    settings: Config = Field(default_factory=Config)
    strategies: list[str] = Field(
        default=["StateTrend", "StateRange", "StateBreak"], min_length=1, max_length=6
    )
    cash: float = Field(100000, gt=0, le=1e12)


def store_feed(db, key, obj):
    db.execute(
        "INSERT OR IGNORE INTO advanced_feeds(kind,hash,body) VALUES(?,?,?)",
        (key, digest(obj), json.dumps(obj, allow_nan=False)),
    )


def read_feeds(db):
    out = {}
    for row in db.execute(
        "SELECT * FROM advanced_feeds WHERE id IN (SELECT max(id) FROM advanced_feeds GROUP BY kind)"
    ):
        value = json.loads(row["body"])
        if digest(value) != row["hash"]:
            raise ValueError("進階資料版本不符")
        out[row["kind"]] = value
    return out


def series(root, db, m, a, b):
    step = STEPS[m.frame]
    if m.source.startswith("eq-"):
        meta = freeze(db, m, a, b)["equity"]
        data = read(root, meta, a, b)
        view = adjusted(data)
        at = [session(meta["market"], day(t))[1] + 1800 for t in data.index]
        version = meta["hash"]
    else:
        parts = current(db, m.symbol, m.frame, m.source, a, b)
        if not parts:
            raise ValueError("缺少指定行情")
        data = load(root, parts, step)
        data = data.loc[(data.index >= a) & (data.index < b)]
        if len(data) != (b - a) // step or not np.array_equal(
            data.index, np.arange(a, b, step)
        ):
            raise ValueError("期間不完整，請先補齊行情")
        view = data.copy()
        at = data.index + step
        version = digest([r["digest"] for r in parts])
    view["raw"] = data.close
    view["shares"] = data.volume
    view.index = pd.Index(at)
    return data, view, version


def performance(data, m, states, req):
    out = []
    for key in dict.fromkeys(req.strategies):
        if key not in REGISTRY:
            raise ValueError("訊號研究不可轉為單邊回測")
        spec = Spec(
            **m.model_dump(),
            strategy="Rules",
            program=REGISTRY[key]["program"],
            cash=req.cash,
            start=req.start,
            end=req.end,
            stop=5,
            take=12,
            maker=0 if "eq" in data.attrs else 5,
            taker=0 if "eq" in data.attrs else 10,
        )
        for term in spec.program.terms():
            if term.key == "Regime":
                term.params = req.settings.model_dump()
        signals = evaluate(data, spec)[0]
        result = simulate(data, signals, spec)
        ledger = result["ledger"]
        returns = ledger.equity.pct_change(fill_method=None).fillna(0).to_numpy()
        breakdown = []
        for code in range(-2, 3):
            mask = states.direction.shift().eq(code).to_numpy()
            breakdown.append(
                dict(
                    code=code,
                    bars=int(mask.sum()),
                    total=float(np.prod(1 + returns[mask]) - 1) if mask.any() else None,
                )
            )
        out.append(
            dict(
                key=key,
                total=result["stats"]["total"],
                trades=result["stats"]["trades"],
                fees=result["stats"]["fees"],
                breakdown=breakdown,
            )
        )
    return out


def analyze(root, req):
    a, b = stamp(req.start), stamp(req.end) + DAY
    first = req.assets[0]
    step = STEPS[first.frame]
    if a < 0 or not a < b <= time.time() or (b - a) // step > 5000:
        raise ValueError("請選已結束的區間，每個商品最多 5000 根")
    if len({m.symbol for m in req.assets}) != len(req.assets) or any(
        m.frame != first.frame or m.reference for m in req.assets
    ):
        raise ValueError("商品須相異且同週期")
    if (
        len(
            {
                (
                    "TW"
                    if m.source.startswith(("eq-TWSE-", "eq-TPEX-"))
                    else "US"
                    if m.source.startswith("eq-")
                    else "crypto"
                )
                for m in req.assets
            }
        )
        != 1
    ):
        raise ValueError("各市場須分開研究")
    frames = {}
    versions = {}
    with connect(root) as db, db:
        feeds = read_feeds(db)
        for m in req.assets:
            raw, view, version = series(root, db, m, a, b)
            frames[m.symbol] = view
            versions[m.symbol] = version
            if m == first:
                data = raw
            record(db, m.symbol, a, b, "M09 狀態與因子")
    events = {}
    for m in req.assets:
        if m.symbol == "IBM" and m.source.startswith("eq-NYSE-") and "filings" in feeds:
            events[m.symbol] = [e for e in feeds["filings"]["rows"] if e["at"] < b]
    base = contiguous(data) if "eq" in data.attrs else data
    state = classify(base, step, req.settings.model_dump())
    focus = frames[first.symbol]
    state.index = focus.index
    state["time"] = focus.index
    for k in ["open", "high", "low", "close", "raw"]:
        state["bar_" + k] = focus[k]
    price = pd.DataFrame({k: v.close for k, v in frames.items()}).sort_index()
    relative = factors(frames, events, req.window)
    return dict(
        versions=versions,
        feed_versions={k: v["version"] for k, v in feeds.items()},
        labels=LABELS,
        states=records(state),
        switches=int(state.transition.sum()),
        counts={k: int(state[k].sum()) for k in LABELS},
        performance=performance(data, first, state, req),
        pair=pair(price, req.window) if len(frames) > 1 else None,
        correlation=matrix(price.pct_change(fill_method=None)),
        factors=relative,
        events=[e for el in events.values() for e in el if e["at"] >= a],
        definitions=DEFINITIONS,
    )


def advanced_router(root):
    router = APIRouter(prefix="/api/advanced")

    @router.post("/study")
    def study(req: Study):
        try:
            return analyze(root, req)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e

    @router.post("/sync/{group}")
    def sync(group: Literal["binance", "sec"]):
        failed = []
        for key in PATHS if group == "binance" else ["filings"]:
            try:
                obj = archive(key) if key in PATHS else sec_events()
                with connect(root) as db, db:
                    store_feed(db, key, obj)
                    symbol = {
                        "flow": "ETHUSDT",
                        "spread": "LTCUSDT",
                        "filings": "IBM",
                    }.get(key, "BTCUSDT")
                    if key == "filings":
                        for item in obj["rows"]:
                            record(db, symbol, item["at"], item["at"] + 1, "M09 SEC")
                    else:
                        record(
                            db,
                            symbol,
                            1704067200,
                            1704067200 + DAY * (31 if key == "funding" else 1),
                            "M09 " + key,
                        )
            except (
                BadZipFile,
                AttributeError,
                httpx.HTTPError,
                ValueError,
                KeyError,
                OSError,
                IndexError,
                TypeError,
            ):
                failed.append(key)
        return dict(failed=failed)

    @router.get("/feeds")
    def feeds():
        with connect(root) as db, db:
            feeds = read_feeds(db)
            spot = None
            if "perpetual" in feeds:
                a = 1704067200
                parts = current(db, "BTCUSDT", "1m", "binance", a, a + DAY)
                if parts:
                    spot = load(root, parts, 60).close
                    spot.index += 60
                    record(db, "BTCUSDT", a, a + DAY, "M09 期現價差")
            return dict(
                sources={
                    k: {name: v[name] for name in ["version", "count", "source"]}
                    for k, v in feeds.items()
                },
                micro=micro(feeds, spot),
                definitions=DEFINITIONS,
                events=feeds.get("filings", {}).get("rows", []),
            )

    return router
