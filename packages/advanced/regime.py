"""Only completed bars. The four state machines have independent clocks."""

import numpy as np
import pandas as pd
from pydantic import BaseModel, Field

from packages.indicators.engine import calculate
from packages.price_action.engine import analyze


class Config(BaseModel, extra="forbid", strict=True):
    confirm: int = Field(2, ge=1, le=12)
    dwell: int = Field(3, ge=1, le=30)
    pause: int = Field(2, ge=0, le=20)
    risk: int = Field(1, ge=0, le=1)


LABELS = dict(
    strongUp="強勢上升",
    weakUp="弱勢上升",
    strongDown="強勢下降",
    weakDown="弱勢下降",
    range="區間震盪",
    contract="波動收縮",
    expand="波動擴張",
    high="高波動",
    low="低波動",
    transition="趨勢轉換",
    illiquid="流動性異常",
    unknown="資料不足",
)
META = dict(
    key="Regime",
    name="市場狀態",
    category="環境",
    outputs=[*LABELS, "direction", "stable", "age", "atrPct", "percentile"],
    inputs=["open", "high", "low", "close", "volume"],
    version="1",
    warmup=54,
    unit="代碼",
    formula="ADX、ATR、斜率、結構及相對量",
    overlay=False,
    params={
        k: dict(default=v["default"], min=v["minimum"], max=v["maximum"], integer=True)
        for k, v in Config.model_json_schema()["properties"].items()
    },
)


def latch(raw, cfg):
    active = candidate = None
    count = duration = 0
    for value in raw:
        if pd.isna(value):
            active = candidate = None
            count = duration = 0
            yield np.nan, 0, False
            continue
        count = count + 1 if value == candidate else 1
        candidate = value
        change = False
        if (
            value != active
            and count >= cfg.confirm
            and (active is None or duration >= cfg.dwell)
        ):
            change = active is not None
            active, duration = value, 0
        duration += int(active is not None)
        yield active if active is not None else np.nan, duration, change


def block(df, step, cfg):
    c = df.close
    atr = calculate("ATR", df, {"n": 14}, step).value
    adx = calculate("ADX", df, {"n": 14}, step).value
    slope = c.rolling(20).mean().diff(5) / atr.replace(0, np.nan)
    structure = analyze(df, step, {}, outputs=["trend"]).trend.to_numpy()
    pct = 100 * atr / c
    rank = pct.rolling(40).rank(pct=True) * 100
    ratio = pct / pct.shift(5).replace(0, np.nan)
    median = df.volume.shift().rolling(20).median()
    volume = df.volume / median.where(median > 0)
    raw = pd.Series(
        np.select(
            [
                slope.abs() < 0.25,
                (adx >= 25) & (slope.abs() >= 0.75) & (structure * np.sign(slope) >= 0),
            ],
            [0, 2 * np.sign(slope)],
            default=np.sign(slope),
        ),
        index=c.index,
    ).where(adx.notna())

    def state(x):
        return pd.DataFrame(
            latch(x, cfg), index=c.index, columns=["code", "age", "changed"]
        )

    direction = state(raw)
    level = state(
        np.sign(rank - 50).where((rank >= 80) | (rank <= 20), 0).where(rank.notna())
    ).code
    impulse = state(
        np.sign(ratio - 1)
        .where((ratio >= 1.2) | (ratio <= 0.8), 0)
        .where(ratio.notna())
    ).code
    thin = state(
        ((volume < 0.25) | (volume > 4) | (df.volume == 0))
        .astype(float)
        .where(median.notna())
    ).code
    out = pd.DataFrame(index=c.index)
    for key, col, val in [
        ("strongUp", direction.code, 2),
        ("weakUp", direction.code, 1),
        ("strongDown", direction.code, -2),
        ("weakDown", direction.code, -1),
        ("range", direction.code, 0),
        ("contract", impulse, -1),
        ("expand", impulse, 1),
        ("high", level, 1),
        ("low", level, -1),
        ("illiquid", thin, 1),
    ]:
        out[key] = col.eq(val).astype(float).where(col.notna())
    out["direction"] = direction.code
    out["age"] = direction.age
    out["transition"] = direction.changed.astype(float).where(direction.code.notna())
    out["stable"] = (
        (direction.age > cfg.pause).astype(float).where(direction.code.notna())
    )
    out["unknown"] = out.isna().any(axis=1).astype(float)
    out["atrPct"] = pct
    out["percentile"] = rank
    out.index += step
    return out


def classify(data, step, params=None):
    data = data[["open", "high", "low", "close", "volume"]]
    cfg = Config.model_validate(params or {})
    if len(data) > 250000:
        raise ValueError("市場狀態單次最多 250,000 根")
    good = (
        np.isfinite(data.values).all(axis=1)
        & (data.low > 0)
        & (data.volume >= 0)
        & (data.high >= data[["open", "close"]].max(axis=1))
        & (data.low <= data[["open", "close"]].min(axis=1))
    )
    ok = data.loc[good]
    pieces = [
        block(part, step, cfg)
        for _, part in ok.groupby((ok.index.to_series().diff() != step).cumsum())
        if len(part) >= 14
    ]
    out = (
        pd.concat(pieces)
        if pieces
        else pd.DataFrame(columns=META["outputs"], dtype=float)
    ).reindex(data.index + step)
    out["unknown"] = out.unknown.fillna(1.0)
    return out


def risk_model(data, s):
    """Risk budget is reset at each trading window and uses the last closed bar."""
    if not s.program or not any(
        t.key == "Regime" and t.params["risk"] for t in s.program.terms()
    ):
        return None
    from packages.equity.store import adjusted

    bars = adjusted(data) if "eq" in data.attrs else data
    vol = bars.close.pct_change(fill_method=None).rolling(10).std()
    scale = (vol / vol.rolling(20).mean()).clip(1, 2).shift().fillna(1).to_numpy()

    def at(i):
        x = float(scale[i])
        return s.model_copy(
            update=dict(
                size=s.size / x, stop=min(99, s.stop * x), take=min(10000, s.take * x)
            )
        )

    return at
