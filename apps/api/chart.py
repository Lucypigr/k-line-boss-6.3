import hashlib
import json
import time
from datetime import date
from typing import Literal

import duckdb
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from packages.advanced.regime import META as REGIME
from packages.data.catalog import current
from packages.data.quality import STEPS
from packages.indicators.registry import REGISTRY, validate
from packages.price_action.engine import analyze
from packages.price_action.registry import META, Settings
from packages.price_action.registry import REGISTRY as PATTERNS

from .exposure import record
from .store import connect
from .transfers import Series, midnight


class Study(BaseModel):
    key: str
    params: dict[str, int | float] = Field(default_factory=dict)
    frame: Literal["1m", "5m", "15m", "1h", "4h", "1d"] | None = None


class ChartRequest(Series):
    action: Settings | None = None
    source: str = Field(pattern=r"^[a-zA-Z0-9_-]{2,60}$")
    benchmark: str | None = None
    studies: list[Study] = Field(default_factory=list, max_length=16)
    start: date | None = None
    end: date | None = None
    before: int | None = Field(default=None, ge=0, le=2**40)
    limit: int = Field(default=600, ge=1, le=2000)
    snapshot: str | None = None


def dataset(root, db, cache, symbol, frame, source, now):
    from packages.indicators.pipeline import load, resample

    if source.startswith("eq-"):
        from packages.equity.store import latest, read

        meta = latest(db, source, symbol)
        if not meta or frame != "1d" or meta["gaps"]:
            raise HTTPException(422, "請確認日線來源與交易日缺漏")
        return read(root, meta), meta["hash"], "1d", 0, 0
    step = STEPS[frame]
    for name, interval in reversed(STEPS.items()):
        if interval > step or step % interval:
            continue
        parts = current(db, symbol, name, source)
        if not parts:
            continue
        # Revisions or changed file membership invalidate all dependent series.
        fingerprint = (
            symbol,
            name,
            source,
            step,
            [(m["id"], m["digest"]) for m in parts],
        )
        version = hashlib.sha256(repr(fingerprint).encode()).hexdigest()

        def build(items=parts, small=interval):
            return resample(load(root, items, small), small, step)

        data, _ = cache.get(("bars", version), build)
        closed = data.loc[data.index + step <= now]
        # M01 repeats the per-file QA for each day in a multi-day upload.
        reports = {m["raw"]: json.loads(m["qa"]) for m in parts}
        rejected = sum(q.get("file", q).get("unfinished", 0) for q in reports.values())
        return (
            closed,
            version + f"-{len(closed)}",
            name,
            len(data) - len(closed),
            rejected,
        )
    raise HTTPException(404, f"{symbol} 沒有相符週期，請先下載 {frame} 或更細的資料")


def chart_router(root):
    router = APIRouter(prefix="/api/chart")
    # A separate cache per app prevents data crossing local catalog roots.
    from packages.indicators.pipeline import FrameCache, align, feature

    cache = FrameCache()

    @router.get("/registry")
    def registry():
        return {
            "action": META,
            "regime": REGIME,
            "patterns": PATTERNS,
            "indicators": list(REGISTRY.values()),
            "unavailable": {
                "Volume Profile": "需要逐筆成交價與數量，OHLCV 無法還原逐價成交量。"
            },
        }

    @router.post("/series")
    def chart(req: ChartRequest):
        step = STEPS[req.frame]
        now = int(time.time())
        a = midnight(req.start) if req.start else 0
        b = midnight(req.end) + 86400 if req.end else 2**40
        if a >= b:
            raise HTTPException(422, "起日不得晚於迄日")
        needs = False
        for study in req.studies:
            try:
                validate(study.key, study.params)
            except ValueError as e:
                raise HTTPException(422, str(e)) from e
            if STEPS[study.frame or req.frame] < step:
                raise HTTPException(422, "指標週期不可低於圖表週期")
            needs |= "benchmark" in REGISTRY[study.key]["inputs"]
        ref = ref_id = None
        try:
            with connect(root) as db, db:
                db.execute("BEGIN")
                data, version, base, unfinished, rejected = dataset(
                    root, db, cache, req.symbol, req.frame, req.source, now
                )
                if needs:
                    if not req.benchmark or req.benchmark == req.symbol:
                        raise HTTPException(422, "相關與 Beta 需要另一個同來源基準商品")
                    ref, ref_id, _, _, _ = dataset(
                        root, db, cache, req.benchmark, req.frame, req.source, now
                    )
        except (duckdb.Error, OSError) as e:
            raise HTTPException(503, "資料讀取失敗，請核對本機 Parquet") from e
        snapshot = version + (":" + ref_id if ref_id else "")
        if req.snapshot and snapshot != req.snapshot:
            raise HTTPException(409, "資料版本已更新，請重新載入")
        selected = data.loc[(data.index >= a) & (data.index < b)]
        if selected.empty:
            raise HTTPException(404, "所選區間沒有已收盤的完整 K 線")
        cutoff = req.before if req.before is not None else b
        page = selected.loc[selected.index < cutoff].tail(req.limit)
        if len(page):
            with connect(root) as db, db:
                for symbol in [req.symbol] + ([req.benchmark] if needs else []):
                    record(
                        db,
                        symbol,
                        int(data.index[0]),
                        int(page.index[-1]) + step,
                        "技術圖表",
                    )
        from packages.equity.store import clock, contiguous, reference_frame, translate

        equity = "eq" in data.attrs
        view = data
        segment = page
        if equity:
            view = contiguous(data)
            segment = view.iloc[data.index.get_indexer(page.index)]
            if ref is not None:
                ref = reference_frame(data, ref)

        def usable(t):
            return clock(data, t, True) if equity else int(t)

        available = segment.index.to_numpy() + step
        studies = []
        for study in req.studies:
            target = STEPS[study.frame or req.frame]
            computed, warm, hit = feature(
                view, version, step, study.key, study.params, target, cache, ref, ref_id
            )
            aligned = align(computed, available, target)
            values = aligned.astype(object).where(aligned.notna(), None).values.tolist()
            confirmed = [
                usable(t) if any(v is not None for v in row) else None
                for t, row in zip(aligned.index, values, strict=True)
            ]
            studies.append(
                dict(
                    key=study.key,
                    formula_version=REGISTRY[study.key]["version"],
                    params=validate(study.key, study.params),
                    frame=study.frame or req.frame,
                    available_at=confirmed,
                    warmup=warm,
                    outputs=list(computed.columns),
                    values=values,
                    confirmed_at=confirmed,
                    cache_hit=hit,
                )
            )
        history = []
        if req.action and len(page):
            try:
                history = analyze(
                    view.loc[: segment.index[-1]],
                    step,
                    req.action.model_dump(),
                    f"{req.source}/{req.symbol}",
                    int(segment.index[0]),
                )
            except ValueError as e:
                raise HTTPException(422, str(e)) from e
        first = int(selected.index[0])
        last = int(selected.index[-1])
        return dict(
            action=[translate(data, row) for row in history] if equity else history,
            priceBasis="forward" if equity else "raw",
            snapshot=snapshot,
            base=base,
            step=step,
            source=req.source,
            first=first,
            last=last,
            count=len(selected),
            missing=0 if equity else (last - first) // step + 1 - len(selected),
            unfinished=unfinished,
            rejected_unfinished=rejected,
            stale=now - last > 2 * step,
            more=bool(len(page) and page.index[0] > first),
            bars=[
                dict(
                    time=int(page.index[i]),
                    raw=page.iloc[i].to_dict() if equity else None,
                    available_at=usable(segment.index[i] + step),
                    confirmed_at=usable(segment.index[i] + step),
                    open=o,
                    high=h,
                    low=low,
                    close=c,
                    volume=v,
                )
                for i, (t, o, h, low, c, v) in enumerate(segment.itertuples(name=None))
            ],
            studies=studies,
        )

    return router
