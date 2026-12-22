"""Research signals only. No synthetic second leg, no portfolio accounting."""

import warnings

import numpy as np
import pandas as pd


def number(x):
    return float(x) if pd.notna(x) and np.isfinite(x) else None


def records(frame):
    return (
        frame.replace([np.inf, -np.inf], np.nan)
        .astype(object)
        .where(np.isfinite(frame), None)
        .to_dict("records")
    )


def cointegration(prices):
    if len(prices) < 60 or (prices.nunique() < 3).any():
        return dict(reason="不足 60 個共同時點或常數序列")
    from statsmodels.tsa.stattools import coint

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            t, p, critical = coint(
                prices.iloc[:, 0], prices.iloc[:, 1], trend="c", maxlag=2, autolag=None
            )
        if np.isfinite([t, p, *critical]).all():
            return dict(
                t=float(t), p=float(p), critical=float(critical[1]), n=len(prices)
            )
    except (Warning, ValueError, np.linalg.LinAlgError):
        pass
    return dict(reason="共線或數值退化")


def pair(prices, n):
    joined = prices.iloc[:, :2].dropna()
    if len(joined) < n + 1:
        return dict(reason="共同收盤樣本不足")
    a, b = (joined[k] for k in joined)
    r, s = a.pct_change(fill_method=None), b.pct_change(fill_method=None)
    beta = r.rolling(n).cov(s) / s.rolling(n).var().replace(0, np.nan)
    corr = r.rolling(n).corr(s).clip(-1, 1)
    spread = np.log(a / b)
    residual = r - beta.shift() * s

    def z(x):
        return (x - x.rolling(n).mean().shift()) / x.rolling(n).std().shift().replace(
            0, np.nan
        )

    x, y = z(spread), z(residual)
    lost = (corr.abs() < 0.3) & (corr.abs().shift() >= 0.3)
    frame = pd.DataFrame(
        dict(
            time=joined.index,
            spread=spread,
            residual=residual,
            z=x,
            beta=beta,
            rz=y,
            corr=corr,
            lost=lost.astype(int),
            pair=-np.sign(x).where(x.abs() >= 2, 0).where(x.notna()),
            hedge=-np.sign(y).where(y.abs() >= 2, 0).where(y.notna()),
        )
    )
    return dict(
        rows=records(frame),
        breaks=int(lost.sum()),
        test=cointegration(np.log(joined)),
        n=len(joined),
    )


def pit(index, events):
    frame = pd.DataFrame(index=index, columns=["book", "quality", "event"], dtype=float)
    for e in sorted(events, key=lambda x: x["at"]):
        i = index.searchsorted(e["at"])
        if i >= len(index):
            continue
        frame.iloc[i:, 0] = e["book"]
        frame.iloc[i:, 1] = e["quality"]
        if e["at"] >= index[0]:
            frame.iloc[i, 2] = 1
    return frame


def matrix(x):
    return dict(
        names=list(x.columns),
        values=[[number(y) for y in row] for row in x.corr(min_periods=3).values],
    )


def factors(frames, events, n):
    close = pd.DataFrame({k: v.close for k, v in frames.items()}).sort_index()
    volume = pd.DataFrame({k: v.volume for k, v in frames.items()}).reindex(close.index)
    raw = pd.DataFrame({k: v.raw for k, v in frames.items()}).reindex(close.index)
    ret = close.pct_change(fill_method=None)
    mom = close.pct_change(n, fill_method=None)
    strength = mom.sub(mom.mean(axis=1), axis=0).where(mom.count(axis=1) >= 2, axis=0)
    value = close * np.nan
    quality = close * np.nan
    releases = []
    for k, items in events.items():
        idx = frames[k].index
        data = pit(idx, items)
        value[k] = data.book / frames[k].raw
        quality[k] = data.quality
        for t in data.index[data.event == 1]:
            releases.append(dict(symbol=k, time=int(t), signal=number(mom.at[t, k])))
    signals = dict(
        momentum=mom,
        strength=strength,
        value=value,
        quality=quality,
        lowVol=-ret.rolling(n).std(),
        volume=volume / volume.rolling(n).mean().replace(0, np.nan) - 1,
        liquidity=np.log1p(
            (raw * pd.DataFrame({k: v.shares for k, v in frames.items()}))
            .rolling(n)
            .mean()
        ),
    )
    common = close.dropna().index
    if not len(common):
        return dict(reason="無共同可用時間")
    end = common[-1]
    summary = []
    history = {}
    for key, x in signals.items():
        x = x.loc[:end].replace([np.inf, -np.inf], np.nan)
        rank = x.rank(axis=1, ascending=False, method="average")
        std = x.sub(x.mean(axis=1), axis=0).div(
            x.std(axis=1).replace(0, np.nan), axis=0
        )
        ic = pd.Series(dtype=float)
        if len(close.columns) >= 3:
            # Realized labels are only used after the next close, never by signal construction.
            future = ret.loc[:end].shift(-1)
            a = x.where(future.notna()).rank(axis=1)
            b = future.where(x.notna()).rank(axis=1)

            def center(v):
                return v.sub(v.mean(axis=1), axis=0)

            u, v = center(a), center(b)
            den = np.sqrt((u * u).sum(axis=1) * (v * v).sum(axis=1))
            ic = (
                ((u * v).sum(axis=1) / den.replace(0, np.nan))
                .where(a.count(axis=1) >= 3)
                .dropna()
            )
        summary.append(
            dict(
                key=key,
                ic=number(ic.mean()),
                n=len(ic),
                rows=[
                    dict(
                        symbol=k,
                        value=number(x.at[end, k]),
                        rank=number(rank.at[end, k]),
                        z=number(std.at[end, k]),
                    )
                    for k in close
                ],
            )
        )
        history[key] = std.stack()
    usable = mom.loc[:end].count(axis=1) >= 2

    signals_at = []
    hits = {}
    for rule, values, mask in [
        ("relative", strength, strength.gt(0).mul(usable, axis=0)),
        ("leaders", mom, (mom.rank(axis=1, ascending=False) == 1).mul(usable, axis=0)),
        ("fundamentals", value, (value > 0.1) & (quality > 0.1)),
    ]:
        selected = values.loc[:end].where(mask.loc[:end]).stack()
        hits[rule] = len(selected)
        signals_at.extend(
            dict(symbol=k, time=int(t), rule=rule, value=float(v))
            for (t, k), v in selected.items()
        )
    positive = [x for x in releases if x["time"] <= end and (x["signal"] or 0) > 0]
    hits["events"] = len(positive)
    signals_at.extend(
        dict(symbol=x["symbol"], time=x["time"], rule="events", value=x["signal"])
        for x in positive
    )
    return dict(
        time=int(end),
        summary=summary,
        correlations=matrix(pd.DataFrame(history)),
        hits=hits,
        signals=sorted(signals_at, key=lambda x: x["time"]),
        releases=releases,
    )


DEFINITIONS = [
    ("StateTrend", "趨勢市場狀態過濾", "強升且 EMA10 > EMA30，反向離場", "單商品"),
    ("StateRange", "震盪市場均值回歸", "盤整 RSI ≤ 35，≥ 55 離場", "單商品"),
    (
        "StateBreak",
        "波動狀態突破",
        "波動擴張突破前 14 根上緣，收低於或等於 SMA10 離場",
        "單商品",
    ),
    ("relative", "相對強度", "N 期報酬高於同期集合均值", "兩檔以上"),
    ("leaders", "跨商品動能排名", "N 期動能排名第一，並列不選", "多資產帳本"),
    ("pair", "配對價差均值回歸", "對數價比偏離過去 N 期均值 ±2σ 時反向", "雙腿與放空"),
    (
        "hedge",
        "Rolling Beta 殘差策略",
        "以前一期 Beta 計算殘差，偏離 ±2σ 時反向",
        "雙腿與放空",
    ),
    ("fundamentals", "價值與品質", "已公開 B/P > 0.1 且年化 ROE > 10%", "已公開財報"),
    ("activeBuy", "主動成交量失衡", "分鐘主動淨成交占比超出 ±30%", "ETHUSDT 逐筆"),
    ("crowded", "Funding Rate 研究", "已結算費率 > 3 bp", "永續合約模型"),
    (
        "leverageWatch",
        "Open Interest 與期現價差",
        "OI 上升且同期永續溢價 > 5 bp",
        "期現雙腿模型",
    ),
    ("events", "事件驅動", "申報公開後首根確認收盤且 N 期動能為正", "公開事件"),
]
