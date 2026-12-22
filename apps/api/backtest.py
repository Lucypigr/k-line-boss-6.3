import csv
import hashlib
import io
import json
import logging
import sqlite3
import time
from typing import Literal

import numpy as np
from fastapi import APIRouter, BackgroundTasks, HTTPException, Response
from fastapi.responses import FileResponse

from packages.backtest.engine import simulate
from packages.backtest.model import Spec, targets
from packages.data.catalog import current
from packages.data.quality import STEPS
from packages.indicators.pipeline import load, resample
from packages.indicators.registry import VERSION

from .store import connect
from .transfers import midnight


class Cancelled(Exception):
    pass


def snapshot(db, s):
    step = STEPS[s.frame]
    for name, small in reversed(STEPS.items()):
        if small > step or step % small:
            continue
        rows = current(db, s.symbol, name, s.source, 0, midnight(s.end) + 86400)
        if rows and rows[-1]["last"] >= midnight(s.start):
            return dict(
                base=name,
                cutoff=min(int(time.time()) // step * step, midnight(s.end) + 86400),
                parts=[
                    dict(id=r["id"], digest=r["digest"], raw=r["raw"]) for r in rows
                ],
            )
    raise HTTPException(404, "找不到期間內的資料")


def compute(root, s, snap, progress):
    step = STEPS[s.frame]
    small = STEPS[snap["base"]]
    progress(2)
    data = resample(load(root, snap["parts"], small), small, step)
    data = data.loc[
        (data.index + step <= snap.get("cutoff", time.time()))
        & (data.index < midnight(s.end) + 86400)
    ]
    progress(10)
    mask = data.index >= midnight(s.start)
    if not mask.any():
        raise ValueError("沒有已收盤行情")
    decisions = targets(data, s)[mask]
    data = data.loc[mask]
    progress(20)
    result = simulate(data, decisions, s, lambda p: progress(20 + int(53 * p)))
    ledger = result.pop("ledger")
    baseline = s.model_copy(
        update=dict(
            strategy="Hold", stop=0, take=0, order="market", size=100, engine="vector"
        )
    )
    base = simulate(
        data,
        np.ones(len(data), dtype=int),
        baseline,
        lambda p: progress(74 + int(16 * p)),
    )
    ledger["hold"] = base.pop("ledger").equity
    ledger["benchmark"] = ledger.hold if s.benchmark == "Hold" else s.cash
    result.update(
        benchmark=base,
        benchmarkSpec=baseline.model_dump(mode="json"),
        instrument=dict(
            market="spot",
            symbol=s.symbol,
            source=s.source,
            calendar="UTC-24x7",
            leverage=1,
        ),
        coverageWarning=(
            data.index[0] != midnight(s.start)
            or data.index[-1] + step != midnight(s.end) + 86400
        ).item(),
        spec=s.model_dump(mode="json"),
        manifest=snap,
        engineVersion="0.3.0",
        strategyVersion="1.0",
        formulaVersion=VERSION,
        hash=hashlib.sha256(json.dumps(snap, sort_keys=True).encode()).hexdigest(),
        first=int(data.index[0]),
        last=int(data.index[-1]),
        count=len(data),
    )
    progress(93)
    return result, ledger


def work(root, job, s, snap):
    with connect(root) as db:

        def status(state, error=None):
            with db:
                db.execute(
                    "UPDATE runs SET status=?,error=? WHERE id=?", (state, error, job)
                )

        last = -1

        def progress(p):
            nonlocal last
            if p == last:
                return
            last = p
            with db:
                if not db.execute(
                    "UPDATE runs SET progress=? WHERE id=? AND status='running'",
                    (p, job),
                ).rowcount:
                    raise Cancelled

        try:
            result, ledger = compute(root, s, snap, progress)
            folder = root / "runs" / str(job)
            folder.mkdir(parents=True, exist_ok=True)
            (folder / "report.json").write_text(
                json.dumps(result, allow_nan=False), encoding="utf8"
            )
            progress(95)
            ledger.to_csv(folder / "ledger.csv", index=False)
            progress(98)
            (folder / "bars.json").write_text(
                ledger.to_json(orient="records", double_precision=15), encoding="utf8"
            )
            with db:
                if not db.execute(
                    "UPDATE runs SET progress=100,status='done' WHERE id=? AND status='running'",
                    (job,),
                ).rowcount:
                    raise Cancelled
        except Cancelled:
            status("cancelled")
        except ValueError as exc:
            status("failed", str(exc))
        except Exception:  # noqa: BLE001
            logging.exception("backtest failed")
            status("failed", "計算失敗，請檢查資料與儲存空間")


def backtest_router(root):
    router = APIRouter(prefix="/api/backtests")

    def read(job):
        with connect(root) as db:
            row = db.execute("SELECT * FROM runs WHERE id=?", (job,)).fetchone()
        if not row:
            raise HTTPException(404, "找不到任務")
        return row

    def start(s, snap, tasks):
        try:
            with connect(root) as db, db:
                job = db.execute(
                    "INSERT INTO runs(spec,snapshot,status) VALUES(?,?,'running')",
                    (s.model_dump_json(), json.dumps(snap)),
                ).lastrowid
        except sqlite3.IntegrityError:
            raise HTTPException(409, "已有回測執行中") from None
        tasks.add_task(work, root, job, s, snap)
        return {"id": job}

    @router.post("", status_code=202)
    def submit(s: Spec, tasks: BackgroundTasks):
        with connect(root) as db, db:
            db.execute("BEGIN")
            snap = snapshot(db, s)
        return start(s, snap, tasks)

    @router.post("/{job}/repeat", status_code=202)
    def repeat(job: int, tasks: BackgroundTasks):
        row = read(job)
        return start(
            Spec.model_validate_json(row["spec"]), json.loads(row["snapshot"]), tasks
        )

    @router.get("")
    def history():
        with connect(root) as db:
            return [
                dict(r) | dict(spec=json.loads(r["spec"]))
                for r in db.execute(
                    "SELECT id,spec,status,progress,error,created FROM runs ORDER BY id DESC"
                )
            ]

    @router.post("/{job}/cancel")
    def cancel(job: int):
        with connect(root) as db, db:
            if not db.execute(
                "UPDATE runs SET status='cancelling' WHERE id=? AND status='running'",
                (job,),
            ).rowcount:
                raise HTTPException(409, "任務已結束")
        return {"id": job}

    @router.get("/{job}/{file}")
    def export(
        job: int,
        file: Literal[
            "report.json",
            "bars.json",
            "ledger.csv",
            "orders.csv",
            "fills.csv",
            "trades.csv",
        ],
    ):
        if read(job)["status"] != "done":
            raise HTTPException(409, "尚未完成")
        path = root / "runs" / str(job)
        if file in ("report.json", "bars.json", "ledger.csv"):
            return FileResponse(path / file, filename=file)
        rows = json.loads((path / "report.json").read_text(encoding="utf8"))[
            file.split(".")[0]
        ]
        buf = io.StringIO()
        if rows:
            writer = csv.DictWriter(buf, fieldnames=rows[0])
            writer.writeheader()
            writer.writerows(rows)
        return Response(
            buf.getvalue(),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=" + file},
        )

    return router
