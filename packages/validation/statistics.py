"""Non-annualized, zero-risk-free-rate statistics. Inputs are aligned net returns."""

from itertools import combinations
from math import log, sqrt
from statistics import NormalDist

import numpy as np

NORMAL = NormalDist()


def ratio(x):
    return np.mean(x, axis=0) / np.std(x, axis=0, ddof=1)


def cscv(matrix, blocks):
    x = np.asarray(matrix, dtype=float)
    if (
        x.ndim != 2
        or x.shape[1] < 2
        or blocks < 2
        or blocks % 2
        or blocks > 12
        or len(x) < blocks * 2
        or not np.isfinite(x).all()
    ):
        return dict(reason="需至少兩個同步策略、偶數區塊，每塊至少兩期")
    n = x.shape[1]
    length = len(x) // blocks
    a = x[: length * blocks].reshape(blocks, length, n)
    # Sufficient statistics on each contiguous block; centre to reduce cancellation.
    center = a.mean(axis=(0, 1))
    y = a - center
    sums = y.sum(axis=1)
    squares = (y * y).sum(axis=1)
    count = length * blocks // 2

    def sharpe(mask):
        m = sums[mask].sum(axis=0) / count
        v = (squares[mask].sum(axis=0) - count * m * m) / (count - 1)
        if np.any(v <= 1e-28):
            return None
        return (center + m) / np.sqrt(v)

    rows = []
    for train in combinations(range(blocks), blocks // 2):
        mask = np.zeros(blocks, dtype=bool)
        mask[list(train)] = True
        inside, outside = sharpe(mask), sharpe(~mask)
        if inside is None or outside is None:
            return dict(reason="對稱分割存在零波動策略，無法固定完整排名")
        j = int(inside.argmax())
        rank = float(
            (outside < outside[j]).sum() + ((outside == outside[j]).sum() + 1) / 2
        )
        rows.append(
            dict(
                blocks=list(train),
                column=j,
                rank=rank,
                logit=log(rank / (n + 1 - rank)),
                train=float(inside[j]),
                test=float(outside[j]),
            )
        )
    return dict(
        pbo=float(np.mean([r["logit"] <= 0 for r in rows])),
        splits=rows,
        trim=len(x) % blocks,
        decay=float(np.mean([r["train"] - r["test"] for r in rows])),
    )


def psr(series, hurdle=0.0):
    x = np.asarray(series, float)
    if len(x) < 4 or not np.isfinite(x).all() or x.std() < 1e-14:
        return dict(reason="樣本不足或報酬為常數")
    z = (x - x.mean()) / x.std()
    skew, kurt, sr = float(np.mean(z**3)), float(np.mean(z**4)), float(ratio(x))
    var = (1 - skew * sr + (kurt - 1) * sr**2 / 4) / (len(x) - 1)
    if var <= 0:
        return dict(reason="夏普估計變異無效")
    return dict(
        n=len(x),
        sr=sr,
        skew=skew,
        kurtosis=kurt,
        se=sqrt(var),
        psr=NORMAL.cdf((sr - hurdle) / sqrt(var)),
    )


def deflate(matrix, chosen):
    x = np.asarray(matrix, float)
    if (
        x.ndim != 2
        or x.shape[1] < 2
        or len(x) < 4
        or not np.isfinite(x).all()
        or np.any(x.std(axis=0) < 1e-14)
    ):
        return dict(reason="缺少足夠非常數同步試驗")
    base = psr(x[:, chosen])
    if "reason" in base:
        return base
    n = x.shape[1]
    corr = np.corrcoef(x, rowvar=False)
    rho = float(np.mean(corr[np.triu_indices(n, 1)]))
    effective = 1 + (n - 1) * (1 - min(1, max(0, rho)))
    dispersion = float(np.std(ratio(x), ddof=1))
    if dispersion < 1e-14 or effective <= 1.000001:
        return base | dict(
            reason="策略完全相依或夏普無離散度", rho=rho, effective=effective
        )

    def entry(k):
        q = NORMAL.inv_cdf
        hurdle = dispersion * (
            (1 - np.euler_gamma) * q(1 - 1 / k) + np.euler_gamma * q(1 - 1 / (k * np.e))
        )
        return dict(
            trials=k,
            hurdle=float(hurdle),
            dsr=NORMAL.cdf((base["sr"] - hurdle) / base["se"]),
        )

    # Expected maximum approximation is ill-conditioned near one independent draw.
    k = max(2, int(np.ceil(effective)))
    return (
        base
        | entry(k)
        | dict(
            rho=rho,
            effective=effective,
            dispersion=dispersion,
            sensitivity=[entry(i) for i in sorted({2, max(2, k // 2), k, n})],
        )
    )


def bootstrap(series, block, draws, seed):
    x = np.asarray(series, float)
    n = len(x)
    if (
        block < 1
        or n < max(4, 2 * block)
        or not np.isfinite(x).all()
        or x.std() < 1e-14
        or np.any(x <= -1)
    ):
        return dict(reason="需兩個以上完整區塊及有效變動報酬", n=n)
    rng = np.random.default_rng(seed)
    total = []
    dd = []
    for _ in range(draws):
        start = rng.integers(0, n, size=(n + block - 1) // block)
        ix = ((start[:, None] + np.arange(block)) % n).ravel()[:n]
        curve = np.r_[1, np.cumprod(1 + x[ix])]
        total.append(float(curve[-1] - 1))
        dd.append(float(np.max(1 - curve / np.maximum.accumulate(curve))))
    losses = [v for v in total if v < 0]

    def dist(values):
        return dict(
            values=values,
            quantiles=np.quantile(values, [0.025, 0.05, 0.5, 0.95, 0.975]).tolist()
            if values
            else None,
        )

    return dict(
        seed=seed,
        n=n,
        block=block,
        draws=draws,
        returns=dist(total),
        drawdown=dist(dd),
        loss=dist(losses),
        lossRate=len(losses) / draws,
    )
