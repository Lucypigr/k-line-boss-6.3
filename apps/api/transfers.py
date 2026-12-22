import calendar
import json
import sqlite3
from datetime import UTC, date, datetime, timedelta
from itertools import groupby
from threading import Lock
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from packages.data import binance
from packages.data.catalog import current, path_for, raw_file, save
from packages.data.quality import STEPS, DataError, clean, epoch

from .store import connect

PROVIDERS = {"binance": binance.BinanceSpot}
RIGHTS = "Binance Public Data · personal research · https://www.binance.com/en/terms"
writer = Lock()


class Series(BaseModel):
    symbol: str = Field(pattern=r"^[\p{L}0-9][\p{L}0-9.-]{0,39}$")
    frame: Literal["1m", "5m", "15m", "1h", "4h", "1d"]


class Download(Series):
    start: date
    end: date
    refresh: bool = False

    @model_validator(mode="after")
    def validate_range(self):
        if not date(2017, 1, 1) <= self.start <= self.end < datetime.now(UTC).date():
            raise ValueError("Only complete UTC days")
        return self


def midnight(d):
    return (d - date(1970, 1, 1)).days * 86400


def submit(root, spec):
    with connect(root) as db, db:
        if db.execute(
            "SELECT 1 FROM transfers WHERE status IN ('running','cancelling')"
        ).fetchone():
            raise DataError("busy")
        try:
            return db.execute(
                "INSERT INTO transfers(spec,status,total) VALUES(?,'running',?)",
                (spec.model_dump_json(), (spec.end - spec.start).days + 1),
            ).lastrowid
        except sqlite3.IntegrityError:
            raise DataError("busy") from None


def download(root, job, spec):
    with connect(root) as db:

        def cancel():
            if (
                db.execute(
                    "SELECT status FROM transfers WHERE id=?", (job,)
                ).fetchone()[0]
                == "cancelling"
            ):
                raise DataError("cancelled")

        def advance(skipped=0):
            with db:
                db.execute(
                    "UPDATE transfers SET progress=progress+1,skipped=skipped+? WHERE id=?",
                    (skipped, job),
                )

        def run():
            symbol, frame = spec.symbol, spec.frame
            d = spec.start
            known = {
                m["day"]
                for m in current(db, symbol, frame, "binance")
                if m["rows"] == 86400 // STEPS[frame]
                and path_for(root, m["digest"]).exists()
                and (root / "raw" / m["raw"]).exists()
            }
            provider = PROVIDERS["binance"](frame, "")
            while d <= spec.end:
                cancel()
                t = midnight(d)
                if t in known and not spec.refresh:
                    advance(1)
                    d += timedelta(days=1)
                    continue
                days = calendar.monthrange(d.year, d.month)[1]
                monthly = (
                    d.day == 1
                    and (spec.end - d).days >= days - 1
                    and (
                        spec.refresh
                        or all(t + 86400 * i not in known for i in range(days))
                    )
                )
                try:
                    url, blob = provider.bundle(symbol, d, monthly, cancel)
                except DataError as e:
                    if not monthly or str(e) != "http_404":
                        raise
                    monthly = False
                    url, blob = provider.bundle(symbol, d, False, cancel)
                raw = raw_file(root, blob)
                chunks = groupby(
                    binance.unzip(blob), lambda row: epoch(row[0]) // 86400 * 86400
                )
                for _ in range(days if monthly else 1):
                    cancel()
                    day, lines = next(chunks, (None, ()))
                    if day != midnight(d):
                        raise DataError("missing_day")
                    rows, qa = clean(lines, frame, day)
                    if not rows:
                        raise DataError("no_valid_rows")
                    cancel()
                    with writer:
                        save(
                            root,
                            db,
                            symbol,
                            frame,
                            "binance",
                            day,
                            rows,
                            raw,
                            url,
                            RIGHTS,
                            qa,
                        )
                    advance()
                    d += timedelta(days=1)
                if next(chunks, None) is not None:
                    raise DataError("archive_range")

        try:
            run()
            status, error = "done", None
        except DataError as e:
            status, error = (
                ("cancelled", None) if str(e) == "cancelled" else ("failed", str(e))
            )
        except Exception as e:  # noqa: BLE001 - persist unexpected worker failures without local details
            status, error = "failed", type(e).__name__
        with db:
            db.execute(
                "UPDATE transfers SET status=?,error=? WHERE id=?", (status, error, job)
            )


def transfers(db):
    return [
        {**dict(r), "spec": json.loads(r["spec"])}
        for r in db.execute("SELECT * FROM transfers ORDER BY id DESC LIMIT 20")
    ]
