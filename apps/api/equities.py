import base64
import json
from datetime import UTC, date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

import duckdb
import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, StrictBool

from packages.data.catalog import mapped
from packages.equity.providers import (
    DailyProvider,
    catalog,
    configured,
    history,
    parse_day,
)
from packages.equity.registry import matrix, samples
from packages.equity.rules import CURRENCY, VENUES, ExchangeCalendar, day, session
from packages.equity.store import Action, datasets, latest, save

from .store import connect
from .transfers import writer


class Request(BaseModel, extra="forbid"):
    venue: str
    symbol: str = Field(pattern=r"^[A-Z0-9][A-Z0-9.-]{0,15}$")
    start: date = date(2025, 1, 1)
    end: date = date(2025, 12, 31)
    feed: str = ""
    events: list[Action] | None = Field(None, max_length=800)
    content: str = Field("", max_length=11200000)
    authorized: StrictBool = False
    license: str = Field("", max_length=200)
    fmt: Literal["csv", "parquet"] = "csv"
    name: str = Field("", max_length=120)
    asset: Literal["stock", "ETF"] = "stock"
    listed: date | None = None


def sync(db, m, items):
    if not items:
        raise ValueError("無主檔")
    db.execute("UPDATE securities SET active=0 WHERE market=?", (m,))
    db.executemany(
        """INSERT INTO securities(venue,symbol,name,asset,isin,listed,market) VALUES(?,?,?,?,?,?,?)
 ON CONFLICT(venue,symbol) DO UPDATE SET name=excluded.name,asset=excluded.asset,isin=excluded.isin,listed=excluded.listed,active=1""",
        [(*i, m) for i in items],
    )
    return len(items)


def ingest(root, db, p):
    venue, s = p.venue, p.symbol
    security = db.execute(
        "SELECT * FROM securities WHERE venue=? AND symbol=?", (venue, s)
    ).fetchone()
    if not security:
        raise ValueError("請先建立商品")
    if p.content:
        if not p.authorized or len(p.license.strip()) < 4:
            raise ValueError("須確認未調整行情授權")
        records = mapped(
            root,
            base64.b64decode(p.content, validate=True),
            p.fmt,
            {"timestamp": "date"},
        )
        return save(
            root,
            db,
            security,
            "file",
            ((parse_day(d), r) for d, *r in records),
            license=p.license,
        )
    if p.events is not None:
        if not latest(db, "eq-" + venue + "-" + p.feed, s):
            raise ValueError("查無來源")
        return save(root, db, security, p.feed, [], p.events)
    feed = (
        venue
        if security["market"] == "TW"
        else "AVdemo"
        if s == "IBM" and venue == "NYSE" and not configured()
        else "IEX"
    )
    a, b = p.start, p.end
    if (
        not date(2024, 1, 1)
        <= a
        <= b
        <= min(datetime.now(UTC).date(), date(2026, 12, 31))
    ):
        raise ValueError("日期須在 2024–2026 已收盤期間")
    old = latest(db, "eq-" + venue + "-" + feed, s)
    known = set(int(t) for t in old["days"]) if old else set()
    from packages.equity.rules import stamp

    needed = [
        day(i)
        for i in range(stamp(a), stamp(b) + 86400, 86400)
        if i not in known
        and (
            not old
            or str(day(i))
            not in {r["ex"] for r in old["events"] if r["kind"] == "halt"}
        )
        and session(security["market"], day(i))
    ]
    if not needed:
        return old
    provider = DailyProvider(venue, feed, history)
    start = datetime.fromtimestamp(stamp(min(needed)), UTC)
    end = datetime.fromtimestamp(stamp(max(needed)), UTC) + timedelta(days=1)
    rows = [
        (r.opened_at.date(), [r.open, r.high, r.low, r.close, r.volume])
        for r in provider.bars(s, "1d", start, end)
    ]
    return save(root, db, security, feed, rows, None if old else samples(venue, s))


def equity_router(root):
    router = APIRouter(prefix="/api/equity")

    @router.get("/{m}")
    def overview(m: Literal["TW", "US"], q: str = "", star: bool = False):
        now = datetime.now(UTC)
        d = now.astimezone(
            ZoneInfo("Asia/Taipei" if m == "TW" else "America/New_York")
        ).date()
        hours = session(m, d) if 2024 <= d.year <= 2026 else None
        with connect(root) as db:
            rows = db.execute(
                """SELECT * FROM securities WHERE market=? AND star>=? AND (instr(symbol,upper(?)) OR instr(upper(name),upper(?)) OR EXISTS (SELECT 1 FROM series_eq r WHERE r.symbol=securities.symbol AND instr(r.metadata,?) AND ?!='')) ORDER BY star DESC,symbol=? DESC,active DESC,symbol LIMIT 80""",
                (m, int(star), q, q, '"previous": "' + q + '"', q, q),
            ).fetchall()
            series = [v for v in datasets(db) if v["market"] == m]
            for item in series:
                item.pop("days")
                item["history"] = [
                    dict(r)
                    for r in db.execute(
                        "SELECT id,created,json_extract(metadata,'$.hash') hash FROM series_eq WHERE source=? AND symbol=? ORDER BY id DESC",
                        (item["source"], item["symbol"]),
                    )
                ]
                item.update(matrix(item))
            return dict(
                count=db.execute(
                    "SELECT count(*) FROM securities WHERE market=?", (m,)
                ).fetchone()[0],
                items=list(map(dict, rows)),
                datasets=series,
                iex=configured(),
                currency=CURRENCY[m],
                hours=hours,
                opened=ExchangeCalendar(m).is_open(now) if hours else False,
            )

    @router.post("/{m}/sync")
    def refresh(m: Literal["TW", "US"]):
        try:
            items = list(catalog(m))
            with connect(root) as db, db:
                return sync(db, m, items)
        except (ValueError, OSError, httpx.HTTPError, KeyError):
            raise HTTPException(502, "官方主檔暫時無法同步") from None

    @router.post("/{m}/{operation}")
    def change(
        m: Literal["TW", "US"],
        operation: Literal["save", "watch", "register"],
        p: Request,
    ):
        if VENUES.get(p.venue) != m:
            raise HTTPException(422, "交易所不符")
        try:
            with writer, connect(root) as db, db:
                if operation == "register":
                    if not p.name.strip():
                        raise ValueError("請輸入名稱")
                    db.execute(
                        "INSERT OR IGNORE INTO securities VALUES (?,?,?,?,?,?,?,0,0)",
                        (
                            p.venue,
                            p.symbol,
                            p.name,
                            p.asset,
                            "",
                            str(p.listed or ""),
                            m,
                        ),
                    )
                elif operation == "watch":
                    db.execute(
                        "UPDATE securities SET star=1-star WHERE venue=? AND symbol=?",
                        (p.venue, p.symbol),
                    )
                else:
                    result = ingest(root, db, p)
                    if not result:
                        raise ValueError("區間無行情")
                    return result["hash"]
                return True
        except (
            KeyError,
            TypeError,
            IndexError,
            OSError,
            httpx.HTTPError,
            duckdb.Error,
            json.JSONDecodeError,
        ):
            raise HTTPException(422, "來源失敗或格式不符，未寫入") from None
        except ValueError as e:
            raise HTTPException(
                422,
                str(e)
                if any("\u4e00" <= x <= "\u9fff" for x in str(e))
                else "請檢查授權、欄位及數字",
            ) from None

    return router
