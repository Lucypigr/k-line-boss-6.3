"""Append-only market snapshots. A day key is a label, never the execution time."""

import hashlib
import json
import time
from datetime import date
from typing import Literal

import duckdb
import numpy as np
import pandas as pd
from pydantic import BaseModel, Field, model_validator

from .rules import DAY, RULES, day, session, stamp

DDL = """
CREATE TABLE IF NOT EXISTS securities(venue TEXT,symbol TEXT,name TEXT,asset TEXT,isin TEXT,listed TEXT,market TEXT,star INTEGER DEFAULT 0,active INTEGER DEFAULT 1,PRIMARY KEY(venue,symbol));
CREATE TABLE IF NOT EXISTS series_eq(id INTEGER PRIMARY KEY,source TEXT,symbol TEXT,metadata TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS eq_idx ON series_eq(source,symbol,id);
"""
COLS = ["open", "high", "low", "close", "volume"]


class Action(BaseModel, extra="forbid", allow_inf_nan=False):
    kind: Literal[
        "cash", "split", "stock", "reverse", "halt", "rename", "delist", "exception"
    ]
    ex: date
    source: str = Field(min_length=3, max_length=240)
    pay: date | None = None
    amount: float = Field(0, ge=0, le=1e7)
    ratio: float = Field(1, gt=0, le=1000)
    reference: float | None = Field(None, gt=0)
    previous: str = Field("", pattern=r"^[A-Z0-9.-]{0,16}$")

    @model_validator(mode="after")
    def correct(self):
        if self.kind == "cash" and (
            not self.pay or self.pay < self.ex or self.amount <= 0
        ):
            raise ValueError("缺少發放日或股息")
        if self.kind == "rename" and not self.previous:
            raise ValueError("缺少舊代號")
        if (
            self.kind in ["stock", "split"]
            and self.ratio <= 1
            or self.kind == "reverse"
            and self.ratio >= 1
        ):
            raise ValueError("股數比例有誤")
        if (
            self.kind not in ["stock", "split", "reverse"]
            and self.ratio != 1
            or self.kind != "cash"
            and self.amount
        ):
            raise ValueError("事件欄位衝突")
        return self


def digest(v):
    return hashlib.sha256(
        json.dumps(v, sort_keys=True, allow_nan=False).encode()
    ).hexdigest()


def latest(db, source, symbol):
    row = db.execute(
        "SELECT metadata FROM series_eq WHERE source=? AND symbol=? ORDER BY id DESC LIMIT 1",
        (source, symbol),
    ).fetchone()
    return json.loads(row[0]) if row else None


def datasets(db):
    return [
        json.loads(r[0]) | dict(version=r[1])
        for r in db.execute(
            "SELECT metadata,id FROM series_eq WHERE id IN (SELECT MAX(id) FROM series_eq GROUP BY source,symbol) ORDER BY id DESC"
        )
    ]


def path(root, meta):
    return root / "normalized" / ("eq-" + meta["hash"] + ".parquet")


def read(root, meta, start=0, end=2**40):
    if (
        meta["rules"] != RULES
        or digest(
            {k: v for k, v in meta.items() if k not in ("bytes", "hash", "version")}
        )
        != meta["hash"]
    ):
        raise ValueError("股票規格或簽章不符")
    with duckdb.connect() as con:
        df = (
            con.execute(
                "select * from read_parquet(?) where t>=? and t<? order by t",
                [str(path(root, meta)), int(start), int(end)],
            )
            .df()
            .set_index("t")
        )
    if [digest([int(t), *r]) for t, *r in df.itertuples(name=None)] != [
        h for t, h in meta["days"].items() if start <= int(t) < end
    ]:
        raise ValueError("股票資料版本不符")
    df.attrs["eq"] = meta
    return df


def expected(meta, a, b):
    halted = {r["ex"] for r in meta["events"] if r["kind"] == "halt"}
    last = min([r["ex"] for r in meta["events"] if r["kind"] == "delist"] or ["9999"])
    return [
        i
        for i in range(a, b, DAY)
        if meta["listed"] <= str(day(i)) < last
        and str(day(i)) not in halted
        and session(meta["market"], day(i))
    ]


def save(root, db, security, feed, rows, events=None, license="personal"):
    instrument = {
        k: security[k]
        for k in ("market", "symbol", "venue", "asset", "listed", "name", "isin")
    }
    symbol = instrument["symbol"]
    source = f"eq-{security['venue']}-{feed}"
    prior = latest(db, source, symbol)
    if (
        prior
        and prior["isin"]
        and instrument["isin"]
        and prior["isin"] != instrument["isin"]
    ):
        raise ValueError("代號重用，禁止合併不同 ISIN")
    data = (
        {int(t): r for t, *r in read(root, prior).itertuples(name=None)}
        if prior
        else {}
    )
    seen = set()
    for d, vals in rows:
        t = stamp(d)
        if t in seen:
            raise ValueError("重複日期")
        seen.add(t)
        times = session(instrument["market"], d)
        if not times or times[1] + 1800 > time.time():
            raise ValueError("休市或尚未確認")
        o, h, low, c, v = map(float, vals)
        if (
            not np.isfinite([o, h, low, c, v]).all()
            or not 0 < low <= min(o, c) <= max(o, c) <= h
            or v < 0
            or not v.is_integer()
        ):
            raise ValueError("OHLCV 不合法")
        data[t] = [o, h, low, c, v]
    if not data or not seen and events is None:
        raise ValueError("無新行情")
    actions = events if events is not None else prior["events"] if prior else []
    actions = [Action.model_validate(e).model_dump(mode="json") for e in actions]
    if len({(r["ex"], r["kind"]) for r in actions}) != len(actions):
        raise ValueError("重複公司事件")
    a, b = min(data), max(data) + DAY
    meta = instrument | dict(
        feed=feed,
        source=source,
        frame="1d",
        rules=RULES,
        events=actions,
        license=license if seen else prior["license"],
        start=str(day(a)) + "T00:00:00Z",
        end=str(day(b)) + "T00:00:00Z",
        count=len(data),
        days={str(t): digest([t, *data[t]]) for t in sorted(data)},
    )
    for r in actions:
        if r["kind"] in ("cash", "split", "stock", "reverse") and str(day(a)) <= r[
            "ex"
        ] <= str(day(b - 1)):
            t = stamp(date.fromisoformat(r["ex"]))
            earlier = [k for k in data if k < t]
            if t not in data or earlier and data[max(earlier)][3] <= r["amount"]:
                raise ValueError("除權息日期或金額不符")
    required = set(expected(meta, a, b))
    if data.keys() - required:
        raise ValueError("上市、下市或停牌日期衝突")
    meta["gaps"] = len(required - data.keys())
    meta["hash"] = digest(meta)
    if prior and prior["hash"] == meta["hash"]:
        return prior
    frame = pd.DataFrame([[t, *data[t]] for t in sorted(data)], columns=["t", *COLS])
    dest = path(root, meta)
    if not dest.exists():
        with duckdb.connect() as con:
            con.from_df(frame).write_parquet(str(dest))
    meta["bytes"] = dest.stat().st_size
    db.execute(
        "INSERT INTO series_eq(source,symbol,metadata) VALUES(?,?,?)",
        (source, symbol, json.dumps(meta)),
    )
    return meta


def freeze(db, s, a, b):
    if s.frame != "1d":
        raise ValueError("股票只支援日線")
    meta = latest(db, s.source, s.symbol)
    if not meta or meta["gaps"] or len(meta["days"]) < 2:
        raise ValueError("請補齊交易日或登錄停牌")
    keys = [int(k) for k in meta["days"] if a <= int(k) < b]
    if len(keys) < 2 or keys != expected(meta, a, b):
        raise ValueError("區間未覆蓋或交易日不足")
    from .registry import eligible, required

    if eligible(meta):
        raise ValueError(eligible(meta))
    if getattr(s, "program", None) and sum(int(t) < b for t in meta["days"]) < required(
        s.program
    ):
        raise ValueError("指標暖機資料不足")
    if any(
        r["kind"] == "delist" and r["ex"] <= str(day(b - 1)) for r in meta["events"]
    ):
        raise ValueError("回測跨下市，請先縮短期間，無法推定清算價")
    return dict(base="1d", equity=meta, cutoff=b)


def adjusted(df):
    meta = df.attrs["eq"]
    out = df.copy()
    for e in sorted(meta["events"], key=lambda r: r["ex"]):
        t = stamp(date.fromisoformat(e["ex"]))
        if t not in df.index or t <= df.index[0]:
            continue
        prev = float(df.loc[:t].close.iloc[-2])
        if prev <= e["amount"]:
            raise ValueError("除息參考價無效")
        out.loc[t:, COLS[:4]] *= e["ratio"] * prev / (prev - e["amount"])
        out.loc[t:, "volume"] /= e["ratio"]
    return out


def contiguous(df):
    out = adjusted(df)
    out.index = np.arange(1, len(out) + 1) * DAY
    out.attrs = {"sessions": 252}
    return out


def clock(df, t, close=False):
    key = int(df.index[int(t) // DAY - 1 - int(close)])
    return session(df.attrs["eq"]["market"], day(key))[1] + 1800 if close else key


def translate(df, row):
    for k in ("time", "formed_at", "available_at", "confirmed_at", "invalidated_at"):
        if row.get(k) is not None:
            row[k] = clock(df, row[k], k.endswith("_at") and k != "formed_at")
    for key in ("events", "evidence_points", "invalidated"):
        for item in row.get(key, []):
            if isinstance(item, dict):
                translate(df, item)
    return row


def reference_frame(data, reference):
    """Align on actual session dates before compressing. Missing peer stays NaN."""
    out = adjusted(reference).reindex(data.index)
    out.index = np.arange(1, len(out) + 1) * DAY
    out.attrs = {}
    return out
