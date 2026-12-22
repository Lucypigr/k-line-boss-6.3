"""Metadata is the same contract for the chart, API and research callers."""

from math import isfinite, isqrt

VERSION = "2.0.0"
REGISTRY = {}
WARM = {}
C = "close"
H = "high low close"
V = H + " volume"
TREND, MOM, RISK, FLOW, STAT = "趨勢", "動能", "波動", "量價", "統計"


def register(
    key,
    name,
    group,
    formula,
    params,
    warm,
    inputs=C,
    unit="價格",
    outputs="value",
    overlay=False,
):
    controls = {}
    for k, x in params.items():
        fractional = isinstance(x, float)
        controls[k] = {
            "default": x,
            "min": 0.001 if fractional else 2,
            "max": (1 if k in ("step", "cap") else 20) if fractional else 2000,
            "integer": not fractional,
        }
    WARM[key] = warm
    REGISTRY[key] = dict(
        key=key,
        name=name,
        category=group,
        formula=formula,
        params=controls,
        inputs=inputs.split(),
        unit=unit,
        outputs=outputs.split(),
        overlay=overlay,
        version=VERSION,
        warmup=warm(**params),
        frequency="連續且已收盤的 UTC K 線",
        missing="缺漏後重新暖機，未定義值為 N/A",
    )


def period(n):
    return n


def delta(n):
    return n + 1


for key, name, desc in [
    ("SMA", "簡單移動平均", "收盤價的 n 期算術平均"),
    ("EMA", "指數移動平均", "首 n 期均值起算，平滑係數 2/(n+1)"),
    ("WMA", "加權移動平均", "由舊至新依 1…n 加權平均"),
]:
    register(key, name, TREND, desc, dict(n=20), period, overlay=True)
register(
    "HMA",
    "赫爾移動平均",
    TREND,
    "WMA(2×WMA(n/2)−WMA(n), √n)，週期向下取整",
    dict(n=16),
    lambda n: n + isqrt(n) - 1,
    overlay=True,
)
register(
    "MACD",
    "指數平滑異同移動平均",
    TREND,
    "快 EMA − 慢 EMA、其訊號 EMA 及兩者差值",
    dict(fast=12, slow=26, signal=9),
    lambda fast, slow, signal: slow + signal - 1,
    outputs="macd signal histogram",
)
register(
    "ADX",
    "平均方向指數",
    TREND,
    "Wilder 平滑 100×|+DI−−DI|/(+DI + −DI)",
    dict(n=14),
    lambda n: 2 * n,
    H,
    "指數",
)
register(
    "DMI",
    "方向移動指標",
    TREND,
    "Wilder 平滑方向移動量除以平滑真實波幅 ×100",
    dict(n=14),
    delta,
    H,
    "%",
    "plus minus",
)
register(
    "Supertrend",
    "超級趨勢",
    TREND,
    "中間價 ± 倍數 × Wilder ATR，依前帶突破切換方向",
    dict(n=10, mult=3.0),
    lambda n, mult: n,
    H,
    overlay=True,
)
register(
    "Ichimoku",
    "一目均衡表",
    TREND,
    "高低中點轉換線與基準線，雲 A/B 延後 shift 期顯示，遲行比較只取過去收盤",
    dict(fast=9, slow=26, span=52, shift=26),
    lambda fast, slow, span, shift: span + shift,
    H,
    outputs="tenkan kijun spanA spanB pastClose",
    overlay=True,
)
register(
    "Donchian",
    "唐奇安通道",
    TREND,
    "最近 n 期最高、最低與中間價",
    dict(n=20),
    period,
    "high low",
    outputs="upper mid lower",
    overlay=True,
)
register(
    "PSAR",
    "Parabolic SAR 拋物線轉向",
    TREND,
    "前 SAR 向極值加速，受前兩根高低限制，穿越後反向",
    dict(step=0.02, cap=0.2),
    lambda step, cap: 2,
    H,
    overlay=True,
)
register(
    "RSI",
    "相對強弱指數",
    MOM,
    "100×Wilder 平均漲幅 / 平均絕對變動，持平為 50",
    dict(n=14),
    delta,
    unit="指數",
)
register(
    "Stochastic",
    "隨機振盪指標",
    MOM,
    "收盤在 n 期高低區間的百分比，K、D 依序以 SMA 平滑",
    dict(n=14, k=3, d=3),
    lambda n, k, d: n + k + d - 2,
    H,
    "%",
    "K D",
)
register(
    "StochRSI",
    "隨機 RSI",
    MOM,
    "RSI 在最近 window 期的位置百分比，再平滑 K、D",
    dict(n=14, window=14, k=3, d=3),
    lambda n, window, k, d: n + window + k + d - 2,
    unit="%",
    outputs="K D",
)
register(
    "ROC", "變動率", MOM, "(收盤 / n 期前收盤 − 1) × 100", dict(n=12), delta, unit="%"
)
register(
    "CCI",
    "順勢指標",
    MOM,
    "典型價減均值，除以 0.015 倍平均絕對偏差",
    dict(n=20),
    period,
    H,
    "指數",
)
register(
    "WilliamsR",
    "Williams %R 威廉指標",
    MOM,
    "−100 × (最高−收盤) / 高低區間",
    dict(n=14),
    period,
    H,
    "%",
)
register("Momentum", "動量", MOM, "收盤減 n 期前收盤", dict(n=10), delta)
register(
    "ATR",
    "平均真實波幅",
    RISK,
    "真實波幅的 Wilder 平均，首根取高減低",
    dict(n=14),
    period,
    H,
)
register(
    "BB",
    "Bollinger Bands 布林通道",
    RISK,
    "SMA ± 倍數 × 母體標準差",
    dict(n=20, mult=2.0),
    lambda n, mult: n,
    outputs="upper mid lower",
    overlay=True,
)
register(
    "KC",
    "Keltner Channel 肯特納通道",
    RISK,
    "EMA ± 倍數 × Wilder ATR",
    dict(n=20, mult=1.5),
    lambda n, mult: n,
    H,
    outputs="upper mid lower",
    overlay=True,
)
register(
    "HV",
    "Historical Volatility 歷史波動率",
    RISK,
    "對數報酬樣本標準差 × √年期數 × 100，虛擬貨幣 365 日，股票 252 日",
    dict(n=20),
    delta,
    unit="%",
)
register(
    "VolPercentile",
    "波動百分位",
    RISK,
    "目前歷史波動率在最近 window 期的平均名次百分比",
    dict(n=20, window=100),
    lambda n, window: n + window,
    unit="%",
)
register(
    "Squeeze",
    "Volatility Squeeze 波動壓縮",
    RISK,
    "布林上下帶同時在肯特納帶內為 1，否則 0",
    dict(n=20, bb=2.0, kc=1.5),
    lambda n, bb, kc: n,
    H,
    "0/1",
)
register(
    "VWAP",
    "成交量加權均價",
    FLOW,
    "UTC 每日重置，累計典型價 × 量 / 累計量，須從午夜起連續",
    {},
    lambda: 1,
    V,
    overlay=True,
)
register(
    "OBV",
    "能量潮",
    FLOW,
    "依收盤漲跌累加或扣除成交量，初值 0",
    {},
    lambda: 1,
    "close volume",
    "基礎資產",
)
register(
    "MFI",
    "資金流量指數",
    FLOW,
    "正向典型價資金流 / 正負總流量 × 100",
    dict(n=14),
    delta,
    V,
    "指數",
)
register(
    "CMF",
    "蔡金資金流量",
    FLOW,
    "Σ[(2C−H−L)/(H−L) × 量] / Σ量，無振幅貢獻 0",
    dict(n=20),
    period,
    V,
    "比率",
)
register(
    "VolumeMA",
    "成交量均線",
    FLOW,
    "成交量的 n 期算術平均",
    dict(n=20),
    period,
    "volume",
    "基礎資產",
)
register(
    "Mean", "Rolling Mean 滾動平均", STAT, "收盤價的 n 期算術平均", dict(n=20), period
)
register(
    "Std",
    "Rolling Standard Deviation 滾動標準差",
    STAT,
    "n 期收盤價母體標準差",
    dict(n=20),
    period,
)
register(
    "ZScore",
    "Z-Score 標準分數",
    STAT,
    "收盤價減滾動均值，除以母體標準差",
    dict(n=20),
    period,
    unit="標準差",
)
for key, name, desc in [
    ("Correlation", "Rolling Correlation 滾動相關", "同期單期報酬的 Pearson 相關係數"),
    ("Beta", "Rolling Beta 滾動貝塔", "同期報酬共變異數 / 基準報酬變異數"),
]:
    register(key, name, STAT, desc, dict(n=30), delta, "close benchmark", "比率")
register("Returns", "報酬率", STAT, "收盤 / 前一期收盤 − 1", {}, lambda: 2, unit="比率")


def validate(key, params):
    if key not in REGISTRY:
        raise ValueError("指標不存在或資料精度不足")
    rules = REGISTRY[key]["params"]
    if params.keys() - rules.keys():
        raise ValueError("不支援的參數")
    p = {k: params.get(k, v["default"]) for k, v in rules.items()}
    for k, v in p.items():
        r = rules[k]
        if (
            type(v) not in (float, int)
            or not r["min"] <= v <= r["max"]
            or not isfinite(v)
            or (r["integer"] and not float(v).is_integer())
        ):
            raise ValueError(f"{k} 需介於 {r['min']} 與 {r['max']}，週期須為整數")
        if r["integer"]:
            p[k] = int(v)
    if "fast" in p and (p["fast"] >= p["slow"] or p["slow"] >= p.get("span", 9999)):
        raise ValueError("快線週期須小於慢線，慢線須小於雲帶週期")
    if "step" in p and p["step"] > p["cap"]:
        raise ValueError("加速步長不可大於上限")
    return p
