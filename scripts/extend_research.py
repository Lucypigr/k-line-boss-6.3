"""Verified monthly spot archives, resumable through the normal catalog."""

import os
from pathlib import Path

from apps.api.store import connect, migrate
from apps.api.transfers import Download, download, submit


def run(root):
    migrate(root)
    for frame, start, end in [
        ("1h", "2024-01-01", "2025-12-31"),
        ("1d", "2024-01-01", "2025-12-31"),
        ("1m", "2024-01-01", "2024-02-29"),
    ]:
        for symbol in ["BTCUSDT", "ETHUSDT"]:
            s = Download(symbol=symbol, frame=frame, start=start, end=end)
            j = submit(root, s)
            download(root, j, s)
            with connect(root) as db:
                print(
                    symbol,
                    frame,
                    tuple(
                        db.execute(
                            "select status,progress,total,skipped,error from transfers where id=?",
                            (j,),
                        ).fetchone()
                    ),
                    flush=True,
                )


if __name__ == "__main__":
    run(Path(os.getenv("QUANTLAB_HOME", "local")))
