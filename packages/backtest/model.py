from datetime import date
from typing import Literal

import numpy as np
from pydantic import BaseModel, Field, model_validator

from packages.data.quality import STEPS
from packages.indicators.pipeline import FrameCache, align, feature
from packages.strategy.schema import Program

Frame = Literal["1m", "5m", "15m", "1h", "4h", "1d"]


class Spec(BaseModel, validate_default=True, extra="forbid", allow_inf_nan=False):
    symbol: str = Field(pattern=r"^[\p{L}0-9][\p{L}0-9.-]{0,39}$")
    source: str = Field(pattern=r"^[a-zA-Z0-9_-]{2,60}$")
    frame: Frame
    start: date
    end: date
    signal_frame: Frame | None = None
    strategy: Literal["Hold", "SMA", "EMA", "RSI", "Donchian", "Rules"] = "SMA"
    program: Program | None = None
    reference: str | None = Field(None, pattern=r"^[\p{L}0-9][\p{L}0-9.-]{0,39}$")
    revision: int | None = Field(None, gt=0, le=2**63 - 1, strict=True)
    engine: Literal["event", "vector"] = "event"
    fast: int = Field(10, ge=2, le=2000)
    slow: int = Field(30, ge=2, le=2000)
    period: int = Field(14, ge=2, le=2000)
    lower: float = Field(30, ge=0, lt=100)
    upper: float = Field(70, gt=0, le=100)
    cash: float = Field(10000, gt=0, le=1e12)
    size: float = Field(95, gt=0, le=100)
    maker: float = Field(5, ge=0, le=1000)
    taker: float = Field(10, ge=0, le=1000)
    slip: float = Field(2, ge=0, le=1000)
    spread: float = Field(2, ge=0, le=1000)
    participation: float = Field(5, gt=0, le=100)
    tick: float = Field(0.01, ge=1e-12, le=1e9)
    lot: float = Field(0.00001, ge=1e-12, le=1e9)
    minimum: float = Field(5, ge=0, le=1e10)
    order: Literal["market", "limit"] = "market"
    offset: float = Field(10, ge=0, le=5000)
    ttl: int = Field(5, ge=1, le=1000000)
    stop: float = Field(0, ge=0, lt=100)
    take: float = Field(0, ge=0, le=10000)
    policy: Literal["stop", "worst"] = "stop"
    benchmark: Literal["Hold", "Cash"] = "Hold"
    seed: int = Field(42, ge=0, le=2**32 - 1)

    @model_validator(mode="after")
    def check(self):
        if (
            self.start > self.end
            or STEPS[self.signal_frame or self.frame] < STEPS[self.frame]
            or self.fast >= self.slow
            or self.lower >= self.upper
        ):
            raise ValueError("檢查日期、指標週期、快慢線與門檻")
        if (self.strategy == "Rules") != (self.program is not None):
            raise ValueError("規則與策略類型不符")
        if self.program:
            if self.signal_frame:
                raise ValueError("自訂策略須在條件內選擇確認週期")
            self.program.check_market(self.frame, self.reference, self.symbol)
        return self


def targets(data, s):
    if "eq" in data.attrs:
        from packages.equity.store import contiguous

        data = contiguous(data)
    """Confirmed close decisions. -1 means no new instruction."""
    step = STEPS[s.frame]
    target = STEPS[s.signal_frame or s.frame]
    if s.strategy == "Hold":
        return np.ones(len(data), dtype=int)
    cache = FrameCache()

    def study(n):
        out = feature(data, "local", step, s.strategy, {"n": n}, target, cache)[0]
        if s.strategy == "Donchian":
            out = out.reindex(out.index - target).set_axis(out.index)
        return align(out, data.index.to_numpy() + step, target)

    if s.strategy in ("SMA", "EMA"):
        a, b = study(s.fast).value, study(s.slow).value
        enter, leave = a > b, a <= b
    elif s.strategy == "RSI":
        x = study(s.period).value
        enter, leave = x <= s.lower, x >= s.upper
    else:
        x = study(s.period)
        enter, leave = data.close.to_numpy() > x.upper, data.close.to_numpy() < x.lower
    decision = np.select([enter, leave], [1, 0], default=-1)
    decision[(data.index.to_numpy() + step) % target != 0] = -1
    return decision


def validate_bars(data, step):
    if (
        len(data) < 2
        or not np.all(np.diff(data.index) == step)
        or np.any(data.index % step)
    ):
        raise ValueError("資料不足或期間缺漏，請補齊行情")
    if (
        not np.isfinite(data.values).all()
        or (data.low <= 0).any()
        or (data.volume < 0).any()
        or (data.high < data[["open", "close"]].max(axis=1)).any()
        or (data.low > data[["open", "close"]].min(axis=1)).any()
    ):
        raise ValueError("行情異常")
