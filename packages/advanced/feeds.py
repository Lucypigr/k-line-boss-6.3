"""Verified archive adapters. No order, account or subscription APIs."""

import hashlib
import io
import json
import zipfile
from datetime import datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
from pydantic import AwareDatetime, BaseModel, Field, model_validator

from packages.data.binance import fetch

PATHS = {
    "spread": "futures/um/daily/bookTicker/LTCUSDT/LTCUSDT-bookTicker-2024-01-01",
    "depth": "futures/um/daily/bookDepth/BTCUSDT/BTCUSDT-bookDepth-2024-01-01",
    "flow": "spot/daily/trades/ETHUSDT/ETHUSDT-trades-2024-01-01",
    "interest": "futures/um/daily/metrics/BTCUSDT/BTCUSDT-metrics-2024-01-01",
    "funding": "futures/um/monthly/fundingRate/BTCUSDT/BTCUSDT-fundingRate-2024-01",
    "perpetual": "futures/um/daily/klines/BTCUSDT/1m/BTCUSDT-1m-2024-01-01",
}
SEC = "https://data.sec.gov/"
SUB = "submissions/CIK0000051143.json"
FACT = "api/xbrl/companyfacts/CIK0000051143.json"


class Event(BaseModel, extra="forbid"):
    kind: Literal[
        "filing", "announcement", "economic", "exDate", "corporate", "exchange"
    ]
    occurred_at: AwareDatetime
    published_at: AwareDatetime
    available_at: AwareDatetime
    source: str = Field(min_length=4, max_length=180)
    version: str = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def order(self):
        if self.available_at < self.published_at:
            raise ValueError("不得先取用再公開")
        return self


def sec_file(url):
    import httpx

    response = httpx.get(
        url,
        headers={
            "User-Agent": "QuantLab research https://github.com/Lucypigr/k-line-boss-6.3"
        },
        timeout=30,
    )
    response.raise_for_status()
    return response.content


def sec_events(get=sec_file):
    sub = get(SEC + SUB)
    facts = get(SEC + FACT)
    digest = hashlib.sha256(sub + facts).hexdigest()
    obj = json.loads(facts)
    if int(obj["cik"]) != 51143:
        raise ValueError("CIK")
    filings = json.loads(sub)
    if int(filings["cik"]) != 51143:
        raise ValueError("Submission CIK")
    recent = filings["filings"]["recent"]
    zone = ZoneInfo("America/New_York")
    rows = []
    for i, form in enumerate(recent["form"]):
        filed = recent["filingDate"][i]
        if form not in ("10-K", "10-Q") or not filed.startswith("2025-"):
            continue
        accession = recent["accessionNumber"][i]
        period = recent["reportDate"][i]
        accepted = datetime.fromisoformat(recent["acceptanceDateTime"][i])
        upper = datetime.fromisoformat(filed).replace(tzinfo=zone) + timedelta(days=1)
        release = max(accepted, upper)
        event = Event(
            kind="filing",
            occurred_at=accepted,
            published_at=release,
            available_at=release,
            source=SEC + SUB,
            version=accession,
        )

        def value(group, key, unit, acc=accession, end=period, publication=filed):
            candidates = [
                x
                for x in obj["facts"][group][key]["units"][unit]
                if x["accn"] == acc and x["filed"] == publication and x["end"] == end
            ]
            if not candidates:
                return None
            if key == "NetIncomeLoss":
                row = max(candidates, key=lambda x: x["start"])
                days = (
                    datetime.fromisoformat(end) - datetime.fromisoformat(row["start"])
                ).days + 1
                return row["val"] * 365 / days
            return candidates[0]["val"]

        equity = value("us-gaap", "StockholdersEquity", "USD")
        shares = value("dei", "EntityCommonStockSharesOutstanding", "shares")
        income = value("us-gaap", "NetIncomeLoss", "USD")
        rows.append(
            event.model_dump(mode="json")
            | dict(
                form=form,
                period=period,
                published_date=filed,
                precision="day",
                at=int(release.timestamp()),
                book=equity / shares if equity and shares else None,
                quality=income / equity
                if income is not None and equity and equity > 0
                else None,
            )
        )
    if not rows:
        raise ValueError("缺少申報")
    return dict(
        version=digest,
        source=SEC + FACT,
        rows=sorted(rows, key=lambda x: x["at"]),
        count=len(rows),
    )


def archive(key, get=fetch):
    url = "https://data.binance.vision/data/" + PATHS[key] + ".zip"
    proof = get(url + ".CHECKSUM").decode().split()[0]
    blob = get(url)
    if hashlib.sha256(blob).hexdigest() != proof:
        raise ValueError("checksum")
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        if len(z.filelist) != 1 or z.filelist[0].file_size > 150_000_000:
            raise ValueError("size")
        with z.open(z.filelist[0]) as f:
            if key == "spread":
                # Last disseminated best quote per minute. Keep memory bounded.
                count = 0
                chunks = []
                for part in pd.read_csv(f, chunksize=50000):
                    count += len(part)
                    if (
                        part.isna().any().any()
                        or not (
                            (part.best_bid_price > 0)
                            & (part.best_ask_price >= part.best_bid_price)
                            & (part.best_bid_qty > 0)
                            & (part.best_ask_qty > 0)
                        ).all()
                    ):
                        raise ValueError("bad quote")
                    part["minute"] = part.event_time // 60000 * 60 + 60
                    chunks.append(
                        part.sort_values(["event_time", "update_id"]).drop_duplicates(
                            "minute", keep="last"
                        )
                    )
                df = (
                    pd.concat(chunks)
                    .sort_values(["event_time", "update_id"])
                    .drop_duplicates("minute", keep="last")
                )
            else:
                df = pd.read_csv(f, header=None if key == "flow" else 0)
                count = len(df)
    if df.isna().any().any():
        raise ValueError("missing fields")
    if key == "flow":
        if df[5].dtype != bool or not df[0].is_unique or (df[2] <= 0).any():
            raise ValueError("trade")
        t = df[4] // 60000 * 60 + 60
        size = df[2]
        signed = size.where(~df[5], -size)
        value = signed.groupby(t).sum() / size.groupby(t).sum()
    elif key == "spread":
        value = pd.Series(
            (df.best_ask_price - df.best_bid_price).to_numpy(), index=df.minute
        )
    elif key == "depth":
        book = df.pivot(index="timestamp", columns="percentage", values="depth")
        bids, asks = book[-1], book[1]
        if (bids < 0).any() or (asks < 0).any():
            raise ValueError("invalid depth")
        value = (bids - asks) / (bids + asks)
        value.index = pd.to_datetime(book.index, utc=True).map(
            lambda t: int(t.timestamp())
        )
    elif key == "funding":
        value = pd.Series(df.last_funding_rate.to_numpy(), index=df.calc_time // 1000)
    elif key == "interest":
        if not (df.symbol == "BTCUSDT").all() or (df.sum_open_interest <= 0).any():
            raise ValueError("market")
        value = pd.Series(
            df.sum_open_interest.to_numpy(),
            index=pd.to_datetime(df.create_time, utc=True).map(
                lambda x: int(x.timestamp())
            ),
        )
    else:
        if not (df.close_time - df.open_time == 59999).all():
            raise ValueError("precision")
        value = pd.Series(df.close.to_numpy(), index=df.open_time // 1000 + 60)
    if (
        value.empty
        or not value.index.is_unique
        or not value.index.is_monotonic_increasing
        or not np.isfinite(value).all()
    ):
        raise ValueError("invalid")
    if key in ("spread", "perpetual", "flow"):
        expected = 1704067200 + 60 * np.arange(1, 1441)
        if not np.array_equal(value.index, expected):
            raise ValueError("minute coverage")
    result = dict(
        source=url,
        version=proof,
        count=count,
        rows=[[int(t), float(x)] for t, x in value.items()],
    )
    if key == "flow":
        result["sizes"] = [[int(t), float(x)] for t, x in size.groupby(t).sum().items()]
    return result


def depth(bid, ask, bids, asks):
    if (
        not np.isfinite([bid, ask, bids, asks]).all()
        or not 0 < bid <= ask
        or min(bids, asks) < 0
        or bids + asks <= 0
    ):
        raise ValueError("報價精度不足")
    return dict(spread=ask - bid, imbalance=(bids - asks) / (bids + asks))


def micro(feeds, spot):
    table = {}
    for k in PATHS:
        if k in feeds:
            t, x = zip(*feeds[k]["rows"], strict=True)
            table[k] = pd.Series(x, index=t)
    if "flow" in table:
        flow = table["flow"]
        if feeds["flow"].get("sizes"):
            t, v = zip(*feeds["flow"]["sizes"], strict=True)
            table["volumeChange"] = (
                pd.Series(v, index=t).pct_change(fill_method=None).dropna()
            )
        table["activeBuy"] = flow.gt(0.3).astype(int) - flow.lt(-0.3).astype(int)
    if "funding" in table:
        table["crowded"] = table["funding"].gt(0.0003).astype(int)
    if "perpetual" in table and spot is not None:
        common = table["perpetual"].index.intersection(spot.index)
        if len(common):
            basis = table["perpetual"].loc[common] / spot.loc[common] - 1
            table["basis"] = basis
            if "interest" in table:
                oi = table["interest"].pct_change(fill_method=None)
                pair = pd.concat([oi, basis], axis=1).dropna()
                if len(pair):
                    table["leverageWatch"] = (
                        (pair.iloc[:, 0] > 0) & (pair.iloc[:, 1] > 0.0005)
                    ).astype(int)
    return {
        k: dict(
            n=len(v),
            last=float(v.iloc[-1]),
            time=int(v.index[-1]),
            hits=int((v != 0).sum()),
            samples=[[int(t), float(x)] for t, x in v.items()],
        )
        for k, v in table.items()
    }
