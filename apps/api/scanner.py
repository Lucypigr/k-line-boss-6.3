"""Screening has no reference to, or access to, the trading desk."""

import json
import time

from fastapi import APIRouter, HTTPException, Query, Response

from packages.data.binance import fetch
from packages.data.quality import STEPS, DataError
from packages.equity.store import datasets, read
from packages.scanner import metadata, respond
from packages.strategy.registry import REGISTRY

from .exposure import record
from .store import connect


def scanner_router(root):
    router = APIRouter(prefix="/api/scanner")

    @router.post("/lab")
    def lab(payload: dict):
        from packages.lab_signals import evaluate

        try:
            return evaluate(payload)
        except (KeyError, IndexError, TypeError, ValueError, ArithmeticError) as e:
            raise HTTPException(422, str(e)[:240]) from e

    @router.get("/quotes/{kind:path}")
    def quotes(
        kind: str,
        symbol: str | None = Query(None, pattern=r"^[A-Z0-9]{3,40}$"),
        interval: str = "",
        startTime: int = 0,
        endTime: int = 0,
    ):
        if kind == "ticker/24hr":
            part = "ticker/24hr?type=MINI"
        elif kind == "time":
            part = "time"
        elif (
            kind == "klines"
            and symbol
            and interval in STEPS
            and 0 < startTime < endTime <= int(time.time() * 1000) + 30000
            and endTime - startTime < 1000000 * STEPS[interval]
        ):
            part = f"klines?symbol={symbol}&interval={interval}&startTime={startTime}&endTime={endTime}&limit=1000"
        else:
            raise HTTPException(422, "只允許公開行情及合法時間範圍")
        try:
            return Response(
                fetch("https://data-api.binance.vision/api/v3/" + part),
                media_type="application/json",
            )
        except DataError as e:
            raise HTTPException(
                429 if str(e) == "rate_limited" else 502, "公開行情暫時無法取得"
            ) from None

    @router.get("")
    def options():
        with connect(root) as db:
            watch = [x[0] for x in db.execute("SELECT symbol FROM watch")]
            stars = {
                (r[0], r[1])
                for r in db.execute("SELECT venue,symbol FROM securities WHERE star=1")
            }
            stocks = [
                dict(
                    symbol=m["symbol"],
                    asset=m.get("asset"),
                    market=m["market"],
                    source=m["source"],
                    name=m["name"],
                    version=m["version"],
                    star=(m["venue"], m["symbol"]) in stars,
                )
                for m in datasets(db)
            ]
            versions = [
                dict(id=r[0], spec=json.loads(r[1]))
                for r in db.execute(
                    "SELECT r.id,r.spec FROM revisions r JOIN library l ON l.id=r.book WHERE l.archived=0 ORDER BY r.id DESC"
                )
            ]
        return dict(
            strategies=list(REGISTRY.values()),
            meta=metadata(),
            stocks=stocks,
            versions=versions,
            watch=watch,
        )

    @router.post("")
    def inspect(p: dict):
        try:
            p.pop("eq", None)
            if not isinstance(p.get("settings", {}), dict):
                raise ValueError
            p["asof"] = min(int(time.time()), int(p["asof"]))
            if p.get("version"):
                with connect(root) as db:
                    row = db.execute(
                        "SELECT metadata FROM series_eq WHERE id=? AND symbol=? AND source=?",
                        (int(p["version"]), p["symbol"], p["source"]),
                    ).fetchone()
                if not row:
                    raise ValueError
                p["eq"] = json.loads(row[0])
                p["rows"] = [list(x) for x in read(root, p["eq"]).itertuples(name=None)]
            result = respond(p)
            if "start" in result:
                with connect(root) as db, db:
                    if p.get("referenceRows") and p.get("settings", {}).get(
                        "reference"
                    ):
                        record(
                            db,
                            p["settings"]["reference"],
                            result["start"],
                            result["end"] + STEPS[p["frame"]],
                            "scan",
                        )
                    record(
                        db,
                        p["symbol"],
                        result["start"],
                        result["end"] + STEPS[p["frame"]],
                        "scan",
                    )
                if p.get("version"):
                    result["bars"] = p["rows"]
            return result
        except (ValueError, KeyError, TypeError, OverflowError):
            raise HTTPException(422, "掃描版本或資料異常") from None

    return router
