from .schema import Program


def term(key, output="value", **kw):
    return dict(key=key, output=output, **kw)


def test(left, op, right):
    return dict(left=left, op=op, right=right)


def both(*items):
    return dict(op="and", children=list(items))


REGISTRY = {}


def add(
    key,
    name,
    category,
    left,
    right,
    risk,
    entry="gt",
    exit="le",
    *,
    other=None,
    filters=None,
    quote=False,
):
    p = Program(
        name=name,
        category=category,
        entry=test(left, entry, right),
        exit=test(left, exit, other if other is not None else right),
        filters=filters,
        quoteBudget=quote,
    )
    REGISTRY[key] = dict(
        key=key,
        program=p.model_dump(),
        risk=risk,
        needs=sorted(set(t.key for t in p.terms())),
    )


close = term("close")
volume = term("volume")
for k in ("SMA", "EMA"):
    add(
        k,
        k + " 雙均線",
        "趨勢",
        term(k, params={"n": 10}),
        term(k, params={"n": 30}),
        "盤整易反覆交易，快慢線長度會改變延遲。",
    )
add(
    "MACD",
    "MACD 趨勢",
    "趨勢",
    term("MACD", "macd"),
    term("MACD", "signal"),
    "轉折有延遲，短週期易受成本侵蝕。",
)
add(
    "Supertrend",
    "Supertrend",
    "趨勢",
    close,
    term("Supertrend"),
    "ATR 倍數對震盪及跳空敏感。",
)
add(
    "ADX",
    "ADX 與 DMI",
    "趨勢",
    term("DMI", "plus"),
    term("DMI", "minus"),
    "高 ADX 不代表上漲，突破後可能耗竭。",
    filters=test(term("ADX"), "ge", 20),
)
add(
    "RSI",
    "RSI 均值回歸",
    "均值回歸",
    term("RSI"),
    30,
    "單邊跌勢可能長時間超賣。",
    "le",
    "ge",
    other=70,
)
add(
    "BB",
    "Bollinger Bands",
    "均值回歸",
    close,
    term("BB", "lower"),
    "趨勢行情可能沿下軌持續下跌。",
    "le",
    "ge",
    other=term("BB", "mid"),
)
add(
    "ZScore",
    "Z-Score",
    "均值回歸",
    term("ZScore"),
    -2,
    "非常態尾部風險，常數價格無法計算。",
    "le",
    "ge",
    other=0,
)
add(
    "Stochastic",
    "Stochastic 反轉",
    "均值回歸",
    term("Stochastic", "K"),
    term("Stochastic", "D"),
    "震盪反轉訊號可能過密。",
    "up",
    "down",
    filters=test(term("Stochastic", "K"), "lt", 40),
)
add(
    "Donchian",
    "Donchian Channel",
    "突破與動能",
    close,
    term("Donchian", "upper", params={"n": 14}, lag=1),
    "使用前期通道，假突破仍可能造成損失。",
    "gt",
    "lt",
    other=term("Donchian", "lower", params={"n": 14}, lag=1),
)
add(
    "ATR",
    "ATR 波動突破",
    "突破與動能",
    term("Momentum", params={"n": 2}),
    term("ATR", lag=1, scale=1.5),
    "兩根動量相對前期波幅，跳空後可能追高。",
    other=0,
)
add("ROC", "ROC 動能", "突破與動能", term("ROC"), 0, "零軸附近可能頻繁換手。")
add(
    "VWAP",
    "VWAP",
    "量價",
    close,
    term("VWAP"),
    "UTC 每日重置，日線不代表日內成交路徑。",
)
add(
    "OBV",
    "OBV 趨勢",
    "量價",
    term("OBV"),
    term("OBV", window=20),
    "量能異常尖峰可能扭曲方向。",
)
add(
    "Volume",
    "成交量突破確認",
    "量價",
    close,
    term("Donchian", "upper", lag=1),
    "需有可靠成交量，放量不保證續漲。",
    other=term("SMA"),
    filters=test(volume, "gt", term("VolumeMA", lag=1)),
)
add(
    "Hold",
    "Buy and Hold",
    "基準",
    close,
    0,
    "有效價格持續持有，期末按市價估值，不主動平倉。",
    quote=True,
)


def action(key, name, entry, leave, risk, hold=30):
    program = Program(
        name=name, category="價格行為", entry=entry, exit=leave, maxHold=hold
    )
    REGISTRY[key] = dict(
        key=key,
        program=program.model_dump(),
        risk=risk,
        needs=sorted({t.output if t.key == "PA" else t.key for t in program.terms()}),
    )


def pa(name, op="gt", value=0):
    return test(term("PA", name), op, value)


action(
    "Structure",
    "市場結構趨勢追蹤",
    pa("trend"),
    pa("trend", "le", 0),
    "Swing 確認有延遲，盤整時可能頻繁反轉。",
    100,
)
action(
    "RangeBreak",
    "支撐壓力區間突破",
    both(pa("BreakUp"), test(term("PA", "Range", lag=1), "eq", 1)),
    test(close, "lt", term("EMA")),
    "需先有雙側區域，突破可能失敗。",
)
action(
    "Trap",
    "假突破反轉",
    pa("FalseDown"),
    test(term("RSI"), "gt", 60),
    "收復支撐後仍可能再次下跌。",
)
action(
    "Retest",
    "突破回踩確認",
    pa("RetestUp"),
    pa("BreakDown"),
    "等待回踩可能錯失單邊上漲。",
)
action(
    "Channel",
    "趨勢通道交易",
    both(pa("UpChannel"), pa("position", "lt", 0.35)),
    dict(op="or", children=[pa("position", "ge", 0.8), pa("UpChannel", "eq", 0)]),
    "擬合線隨新轉折失效，通道不保證延續。",
)
action(
    "Wedge",
    "楔形突破",
    pa("WedgeUp"),
    test(close, "lt", term("SMA")),
    "六個轉折點限制樣本量，越界仍可能反轉。",
)
action(
    "Exhaust",
    "趨勢衰竭反轉",
    both(
        dict(op="or", children=[pa("WeakDown"), pa("BullDivergence")]),
        test(term("RSI"), "lt", 45),
    ),
    test(term("RSI"), "gt", 60),
    "下跌減速不等於底部。",
)
action(
    "SqueezePA",
    "波動壓縮與擴張",
    both(
        pa("Expansion"),
        test(term("PA", "Compression", lag=1, window=10, roll="max"), "eq", 1),
        test(close, "gt", term("open")),
    ),
    pa("volatility", "lt", 1),
    "擴張可能向下，方向確認有延遲。",
)


def regime_term(key):
    return term("Regime", key, params=dict(risk=1))


def regime_filter(condition):
    return both(
        condition,
        test(regime_term("stable"), "eq", 1),
        test(regime_term("illiquid"), "eq", 0),
    )


add(
    "StateTrend",
    "趨勢市場狀態過濾",
    "市場狀態",
    term("EMA", params={"n": 10}),
    term("EMA", params={"n": 30}),
    "強趨勢可能延遲確認",
    filters=regime_filter(test(regime_term("strongUp"), "eq", 1)),
)
add(
    "StateRange",
    "震盪市場均值回歸",
    "市場狀態",
    term("RSI"),
    35,
    "區間可能失效",
    "le",
    "ge",
    other=55,
    filters=regime_filter(test(regime_term("range"), "eq", 1)),
)
add(
    "StateBreak",
    "波動狀態突破",
    "市場狀態",
    close,
    term("Donchian", "upper", params={"n": 14}, lag=1),
    "擴張不代表延續",
    other=term("SMA", params={"n": 10}),
    filters=regime_filter(test(regime_term("expand"), "eq", 1)),
)
