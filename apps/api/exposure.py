"""Conservative cross-timeframe exposure ledger in the workstation database."""


def record(db, symbol, a, b, kind, job=None):
    db.execute(
        "INSERT INTO exposures(symbol,a,b,kind,job) VALUES(?,?,?,?,?)",
        (symbol, a, b, kind, job),
    )
