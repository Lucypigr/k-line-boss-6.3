import base64
import csv
import io
import itertools
import json
import threading
import time
from datetime import date
from typing import Literal

import duckdb
from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Response
from pydantic import BaseModel, Field, field_validator

from packages.data import binance
from packages.data.catalog import catalog, current, mapped, raw_file, read_rows, save
from packages.data.quality import FIELDS, STEPS, DataError, aggregate, clean, iso

from .exposure import record
from .store import connect
from .transfers import (
    RIGHTS,
    Download,
    Series,
    download,
    midnight,
    submit,
    transfers,
    writer,
)

refresh_lock = threading.Lock()


class Upload(Series):
    source: str = Field(pattern=r"^[a-zA-Z0-9_-]{2,48}$")
    license_note: str = Field(min_length=4, max_length=200)
    authorized: Literal[True]

    @field_validator("authorized", mode="before")
    @classmethod
    def check_rights(cls, value):
        if value is not True:
            raise ValueError("Explicit authorization required")
        return value

    fmt: Literal["csv", "parquet"]
    mapping: dict[str, str] = {}
    content: str = Field(max_length=11200000)

    @field_validator("license_note")
    @classmethod
    def note(cls, v):
        if len(v.strip()) < 4 or "?" in v or "@" in v:
            raise ValueError("Specify the permission basis without credentials")
        return v.strip()


class Watch(BaseModel):
    symbol: str = Field(pattern=r"^[\p{L}0-9]{2,40}$")
    enabled: bool


def import_file(root, spec):
    blob = base64.b64decode(spec.content, validate=True)
    if len(blob) > 8388608:
        raise DataError("oversized")
    records = mapped(root, blob, spec.fmt, spec.mapping)
    rows, qa = clean(itertools.islice(records, 100001), spec.frame)
    if qa["input"] > 100000:
        raise DataError("too_many_rows")
    if not rows:
        raise HTTPException(422, {"reason": "no_valid_rows", "qa": qa})
    raw = raw_file(root, blob)
    versions = []
    with writer, connect(root) as db, duckdb.connect() as batch:
        register(db, spec.symbol)
        for day, part in itertools.groupby(rows, lambda r: r[0] // 86400 * 86400):
            versions.append(
                save(
                    root,
                    db,
                    spec.symbol,
                    spec.frame,
                    "local-" + spec.source,
                    day,
                    list(part),
                    raw,
                    json.dumps({"format": spec.fmt, "mapping": spec.mapping}),
                    spec.license_note,
                    {"file": qa},
                    connection=batch,
                )
            )
    return {"qa": qa, "versions": versions, "raw": raw}


def register(db, symbol):
    with db:
        db.execute(
            "INSERT OR IGNORE INTO instrument(symbol,status) VALUES(?,'UNVERIFIED')",
            (symbol,),
        )


def market_router(root):
    router = APIRouter(prefix="/api/market")

    @router.get("/sources")
    def sources():
        with connect(root) as db:
            local = [
                dict(row)
                for row in db.execute(
                    "SELECT source,rights,max(created) AS last_used FROM manifest WHERE source!='binance' GROUP BY source,rights"
                )
            ]
        return {
            "binance": {
                "rights": RIGHTS,
                "archive": binance.ARCHIVE,
                "instruments": binance.INFO,
                "authentication": "none",
            },
            "user_attested": local,
            "equities": {
                "TW": ["TWSE", "TPEX", "file"],
                "US": ["IEX", "AVdemo", "file"],
            },
            "inactive": [],
        }

    @router.get("/overview")
    def overview(equities: bool = False):
        from packages.equity.store import datasets

        with connect(root) as db:
            return {
                "watch": [
                    r[0] for r in db.execute("SELECT symbol FROM watch ORDER BY symbol")
                ],
                "datasets": catalog(db)
                + (
                    [
                        {
                            k: v
                            for k, v in row.items()
                            if k not in ("days", "events", "license")
                        }
                        for row in datasets(db)
                    ]
                    if equities
                    else []
                ),
                "jobs": transfers(db),
                "frames": list(STEPS),
            }

    @router.post("/sync")
    def sync():
        with refresh_lock, connect(root) as db:
            last = db.execute(
                "SELECT max(unixepoch(updated)) FROM instrument WHERE status!='UNVERIFIED'"
            ).fetchone()[0]
            if last and time.time() - last < 300:
                return {"cached": True}
            try:
                rows = list(binance.instruments())
            except (ValueError, KeyError, TypeError) as e:
                raise HTTPException(502, "exchange_info") from e
            if not rows:
                raise HTTPException(502, "empty_exchange")
            with db:
                db.execute(
                    "UPDATE instrument SET status='NOT_LISTED' WHERE status!='UNVERIFIED'"
                )
                db.executemany(
                    """INSERT INTO instrument(symbol,base,currency,status,tick,lot) VALUES (?,?,?,?,?,?)
                    ON CONFLICT(symbol) DO UPDATE SET base=excluded.base,currency=excluded.currency,
                    status=excluded.status,tick=excluded.tick,lot=excluded.lot,updated=CURRENT_TIMESTAMP""",
                    rows,
                )
            return {"count": len(rows)}

    @router.get("/symbols")
    def symbols(q: str = Query("", max_length=40), offset: int = Query(0, ge=0)):
        with connect(root) as db:
            sql = " FROM instrument WHERE instr(symbol,upper(?))>0 OR instr(base,upper(?))>0"
            return {
                "total": db.execute("SELECT count(*)" + sql, (q, q)).fetchone()[0],
                "items": [
                    dict(r)
                    for r in db.execute(
                        "SELECT *"
                        + sql
                        + " ORDER BY symbol=upper(?) DESC,status='TRADING' DESC,symbol LIMIT 24 OFFSET ?",
                        (q, q, q, offset),
                    )
                ],
            }

    @router.post("/watch")
    def watch(item: Watch):
        with connect(root) as db, db:
            register(db, item.symbol)
            db.execute(
                "INSERT OR IGNORE INTO watch VALUES(?)"
                if item.enabled
                else "DELETE FROM watch WHERE symbol=?",
                (item.symbol,),
            )
        return {"enabled": item.enabled}

    @router.post("/download", status_code=202)
    def start(spec: Download, tasks: BackgroundTasks):
        with connect(root) as db:
            register(db, spec.symbol)
        try:
            job = submit(root, spec)
        except DataError as e:
            raise HTTPException(409, "busy") from e
        tasks.add_task(download, root, job, spec)
        return {"id": job}

    @router.post("/cancel/{job}")
    def cancel(job: int):
        with connect(root) as db, db:
            if not db.execute(
                "UPDATE transfers SET status='cancelling' WHERE id=? AND status='running'",
                (job,),
            ).rowcount:
                raise HTTPException(409, "not_running")
        return {"status": "cancelling"}

    @router.post("/import")
    def upload(spec: Upload):
        try:
            return import_file(root, spec)
        except DataError as e:
            raise HTTPException(422, str(e)) from e
        except (ValueError, duckdb.Error, csv.Error, OverflowError) as e:
            raise HTTPException(422, "invalid_file") from e

    @router.get("/manifest")
    def history(symbol: str, frame: str, source: str, offset: int = Query(0, ge=0)):
        with connect(root) as db:
            return [
                {
                    **dict(m),
                    "qa": json.loads(m["qa"]),
                    "start": iso(m["first"]),
                    "end": iso(m["last"] + STEPS[frame]),
                }
                for m in db.execute(
                    "SELECT * FROM manifest WHERE symbol=? AND frame=? AND source=? ORDER BY id DESC LIMIT 50 OFFSET ?",
                    (symbol, frame, source, offset),
                )
            ]

    @router.get("/bars")
    def bars(
        symbol: str,
        frame: str,
        source: str,
        start: date | None = None,
        end: date | None = None,
        target: str | None = None,
        limit: int = Query(100, ge=1, le=100000),
        export: bool = False,
        version: int | None = None,
    ):
        a = midnight(start) if start else 0
        b = midnight(end) + 86400 if end else 2**40
        if (
            a >= b
            or frame not in STEPS
            or target
            and (target not in STEPS or STEPS[target] <= STEPS[frame])
        ):
            raise HTTPException(422, "range")
        with connect(root) as db:
            items = (
                current(db, symbol, frame, source, a, b)
                if version is None
                else db.execute(
                    "SELECT * FROM manifest WHERE id=? AND symbol=? AND frame=? AND source=?",
                    (version, symbol, frame, source),
                ).fetchall()
            )
        if items:
            with connect(root) as db, db:
                record(
                    db,
                    symbol,
                    max(a, items[0]["first"]),
                    min(b, items[-1]["last"] + STEPS[frame]),
                    "行情閱覽",
                )
        factor = STEPS[target] // STEPS[frame] if target else 1
        if target and sum(x["rows"] for x in items) > 200000:
            raise HTTPException(422, "narrow_range")
        try:
            rows = read_rows(root, items, None if target else limit + 1, a, b)
        except (duckdb.Error, OSError) as e:
            raise HTTPException(503, "storage_unavailable") from e
        if target:
            rows = list(aggregate(rows, frame, target))
        if export and len(rows) > limit:
            raise HTTPException(422, "narrow_range")
        fields = [*FIELDS, "available_at"]
        output = [
            [iso(r[0]), *(str(n) for n in r[1:]), iso(r[0] + STEPS[frame] * factor)]
            for r in rows[:limit]
        ]
        if export:
            buf = io.StringIO()
            out = csv.writer(buf)
            out.writerow(fields)
            out.writerows(output)
            return Response(
                buf.getvalue(),
                media_type="text/csv",
                headers={"Content-Disposition": "attachment; filename=bars.csv"},
            )
        return {"fields": fields, "rows": output, "truncated": len(rows) > limit}

    return router
