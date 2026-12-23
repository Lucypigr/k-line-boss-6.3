"""Persistent experiment registry. A single coordinator owns the local worker pool."""

import csv
import io
import json
import multiprocessing as mp
import os
import shutil
import threading
import time
from pathlib import Path

import psutil
from fastapi import APIRouter, HTTPException, Response

from packages.backtest.model import Spec
from packages.data.catalog import current
from packages.data.quality import STEPS
from packages.indicators.registry import VERSION as FORMULAS
from packages.price_action.registry import VERSION as ACTION
from packages.research.space import (
    RISK,
    Plan,
    Search,
    build,
    fingerprint,
    paths,
    validate_axes,
)
from packages.research.worker import stamp, worker
from packages.strategy.registry import REGISTRY
from packages.strategy.schema import digest

from .store import connect

VERSION = json.loads(
    (Path(__file__).resolve().parents[2] / "package.json").read_text()
)["version"]
VERSIONS = dict(
    platform=VERSION,
    engine="0.3.0",
    dsl="1",
    features=FORMULAS,
    action=ACTION,
    search="1",
)
DDL = """
CREATE TABLE IF NOT EXISTS guided(experiment INTEGER PRIMARY KEY, protocol TEXT NOT NULL, evidence INTEGER, error TEXT);
CREATE TABLE IF NOT EXISTS experiments(
 id INTEGER PRIMARY KEY, parent INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP,
 status TEXT, phase TEXT DEFAULT 'screen', plan TEXT,bases TEXT,snapshots TEXT,
 versions TEXT,elapsed REAL DEFAULT 0,peak INTEGER DEFAULT 0,bytes INTEGER DEFAULT 0,
 reason TEXT DEFAULT '',requested INTEGER, progress INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS trials(
 experiment INTEGER,seq INTEGER,draw TEXT,spec TEXT,fingerprint TEXT,status TEXT,
 reason TEXT DEFAULT '',screen TEXT,confirmation TEXT,score REAL,rank INTEGER,
 seconds REAL DEFAULT 0,cpu REAL DEFAULT 0,hits INTEGER DEFAULT 0,misses INTEGER DEFAULT 0,
 PRIMARY KEY(experiment,seq));
CREATE INDEX IF NOT EXISTS research_score ON trials(experiment,score);
"""


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def setup(root):
    with connect(root) as db, db:
        db.executescript(DDL)
        db.execute(
            "UPDATE experiments SET status='queued',reason='中斷後恢復' WHERE status='running'"
        )


def snapshot(db, plan, m):
    a, b, c, d = (
        stamp(plan.start),
        stamp(plan.validation),
        stamp(plan.holdout),
        stamp(plan.end) + 86400,
    )
    if d > time.time():
        return {"error": "保留期尚未收盤"}
    if m.source.startswith("eq-"):
        from packages.equity.store import freeze

        try:
            snap = freeze(db, m, a, d)
            if m.reference:
                snap["reference"] = freeze(
                    db, m.model_copy(update=dict(symbol=m.reference)), a, d
                )
            for phase, left, right in [
                ("train", a, b),
                ("validation", b, c),
                ("holdout", c, d),
            ]:
                if sum(left <= int(t) < right for t in snap["equity"]["days"]) < 2:
                    raise ValueError("分段交易日不足")
                snap[phase] = dict(
                    version=digest(
                        [
                            snap["equity"]["hash"],
                            snap.get("reference"),
                            left,
                            right,
                            phase,
                        ]
                    )
                )
            return snap
        except ValueError as e:
            return {"error": str(e)}
    symbols = [m.symbol] + ([m.reference] if m.reference else [])
    for name, interval in reversed(STEPS.items()):
        if STEPS[m.frame] % interval:
            continue
        snap = dict(base=name)
        for phase, start, end in [
            ("train", a, b),
            ("validation", b, c),
            ("holdout", c, d),
        ]:
            parts = {}
            for sym in symbols:
                rows = current(db, sym, name, m.source, start, end)
                if len(rows) != (end - start) // 86400 or any(
                    r["day"] != start + 86400 * i or r["rows"] != 86400 // interval
                    for i, r in enumerate(rows)
                ):
                    break
                parts[sym] = [
                    dict(id=r["id"], digest=r["digest"], raw=r["raw"]) for r in rows
                ]
            if len(parts) != len(symbols):
                break
            parts["version"] = digest(
                [
                    m.model_dump(),
                    name,
                    phase,
                    start,
                    end,
                    parts,
                    snap.get("train", {}).get("version"),
                    VERSIONS,
                ]
            )
            snap[phase] = parts
        if "holdout" in snap:
            return snap
    return {"error": "訓練、初驗或保留區間缺少完整 UTC 日資料"}


def resolve(db, key):
    if key in REGISTRY:
        return dict(program=REGISTRY[key]["program"], settings={}, revision=None)
    if key.startswith("v") and key[1:].isdigit() and len(key) < 19:
        row = db.execute(
            "SELECT spec FROM revisions WHERE id=?", (int(key[1:]),)
        ).fetchone()
        if row:
            spec = Spec.model_validate_json(row[0]).model_dump(mode="json")
            return dict(
                program=spec["program"],
                settings={k: spec[k] for k in RISK},
                revision=int(key[1:]),
            )
    raise ValueError("找不到策略版本")


def compatible(versions):
    return (
        versions == VERSIONS
        or versions == (VERSIONS | dict(platform="0.9.0"))
        or versions == (VERSIONS | dict(platform="0.8.0"))
        or versions == (VERSIONS | dict(platform="0.7.0"))
        or versions == (VERSIONS | dict(platform="0.6.0"))
    )


def create(root, plan, repeat=False, *, protocol=None):
    with connect(root) as db, db:
        db.execute("BEGIN IMMEDIATE")
        old = (
            db.execute(
                "SELECT * FROM experiments WHERE id=?", (plan.parent,)
            ).fetchone()
            if plan.parent
            else None
        )
        if plan.parent and not old:
            raise ValueError("找不到父實驗")
        if repeat:
            if not old or not compatible(json.loads(old["versions"])):
                raise ValueError("版本不同，請由原程式重跑")
            bases, snaps = json.loads(old["bases"]), json.loads(old["snapshots"])
        else:
            bases = {k: resolve(db, k) for k in plan.strategies}
            validate_axes(plan, bases)
            snaps = [snapshot(db, plan, m) for m in plan.markets]
        size = sum(
            len(x.encode()) for x in [plan.model_dump_json(), dump(bases), dump(snaps)]
        )
        if size > plan.disk * 1024**2:
            raise ValueError("快照超出儲存預算")
        if protocol and "error" in snaps[0]:
            raise ValueError(snaps[0]["error"] + "，請到市場中心補齊或縮短期間")
        job = db.execute(
            "INSERT INTO experiments(parent,status,plan,bases,snapshots,versions,requested,bytes) VALUES(?,'queued',?,?,?,?,?,?)",
            (
                plan.parent,
                plan.model_dump_json(),
                dump(bases),
                dump(snaps),
                dump(VERSIONS),
                plan.trials,
                size,
            ),
        ).lastrowid
        if protocol:
            db.execute(
                "INSERT INTO guided(experiment,protocol) VALUES(?,?)",
                (job, dump(protocol)),
            )
        return job


class Halt(Exception):
    pass


class Manager:
    def __init__(self, root):
        self.root = root
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self.loop, daemon=True)

    def loop(self):
        from .guided import advance

        while not self.stop.wait(0.15):
            with connect(self.root) as db:
                advance(self.root, db)
                with db:
                    row = db.execute(
                        "SELECT * FROM experiments WHERE status='queued' ORDER BY id LIMIT 1"
                    ).fetchone()
                    if not row:
                        continue
                    job = row["id"]
                    if not db.execute(
                        "UPDATE experiments SET status='running' WHERE id=? AND status='queued'",
                        (job,),
                    ).rowcount:
                        continue
                try:
                    self.run(db, row)
                except Exception as exc:  # noqa: BLE001
                    with db:
                        db.execute(
                            "UPDATE experiments SET status='failed',reason=? WHERE id=? AND status='running'",
                            (type(exc).__name__, job),
                        )
                        db.execute(
                            "UPDATE trials SET status='failed',reason='工作程序異常' WHERE experiment=? AND status IN ('pending','verifying')",
                            (job,),
                        )

    def run(self, db, row):
        job = row["id"]
        plan = Plan.model_validate_json(row["plan"])
        search = Search(plan)
        history = []
        seen = set()
        bases = json.loads(row["bases"])
        snaps = json.loads(row["snapshots"])
        for m in snaps:
            m.pop("holdout", None)
        for t in db.execute(
            "SELECT draw,score,fingerprint FROM trials WHERE experiment=? ORDER BY seq",
            (job,),
        ):
            draw = json.loads(t["draw"])
            del search.remaining[tuple(draw["index"])]
            history.append((draw, t["score"]))
            if t["fingerprint"]:
                seen.add(t["fingerprint"])
        start = time.monotonic()
        peak = row["peak"]
        used = row["bytes"]
        last = 0
        pool = []
        phase = row["phase"]

        def elapsed():
            return row["elapsed"] + time.monotonic() - start

        def check():
            nonlocal peak, last
            state = db.execute(
                "SELECT status FROM experiments WHERE id=?", (job,)
            ).fetchone()[0]
            if state != "running":
                raise Halt(state)
            if self.stop.is_set():
                raise Halt("queued")
            if elapsed() >= plan.seconds:
                raise Halt("時間上限")
            if (
                used > plan.disk * 1024**2
                or shutil.disk_usage(self.root).free < 64 * 1024**2
            ):
                raise Halt("磁碟限制")
            rss = 0
            for proc, _, monitor in pool:
                if not proc.is_alive():
                    raise Halt("工作程序中斷")
                rss += monitor.memory_info().rss
            peak = max(peak, rss)
            if peak > plan.ram * 1024**2:
                raise Halt("記憶體上限")
            if elapsed() - last > 0.5:
                with db:
                    db.execute(
                        "UPDATE experiments SET elapsed=?,peak=?,bytes=? WHERE id=?",
                        (elapsed(), peak, used, job),
                    )
                last = elapsed()

        def guard():
            # Serialize the state check with the write, including pause/cancel races.
            db.execute("BEGIN IMMEDIATE")
            state = db.execute(
                "SELECT status FROM experiments WHERE id=?", (job,)
            ).fetchone()[0]
            if state != "running":
                raise Halt(state)

        def assign():
            nonlocal used
            draws = search.ask(history, min(8, plan.trials - len(history)))
            with db:
                guard()
                for draw in draws:
                    reason = ""
                    fp = spec = None
                    try:
                        s = build(plan, bases[draw["family"]], draw)
                        fp = fingerprint(s)
                        if fp in seen:
                            reason = "重複組合"
                        else:
                            seen.add(fp)
                            spec = s.model_dump_json()
                    except (ValueError, TypeError, OverflowError) as exc:
                        reason = str(exc).splitlines()[0][:120] or "非法參數"
                    text = dump(draw)
                    cost = len(text.encode()) + len((spec or "").encode()) + 256
                    if used + cost > plan.disk * 1024**2:
                        raise Halt("磁碟限制")
                    used += cost
                    history.append((draw, None))
                    db.execute(
                        "INSERT INTO trials(experiment,seq,draw,spec,fingerprint,status,reason) VALUES(?,?,?,?,?,?,?)",
                        (
                            job,
                            len(history),
                            text,
                            spec,
                            fp,
                            "skipped" if reason else "pending",
                            reason,
                        ),
                    )
                db.execute(
                    "UPDATE experiments SET progress=?,bytes=? WHERE id=?",
                    (len(history), used, job),
                )

        def confirm():
            nonlocal phase
            phase = "verify"
            rows = db.execute(
                "SELECT seq FROM trials WHERE experiment=? AND score IS NOT NULL ORDER BY score DESC,seq LIMIT ?",
                (job, plan.top),
            ).fetchall()
            with db:
                guard()
                for rank, t in enumerate(rows, 1):
                    db.execute(
                        "UPDATE trials SET status='verifying',rank=? WHERE experiment=? AND seq=?",
                        (rank, job, t["seq"]),
                    )
                db.execute("UPDATE experiments SET phase='verify' WHERE id=?", (job,))

        def save(t, r):
            nonlocal used
            value = r["result"]
            reason = r["error"] or ""
            status = "failed"
            score = t["score"]
            col = "screen" if phase == "screen" else "confirmation"
            if value:
                if phase == "screen":
                    status = "screened"
                    score = value["score"]
                    history[t["seq"] - 1] = (json.loads(t["draw"]), score)
                    reason = value["reason"]
                elif any(
                    value["train"][k] != json.loads(t["screen"])[k]
                    for k in ("metrics", "ledgerHash", "fillHash", "version")
                ):
                    reason = "雙引擎績效不一致"
                else:
                    reason = value["validation"]["reason"]
                    status = "excluded" if reason else "candidate"
            text = dump(value)
            with db:
                guard()
                cost = len(text.encode()) + len(reason.encode())
                if used + cost > plan.disk * 1024**2:
                    raise Halt("磁碟限制")
                used += cost
                db.execute(
                    f"UPDATE trials SET status=?,reason=?,{col}=?,score=?,seconds=seconds+?,cpu=cpu+?,hits=hits+?,misses=misses+? WHERE experiment=? AND seq=?",
                    (
                        status,
                        reason,
                        text,
                        score,
                        r["seconds"],
                        r["cpu"],
                        r["hits"],
                        r["misses"],
                        job,
                        t["seq"],
                    ),
                )
                db.execute(
                    "UPDATE experiments SET elapsed=?,bytes=?,peak=? WHERE id=?",
                    (elapsed(), used, peak, job),
                )

        try:
            if not compatible(json.loads(row["versions"])):
                raise Halt("版本變動，請另建實驗")
            proc = psutil.Process()
            cpus = (
                proc.cpu_affinity()
                if hasattr(proc, "cpu_affinity")
                else list(range(os.cpu_count() or 1))
            )
            ctx = mp.get_context("spawn")
            for i in range(min(plan.cores, len(cpus), plan.trials)):
                host, child = ctx.Pipe()
                p = ctx.Process(
                    target=worker,
                    args=(child, self.root, row["plan"], snaps, cpus[i]),
                    daemon=True,
                )
                p.start()
                child.close()
                pool.append((p, host, psutil.Process(p.pid)))
            while True:
                check()
                batch = db.execute(
                    "SELECT * FROM trials WHERE experiment=? AND status IN ('pending','verifying') ORDER BY seq LIMIT ?",
                    (job, len(pool)),
                ).fetchall()
                if not batch:
                    if phase == "verify":
                        break
                    if len(history) >= plan.trials or not search.remaining:
                        confirm()
                    else:
                        assign()
                    continue
                active = {}
                for task, (_, pipe, _) in zip(batch, pool, strict=False):
                    spec = json.loads(task["spec"])
                    if phase == "verify":
                        spec["engine"] = "event"
                    pipe.send(
                        (
                            dump(spec),
                            json.loads(task["draw"])["market"],
                            phase == "verify",
                        )
                    )
                    active[pipe] = task
                while active:
                    check()
                    for pipe in list(active):
                        if pipe.poll(0.005):
                            save(active.pop(pipe), pipe.recv())
            with db:
                db.execute(
                    "UPDATE experiments SET status='done',phase='done',reason=? WHERE id=? AND status='running'",
                    ("空間已耗盡" if len(history) < plan.trials else "", job),
                )
        except Halt as exc:
            reason = str(exc)
            with db:
                if reason == "queued":
                    db.execute(
                        "UPDATE experiments SET status='queued' WHERE id=? AND status='running'",
                        (job,),
                    )
                elif reason not in ("paused", "cancelled"):
                    db.execute(
                        "UPDATE experiments SET status='limited',reason=? WHERE id=? AND status='running'",
                        (reason, job),
                    )
                    db.execute(
                        "UPDATE trials SET status='cancelled',reason=? WHERE experiment=? AND status IN ('pending','verifying')",
                        (reason, job),
                    )
        finally:
            for p, pipe, _ in pool:
                pipe.close()
                if p.is_alive():
                    p.terminate()
                p.join(timeout=1)
                if p.is_alive():
                    p.kill()
                    p.join()
            with db:
                db.execute(
                    "UPDATE experiments SET elapsed=?,bytes=?,peak=? WHERE id=?",
                    (elapsed(), used, peak, job),
                )


def read(db, job):
    if not 0 < job < 2**63:
        raise HTTPException(404, "研究不存在")
    row = db.execute("SELECT * FROM experiments WHERE id=?", (job,)).fetchone()
    if not row:
        raise HTTPException(404, "研究不存在")
    return row


def summary(db, r):
    extra = db.execute(
        """SELECT COUNT(*) AS count,
        COUNT(CASE WHEN status NOT IN ('pending','verifying') THEN 1 END) AS completed,
        COUNT(CASE WHEN status='candidate' THEN 1 END) AS candidates,
        COUNT(CASE WHEN status='failed' THEN 1 END) AS failed,
        COUNT(CASE WHEN status='skipped' THEN 1 END) AS skipped,
        sum(cpu) AS cpu, sum(hits) AS hits,sum(misses) AS misses
        FROM trials WHERE experiment=?""",
        (r["id"],),
    ).fetchone()
    return (
        {
            k: r[k]
            for k in (
                "id",
                "parent",
                "created",
                "status",
                "phase",
                "reason",
                "requested",
                "peak",
                "bytes",
                "elapsed",
            )
        }
        | dict(extra)
        | dict(plan=json.loads(r["plan"]), versions=json.loads(r["versions"]))
    )


def report(db, job, full=False):
    r = read(db, job)
    out = summary(db, r)
    if full:
        out.update(snapshots=json.loads(r["snapshots"]), bases=json.loads(r["bases"]))
        out["strategyVersions"] = {
            name: digest(base["program"]) for name, base in out["bases"].items()
        }
    trials = []
    for t in db.execute("SELECT * FROM trials WHERE experiment=? ORDER BY seq", (job,)):
        item = dict(t)
        for k in ("spec", "draw", "screen", "confirmation"):
            if k == "spec" and not full:
                item.pop(k)
            else:
                item[k] = json.loads(t[k]) if t[k] else None
        trials.append(item)
    return out | dict(trials=trials)


def research_router(root):
    router = APIRouter(prefix="/api/research")

    @router.get("")
    def history():
        with connect(root) as db:
            return [
                summary(db, r)
                for r in db.execute("SELECT * FROM experiments ORDER BY id DESC")
            ]

    @router.get("/library")
    def library():
        with connect(root) as db:
            keys = list(REGISTRY) + [
                "v" + str(r["id"])
                for r in db.execute(
                    "SELECT r.id FROM revisions r JOIN library l ON l.id=r.book WHERE l.archived=0 ORDER BY r.id DESC"
                )
            ]
            out = []
            for k in keys:
                p = resolve(db, k)["program"]
                out.append(
                    dict(
                        key=k,
                        name=p["name"],
                        category=p["category"],
                        paths=list(paths(p)),
                    )
                )
            return out

    @router.post("", status_code=202)
    def submit(plan: Plan):
        try:
            return dict(id=create(root, plan))
        except ValueError as e:
            raise HTTPException(422, str(e)) from e

    @router.get("/{job}")
    def detail(job: int):
        with connect(root) as db:
            db.execute("BEGIN")
            return report(db, job)

    @router.get("/{job}/candidate/{seq}")
    def candidate(job: int, seq: int):
        with connect(root) as db:
            read(db, job)
            if not 0 < seq <= 10000:
                raise HTTPException(404, "試驗不存在")
            t = db.execute(
                "SELECT spec FROM trials WHERE experiment=? AND seq=? AND status='candidate'",
                (job, seq),
            ).fetchone()
            if not t:
                raise HTTPException(404, "非事件式驗證候選")
            spec = json.loads(t["spec"])
            spec["engine"] = "event"
            return spec

    @router.post("/{job}/{action}")
    def control(job: int, action: str):
        with connect(root) as db, db:
            row = read(db, job)
            if action == "repeat":
                plan = Plan.model_validate_json(row["plan"]).model_copy(
                    update={"parent": job}
                )
                try:
                    return dict(id=create(root, plan, True))
                except ValueError as exc:
                    raise HTTPException(409, str(exc)) from exc
            states = {
                "pause": ("paused", ["queued", "running"]),
                "resume": ("queued", ["paused"]),
                "cancel": ("cancelled", ["queued", "running", "paused"]),
            }
            if action not in states:
                raise HTTPException(404, "動作不存在")
            target, allowed = states[action]
            if (
                row["status"] not in allowed
                or not db.execute(
                    "UPDATE experiments SET status=? WHERE id=? AND status=?",
                    (target, job, row["status"]),
                ).rowcount
            ):
                raise HTTPException(409, "工作狀態已變更")
            if target == "cancelled":
                db.execute(
                    "UPDATE trials SET status='cancelled',reason='使用者取消' WHERE experiment=? AND status IN ('pending','verifying')",
                    (job,),
                )
            return dict(id=job)

    @router.get("/{job}/export/{fmt}")
    def export(job: int, fmt: str):
        with connect(root) as db:
            db.execute("BEGIN")
            data = report(db, job, True)
        if fmt == "json":
            content = dump(data)
            mime = "application/json"
        elif fmt == "csv":
            buf = io.StringIO()
            writer = csv.writer(buf)
            writer.writerow(
                [
                    "experiment",
                    "seq",
                    "status",
                    "reason",
                    "rank",
                    "score",
                    "draw",
                    "spec",
                    "screen",
                    "confirmation",
                    "seconds",
                    "cpu",
                    "hits",
                    "misses",
                ]
            )
            for t in data["trials"]:
                writer.writerow(
                    [
                        t[k]
                        if k not in ("reason", "draw", "spec", "screen", "confirmation")
                        else dump(t[k])
                        for k in (
                            "experiment",
                            "seq",
                            "status",
                            "reason",
                            "rank",
                            "score",
                            "draw",
                            "spec",
                            "screen",
                            "confirmation",
                            "seconds",
                            "cpu",
                            "hits",
                            "misses",
                        )
                    ]
                )
            content = "\ufeff" + buf.getvalue()
            mime = "text/csv"
        else:
            raise HTTPException(404, "格式不存在")
        return Response(
            content,
            media_type=mime,
            headers={
                "Content-Disposition": f"attachment; filename=research-{job}.{fmt}"
            },
        )

    return router
