from math import expm1, log, sqrt

import numpy as np


def ratio(a, b):
    return float(a / b) if b and np.isfinite(a / b) else None


def report(equity, position, close, fills, trades, initial, step, annual_sessions=None):
    curve = np.r_[initial, equity]
    dd = 1 - curve / np.maximum.accumulate(curve)
    r = np.diff(curve) / curve[:-1]
    year = annual_sessions or 365 * 86400 / step
    duration = np.arange(len(dd)) - np.maximum.accumulate(
        np.where(dd == 0, np.arange(len(dd)), 0)
    )
    total = curve[-1] / initial
    growth = log(total) * year / len(r) if total > 0 else None
    annual = (
        expm1(growth)
        if growth is not None and growth < 700 and len(r) * step >= 86400
        else None
    )
    sigma = float(r.std(ddof=1)) if len(r) > 1 else None
    pnl = [x["net"] for x in trades]
    wins = [x for x in pnl if x > 0]
    losses = [x for x in pnl if x < 0]
    win = ratio(sum(wins), len(wins))
    loss = ratio(sum(losses), len(losses))
    downside = np.sqrt(np.mean(np.minimum(r, 0) ** 2))
    return dict(
        total=float(total - 1),
        annual=annual,
        net=float(curve[-1] - initial),
        profit=sum(wins),
        loss=sum(losses),
        winRate=ratio(len(wins), len(pnl)),
        avgWin=win,
        avgLoss=loss,
        payoff=ratio(win, -loss) if win and loss else None,
        factor=ratio(sum(wins), -sum(losses)),
        expectancy=ratio(sum(pnl), len(pnl)),
        sharpe=ratio(r.mean() * sqrt(year), sigma),
        sortino=ratio(r.mean() * sqrt(year), downside),
        calmar=ratio(annual, dd.max()) if annual is not None else None,
        drawdown=float(dd.max()),
        duration=int(duration.max()) * step,
        volatility=sigma * sqrt(year) if sigma is not None else None,
        trades=len(pnl),
        holding=ratio(sum(x["seconds"] for x in trades), len(trades)),
        exposure=float(np.mean(position * close / equity)),
        timeInMarket=float(np.mean(position > 0)),
        turnover=sum(x["price"] * x["qty"] for x in fills) / float(equity.mean()),
        fees=sum(x["fee"] for x in fills),
        slippage=sum(x["slippage"] for x in fills),
        spread=sum(x["spread"] for x in fills),
    ), dd[1:]
