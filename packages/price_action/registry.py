from pydantic import BaseModel, Field

VERSION = "1.0.0"


class Settings(BaseModel, extra="forbid", strict=True, allow_inf_nan=False):
    swing: int = Field(3, ge=1, le=30)
    bp: float = Field(3.0, ge=0, le=500)
    atr: float = Field(0.2, ge=0, le=5)
    life: int = Field(100, ge=12, le=500)
    wait: int = Field(8, ge=1, le=60)
    fit: float = Field(0.65, ge=0.01, le=3)
    wick: float = Field(0.6, ge=0.5, le=0.95)
    factor: float = Field(1.3, ge=1.01, le=5)


GROUPS = {
    "轉折": "SwingHigh SwingLow HH HL LH LL",
    "結構": "Uptrend Downtrend BOSUp BOSDown CHoCHUp CHoCHDown ContinueUp ContinueDown InvalidUp InvalidDown",
    "區域": "Support Resistance Range",
    "突破": "BreakUp BreakDown FalseUp FalseDown RetestUp RetestDown FlipSupport FlipResistance",
    "通道": "UpChannel DownChannel FlatChannel ChannelUp ChannelDown",
    "楔形": "RisingWedge FallingWedge Converging Expanding WedgeUp WedgeDown",
    "衰竭": "WeakUp WeakDown BullDivergence BearDivergence",
    "波量": "Compression Expansion VolumeSurge VolumeDry",
    "K 棒": "LongUpper LongLower BullEngulf BearEngulf Doji BullPin BearPin",
}
REGISTRY = {k: group for group, names in GROUPS.items() for k in names.split()}
FIELDS = "trend support resistance supportDistance resistanceDistance rangeWidth duration upper lower slopeHigh slopeLow distanceHigh distanceLow convergence touches error position channel wedge impulse retracement slope volatility volumeRatio atr14".split()
META = dict(
    key="PA",
    name="價格行為與市場結構",
    category="價格行為",
    outputs=[*REGISTRY, *FIELDS],
    version=VERSION,
    inputs="open high low close volume".split(),
    formula="已確認結構與事件",
    unit="依輸出",
    warmup=1,
    overlay=False,
    params={
        k: dict(
            default=v["default"],
            min=v["minimum"],
            max=v["maximum"],
            integer=v["type"] == "integer",
        )
        for k, v in Settings.model_json_schema()["properties"].items()
    },
)
