"""Read-only, closed-bar screening shared by FastAPI and the browser worker."""

import json

import pandas as pd

from packages.advanced.regime import META as REGIME
from packages.backtest.engine import simulate
from packages.backtest.model import Spec
from packages.data.quality import FIELDS, STEPS, clean
from packages.equity.registry import eligible
from packages.equity.rules import DAY, day, session
from packages.indicators.registry import REGISTRY
from packages.price_action.registry import META
from packages.scan_rules import evaluate_scan, prepare
from packages.strategy.schema import digest


def metadata():
    return [*REGISTRY.values(), META, REGIME]


def market_data(p, now):
    frame = p["frame"]
    market = p["market"]
    if not isinstance(p["rows"], list) or any(
        not isinstance(r, list | tuple) or len(r) < 6 for r in p["rows"]
    ):
        raise ValueError("行情格式異常")
    stock = market in ("TW", "US")
    if (not stock and market != "CRYPTO") or (stock and frame != "1d"):
        raise ValueError("不相容的市場或週期")
    if len(p["rows"]) > 5000:
        raise ValueError("每商品上限 5000 根")
    step = STEPS[frame]
    rows, qa = clean(p["rows"], frame, now=now + DAY if stock else now)
    if len(rows) + qa.get("unfinished", 0) != qa["input"]:
        raise ValueError("價格、時間或重複資料異常")
    if stock:
        times = []
        closed = []
        for row in rows:
            h = session(market, day(row[0]))
            if not h or row[-1] % 1:
                raise ValueError("休市日或股數異常")
            if h[1] + 1800 <= now:
                closed.append(row)
                times.append(h[1] + 1800)
        rows = closed
    else:
        times = [x[0] + step for x in rows]
    if len(rows) < 2:
        raise ValueError("資料不足兩根")
    data = pd.DataFrame(rows, columns=FIELDS).set_index("timestamp").astype(float)
    if stock:
        meta = p.get("eq") or dict(
            symbol=p["symbol"],
            market=market,
            asset=p.get("asset", "stock"),
            name=p["symbol"],
            events=[],
        )
        if (
            meta["market"] != market
            or meta["symbol"] != p["symbol"]
            or meta["asset"] not in ("stock", "ETF")
        ):
            raise ValueError("商品識別不相容")
        if eligible(meta):
            raise ValueError(eligible(meta))
        data.attrs["eq"] = meta
        halted = {e["ex"] for e in meta["events"] if e["kind"] == "halt"}
        for t in range(rows[0][0], rows[-1][0], DAY):
            if (
                t not in data.index
                and session(market, day(t))
                and str(day(t)) not in halted
            ):
                raise ValueError("交易日缺漏")
        stale = any(
            h and h[1] + 1800 <= now
            for h in (
                session(market, day(t)) for t in range(rows[-1][0] + DAY, now + 1, DAY)
            )
        )
    else:
        if qa["gaps"]:
            raise ValueError("K 線缺漏，未補值")
        stale = now >= times[-1] + step
    return data, times, stale


def scan(p):
    now = int(p["asof"])
    frame = p["frame"]
    data, times, stale = market_data(p, now)
    stock = "eq" in data.attrs
    source = p["source"]
    if stock != source.startswith("eq-"):
        raise ValueError("來源不相容")
    core, options = prepare(p["program"])
    spec = Spec(
        **(
            p.get("settings", {})
            | dict(
                frame=frame,
                symbol=p["symbol"],
                source=source,
                start=day(data.index[0]),
                end=day(data.index[-1]),
                strategy="Rules",
                engine="event",
                program=core,
            )
        )
    )
    reference = None
    if any(t.key in ("Correlation", "Beta") for t in spec.program.terms()):
        if stock or not spec.reference or not p.get("referenceRows"):
            raise ValueError("不相容，需另備同來源基準行情")
        reference, reference_times, _ = market_data(
            p | {"symbol": spec.reference, "rows": p["referenceRows"]}, now
        )
        if reference_times != times:
            raise ValueError("基準資料不足或交易時間無法對齊")
    patterns = {}
    outputs = {t.output for t in spec.program.terms() if t.key == "PA"}

    def track(row):
        for e in row["events"]:
            if e["kind"] in outputs:
                patterns[e["pattern_id"]] = dict(e, interval=row["step"])
        for key in row["invalidated"]:
            if key in patterns:
                patterns[key]["invalidated_at"] = (
                    row["time"] + row["step"]
                    if not stock
                    else times[data.index.get_loc(row["time"])]
                )

    signals, checks, ready, panels, proximity = evaluate_scan(
        data, spec, reference, options, track, p.get("proof", False)
    )
    matched = bool(signals[-1] == 1)
    prior = bool(signals[-2] == 1)
    status = (
        "過期"
        if stale
        else "資料不足"
        if not ready
        else "持續成立"
        if matched and prior
        else "新觸發"
        if matched
        else "已失效"
        if prior
        else "未符合"
    )
    events = sorted(patterns.values(), key=lambda x: x["confirmed_at"])
    for e in events:
        if not e["persistent"] and e["confirmed_at"] < times[-1]:
            if stock:
                e["invalidated_at"] = times[times.index(e["confirmed_at"]) + 1]
            elif e["confirmed_at"] + e["interval"] <= times[-1]:
                e["invalidated_at"] = e["confirmed_at"] + e["interval"]
    hits = [i for i, x in enumerate(signals) if x == 1]
    close = float(data.close.iloc[-1])
    previous_volume = float(data.volume.iloc[-2])
    pulse = None
    if len(data) >= 21:
        avg = float(data.close.iloc[-20:].mean())
        old = float(data.close.iloc[-21:-1].mean())
        pulse = "多頭" if close > avg > old else "空頭" if close < avg < old else "盤整"
    result = dict(
        pulse=pulse,
        proximity=None if stale else proximity,
        volumeChange=float(data.volume.iloc[-1]) / previous_volume - 1
        if previous_volume
        else None,
        status=status,
        confirmed=times[-1],
        trigger=times[hits[-1]] if hits else None,
        updated=now,
        price=close,
        change=close / float(data.close.iloc[-2]) - 1,
        value=checks[0]["left"],
        checks=checks,
        panels=panels,
        matched=matched,
        count=len(data),
        start=int(data.index[0]),
        end=int(data.index[-1]),
        hash=digest(
            [
                "scan-2",
                p["program"],
                spec.model_dump(mode="json"),
                data.reset_index().values.tolist(),
                p.get("version"),
                p.get("referenceRows"),
            ]
        ),
        events=events[-10:],
        hits=[int(data.index[i]) for i in hits[-100:]],
        turnover=close * float(data.volume.iloc[-1]),
    )
    if p.get("backtest"):
        if not ready:
            raise ValueError("資料不足，無法驗證")
        bt = simulate(data, signals, spec)
        result.update(
            stats=bt["stats"],
            equity=bt["ledger"].equity.tolist(),
            cash=spec.cash,
            program=p["program"],
        )
    return json.loads(json.dumps(result, allow_nan=False, default=float))


def respond(p):
    try:
        return scan(p)
    except (
        ValueError,
        KeyError,
        TypeError,
        IndexError,
        ArithmeticError,
        AttributeError,
    ) as exc:
        message = (str(exc) or "資料異常").splitlines()[0][:130]
        if hasattr(exc, "errors"):
            message = exc.errors()[0]["msg"][:130]
        return dict(
            status="資料不足"
            if not hasattr(exc, "errors")
            and any(x in message for x in ("不足", "缺漏", "異常"))
            else "不相容",
            reason=message,
        )
