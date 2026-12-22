import csv
import gzip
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
from packages.strategy.evaluate import evaluate
from packages.strategy.schema import identity

from .store import connect
from .transfers import midnight


class Cancelled(Exception):
    pass


def snapshot(db, s):
    if s.source.startswith("eq-"):
        from packages.equity.store import freeze

        try:
            return freeze(db, s, midnight(s.start), midnight(s.end) + 86400)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e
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


def compute(root, s, snap, progress, sink=None):
    step = STEPS[s.frame]
    small = STEPS[snap["base"]]
    progress(2)
    from packages.equity.store import read

    data = (
        read(root, snap["equity"], end=snap["cutoff"])
        if "equity" in snap
        else resample(load(root, snap["parts"], small), small, step)
    )
    data = data.loc[
        (data.index + step <= snap.get("cutoff", time.time()))
        & (data.index < midnight(s.end) + 86400)
    ]
    progress(10)
    mask = data.index >= midnight(s.start)
    if not mask.any():
        raise ValueError("沒有已收盤行情")
    if s.program:
        ref = None
        if "reference" in snap:
            r = snap["reference"]
            interval = STEPS[r["base"]]
            ref = (
                read(root, r["equity"], end=r["cutoff"])
                if "equity" in r
                else resample(load(root, r["parts"], interval), interval, step)
            )
            ref = ref.loc[ref.index + step <= r["cutoff"]]
        signals, explain = evaluate(data, s, ref, sink)
        decisions = signals[mask]
    else:
        decisions = targets(data, s)[mask]
    data = data.loc[mask]
    progress(20)
    result = simulate(data, decisions, s, lambda p: progress(20 + int(53 * p)))
    if s.program:
        explain(result, data.index[0])
        result.update(identity(s))
        if any(t.key == "PA" for t in s.program.terms()):
            from packages.price_action.registry import VERSION as PA_VERSION

            result["priceActionVersion"] = PA_VERSION
    ledger = result.pop("ledger")
    baseline = s.model_copy(
        update=dict(
            strategy="Hold",
            program=None,
            revision=None,
            reference=None,
            stop=0,
            take=0,
            order="market",
            size=100,
            engine="vector",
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
        strategyVersion=str(s.revision or result["strategyHash"])
        if s.program
        else "1.0",
        formulaVersion=VERSION,
        hash=hashlib.sha256(json.dumps(snap, sort_keys=True).encode()).hexdigest(),
        first=int(data.index[0]),
        last=int(data.index[-1]),
        count=len(data),
    )
    if "equity" in snap:
        from packages.equity.rules import CURRENCY

        meta = snap["equity"]
        result.update(
            coverageWarning=False,
            engineVersion="0.8.0",
            instrument=dict(
                market=meta["market"],
                symbol=s.symbol,
                source=s.source,
                calendar=meta["venue"],
                currency=CURRENCY[meta["market"]],
                leverage=1,
            ),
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
            folder = root / "runs" / str(job)
            folder.mkdir(parents=True, exist_ok=True)
            if s.program and any(t.key == "PA" for t in s.program.terms()):
                with gzip.open(
                    folder / "patterns.jsonl.gz", "wt", encoding="utf8", compresslevel=2
                ) as stream:

                    def save(row):
                        stream.write(
                            json.dumps(
                                row,
                                ensure_ascii=False,
                                allow_nan=False,
                                separators=(",", ":"),
                            )
                            + "\n"
                        )
                        if row["time"] // row["step"] % 512 == 0:
                            if not db.execute(
                                "SELECT 1 FROM runs WHERE id=? AND status='running'",
                                (job,),
                            ).fetchone():
                                raise Cancelled

                    result, ledger = compute(root, s, snap, progress, save)
            else:
                result, ledger = compute(root, s, snap, progress)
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
    def submit(s: Spec, tasks: BackgroundTasks, match: int | None = None):
        with connect(root) as db, db:
            db.execute("BEGIN")
            if s.revision:
                row = db.execute(
                    "SELECT spec FROM revisions WHERE id=?", (s.revision,)
                ).fetchone()
                if not row or Spec.model_validate_json(row[0]).program != s.program:
                    raise HTTPException(409, "策略已變更，請另存版本或清除版本標記")
            if match:
                first = read(match)
                exclude = {"program", "revision", "size", "take", "stop"}
                if (
                    not s.program
                    or first["status"] != "done"
                    or Spec.model_validate_json(first["spec"]).model_dump(
                        exclude=exclude
                    )
                    != s.model_dump(exclude=exclude)
                ):
                    raise HTTPException(409, "比較須使用相同商品、期間、成本及成交設定")
                snap = json.loads(first["snapshot"])
            else:
                snap = snapshot(db, s)
                if s.program and s.reference:
                    snap["reference"] = snapshot(
                        db, s.model_copy(update={"symbol": s.reference})
                    )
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
            "patterns.jsonl.gz",
            "fills.csv",
            "trades.csv",
        ],
    ):
        if read(job)["status"] != "done":
            raise HTTPException(409, "尚未完成")
        path = root / "runs" / str(job)
        if file == "patterns.jsonl.gz":
            if not (path / file).is_file():
                raise HTTPException(404, "沒有價格行為紀錄")
            return FileResponse(
                path / file, filename=file, media_type="application/gzip"
            )
        if file in ("report.json", "bars.json", "ledger.csv"):
            return FileResponse(path / file, filename=file)
        rows = json.loads((path / "report.json").read_text(encoding="utf8"))[
            file.split(".")[0]
        ]
        buf = io.StringIO()
        if rows:
            writer = csv.DictWriter(
                buf, fieldnames=list(dict.fromkeys(k for r in rows for k in r))
            )
            writer.writeheader()
            writer.writerows(rows)
        return Response(
            buf.getvalue(),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=" + file},
        )

    return router
