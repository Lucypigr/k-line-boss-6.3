import csv
import hashlib
import io
import json
import time
from datetime import date, timedelta
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, HTTPException, Response

from packages.backtest.model import Spec
from packages.data.quality import STEPS
from packages.research.space import Plan, fingerprint
from packages.research.worker import stamp
from packages.strategy.schema import digest
from packages.validation.engine import analyze, review
from packages.validation.model import Protocol, windows

from .experiments import VERSIONS, dump, snapshot
from .exposure import record
from .store import connect


def implementation():
    root = Path(__file__).resolve().parents[2]
    files = [
        Path(__file__),
        root / "apps/api/experiments.py",
        root / "apps/api/exposure.py",
    ]
    for directory in (
        "advanced",
        "equity",
        "validation",
        "research",
        "backtest",
        "strategy",
        "price_action",
        "indicators",
        "data",
    ):
        files.extend(sorted((root / "packages" / directory).glob("*.py")))
    return digest(
        {
            f.relative_to(root).as_posix(): hashlib.sha256(
                f.read_text(encoding="utf-8").encode()
            ).hexdigest()
            for f in files
        }
    )


VERSION = VERSIONS | dict(validation="1", implementation=implementation())
DDL = """
CREATE TABLE IF NOT EXISTS evidence(id INTEGER PRIMARY KEY,created TEXT DEFAULT CURRENT_TIMESTAMP,
 parent INTEGER,experiment INTEGER,stage TEXT,state TEXT,locked TEXT,hash TEXT,result TEXT,risks TEXT,error TEXT);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,created TEXT DEFAULT CURRENT_TIMESTAMP,
 job INTEGER,action TEXT,details TEXT);
CREATE TABLE IF NOT EXISTS exposures(id INTEGER PRIMARY KEY,created TEXT DEFAULT CURRENT_TIMESTAMP,
 symbol TEXT,a INTEGER,b INTEGER,kind TEXT,job INTEGER);
CREATE INDEX IF NOT EXISTS exposure_dates ON exposures(symbol,b);
"""


def setup_evidence(root):
    with connect(root) as db, db:
        db.executescript(DDL)
        db.execute(
            "UPDATE evidence SET state='證據不足',stage='failed',error='執行中斷，不自動重讀已解鎖區間' WHERE stage LIKE 'running-%'"
        )


def audit(db, j, action, details):
    db.execute(
        "INSERT INTO audit(job,action,details) VALUES(?,?,?)",
        (j, action, dump(details)),
    )


def get(db, j):
    row = (
        db.execute("SELECT * FROM evidence WHERE id=?", (j,)).fetchone()
        if 0 < j < 2**63
        else None
    )
    if not row:
        raise HTTPException(404, "驗證版本不存在")
    return row


def risks(db, f):
    p = Protocol.model_validate(f["protocol"])
    plan = Plan.model_validate(f["plan"])
    m = plan.markets[p.market]
    symbols = {x for x in [m.symbol, m.reference] if x}
    a, b = stamp(plan.holdout), stamp(plan.end) + 86400
    warnings = set()
    if p.seen:
        warnings.add("曾查看或無法排除外部使用")
    if f["versions"]["platform"] == "0.6.0":
        warnings.add("M06 舊版無完整閱覽稽核，可能已做行情品質核對")
    if plan.method == "tpe":
        warnings.add("自適應搜尋有選擇偏差")
    if f["failed"]:
        warnings.add("部分試驗未能完成")
    for symbol in symbols:
        for r in db.execute(
            "SELECT DISTINCT kind FROM exposures WHERE symbol=? AND a<? AND b>? AND (job IS NULL OR job!=?)",
            (symbol, b, a, f.get("id", -1)),
        ):
            warnings.add(symbol + " 已接觸 " + r[0])
    for r in db.execute("SELECT spec FROM runs"):
        s = json.loads(r[0])
        if (
            symbols.intersection([s["symbol"], s.get("reference")])
            and date.fromisoformat(s["end"]) >= plan.holdout
            # Backtests also read preceding bars for warm-up.
        ):
            warnings.add("既有回測期間重疊")
    for r in db.execute("SELECT plan FROM experiments"):
        other = Plan.model_validate_json(r[0])
        if (
            other.start <= plan.end
            and other.holdout > plan.holdout
            and any(
                symbols.intersection([x.symbol, x.reference]) for x in other.markets
            )
        ):
            warnings.add("其他研究訓練或初驗期間重疊")
    return sorted(warnings)


def freeze(db, p):
    r = db.execute(
        "SELECT * FROM experiments WHERE id=? AND status='done'", (p.experiment,)
    ).fetchone()
    if not r:
        raise ValueError("需已完成的研究")
    plan = Plan.model_validate_json(r["plan"])
    if p.parent:
        get(db, p.parent)
    if (
        p.market >= len(plan.markets)
        or p.cost >= len(plan.costs)
        or not plan.holdout < p.final <= plan.end
    ):
        raise ValueError("市場或情境不存在，保留段需切出樣本外和最終保留")
    m = plan.markets[p.market]
    versions = json.loads(r["versions"])
    if any(versions.get(k) != v for k, v in VERSIONS.items() if k != "platform"):
        raise ValueError("研究引擎或公式版本不相容")
    group = []
    seen = set()
    raw = 0
    failed = 0
    for t in db.execute(
        "SELECT * FROM trials WHERE experiment=? ORDER BY seq", (p.experiment,)
    ):
        draw = json.loads(t["draw"])
        if (draw["market"], draw["cost"]) != (p.market, p.cost):
            continue
        raw += 1
        if not t["spec"] or not t["screen"] or not json.loads(t["screen"]):
            failed += int(t["status"] != "skipped")
            continue
        s = Spec.model_validate_json(t["spec"])
        fp = fingerprint(s)
        if fp in seen:
            continue
        seen.add(fp)
        spec = s.model_dump(mode="json")
        if (
            fp != t["fingerprint"]
            or any(
                spec[k] != v
                for k, v in (m.model_dump() | plan.costs[p.cost].model_dump()).items()
            )
            or s.cash != plan.cash
            or s.start != plan.start
            or s.end != plan.validation - timedelta(days=1)
        ):
            raise ValueError("試驗條件或版本不一致")
        item = dict(seq=t["seq"], spec=spec, draw=draw, hash=fp, score=t["score"])
        screen = json.loads(t["screen"])
        if "fillHash" in screen:
            item["fillHash"] = screen["fillHash"]
        group.append(item)
    if not group:
        raise ValueError("沒有完整試驗")
    valid = [i for i, t in enumerate(group) if t["score"] is not None]
    if not valid:
        raise ValueError("沒有符合 M06 統計門檻的候選，禁止強制選取")
    choice = max(valid, key=lambda i: group[i]["score"])
    days = (plan.holdout - plan.start).days
    n = 86400 // STEPS[m.frame] * (plan.end - plan.start).days + 86400 // STEPS[m.frame]
    if (
        len(group) > 512
        or (plan.end - plan.start).days
        * 86400
        // STEPS[json.loads(r["snapshots"])[p.market].get("base", m.frame)]
        > 500000
        or n * len(group) > 5000000
        or n * p.draws > 100000000
        or len(list(windows(days, p))) > 60
    ):
        raise ValueError("超出本機驗證預算，請縮短研究或減少候選與模擬")
    per = 86400 // STEPS[m.frame]
    if (
        min(
            (p.final - plan.holdout).days,
            (plan.end - p.final).days + 1,
            (plan.holdout - plan.validation).days,
            p.test,
        )
        * per
        < 2
    ):
        raise ValueError("初驗、測試窗口、樣本外與最終段各需至少兩根行情")
    snap = json.loads(r["snapshots"])[p.market]
    if "error" in snap:
        raise ValueError("資料快照不完整")
    bases = json.loads(r["bases"])
    for item in group:
        item["revision"] = bases[item["draw"]["family"]]["revision"]
    comparisons = []
    for symbol, frame in [
        (x.symbol, m.frame)
        for x in plan.markets
        if x.symbol != m.symbol and x.source == m.source
    ] + [(m.symbol, "1d" if m.frame != "1d" else "1h")]:
        market = m.model_copy(update=dict(symbol=symbol, frame=frame))
        alt = plan.model_copy(update=dict(markets=[market]))
        info = snapshot(db, alt, market)
        if (
            "error" not in info
            and (plan.holdout - plan.start).days * 86400 // STEPS[info["base"]]
            <= 500000
            and not any(
                x["plan"]["markets"][0] == market.model_dump() for x in comparisons
            )
        ):
            info.pop("holdout")
            comparisons.append(dict(plan=alt.model_dump(mode="json"), snap=info))
        if len(comparisons) >= 4:
            break
    f = dict(
        protocol=p.model_dump(mode="json"),
        plan=plan.model_dump(mode="json"),
        versions=versions,
        engine=VERSION,
        raw=raw,
        failed=failed,
        group=group,
        rule="M06 train score DESC, seq ASC; WF completed trade and Sharpe DESC; no OOS reselection",
        choice=choice,
        snap=snap,
        comparisons=comparisons,
    )
    warnings = risks(db, f)
    j = db.execute(
        "INSERT INTO evidence(parent,experiment,stage,state,locked,hash,risks) VALUES(?,?,'frozen','候選策略',?,?,?)",
        (p.parent, p.experiment, dump(f), digest(f), dump(warnings)),
    ).lastrowid
    audit(
        db,
        j,
        "freeze",
        dict(hash=digest(f), seq=group[choice]["seq"], warnings=warnings),
    )
    return j


def reserve(root, j, action, token):
    with connect(root) as db, db:
        db.execute("BEGIN IMMEDIATE")
        r = get(db, j)
        f = json.loads(r["locked"])
        if digest(f) != token or token != r["hash"] or f["engine"] != VERSION:
            raise HTTPException(409, "凍結內容或版本不符")
        if action == "nominate":
            if r["stage"] != "final" or r["state"] != "樣本外已驗證":
                raise HTTPException(409, "證據未通過")
            db.execute("UPDATE evidence SET state='模擬交易候選' WHERE id=?", (j,))
            audit(db, j, action, dict(hash=token))
            return
        if {"study": "frozen", "oos": "study", "final": "oos"}.get(action) != r[
            "stage"
        ]:
            raise HTTPException(409, "必須依序驗證，每段限一次")
        if db.execute("SELECT 1 FROM evidence WHERE stage LIKE 'running-%'").fetchone():
            raise HTTPException(409, "另有驗證執行中")
        plan = Plan.model_validate(f["plan"])
        p = Protocol.model_validate(f["protocol"])
        m = plan.markets[p.market]
        a, b = {
            "study": (plan.start, plan.holdout),
            "oos": (plan.holdout, p.final),
            "final": (p.final, plan.end + timedelta(days=1)),
        }[action]
        warnings = sorted(set(json.loads(r["risks"]) + risks(db, f | dict(id=j))))
        symbols = {m.symbol, m.reference} - {None}
        if action == "study":
            symbols.update(x["plan"]["markets"][0]["symbol"] for x in f["comparisons"])
        for symbol in symbols:
            if (
                action != "study"
                and db.execute(
                    "SELECT 1 FROM exposures WHERE symbol=? AND a<? AND b>? AND kind IN ('oos','final')",
                    (symbol, stamp(b), stamp(a)),
                ).fetchone()
            ):
                raise HTTPException(409, "已解鎖過重疊資料，禁止再次正式使用")
            record(db, symbol, stamp(a), stamp(b), action, j)
        db.execute(
            "UPDATE evidence SET stage=?,state='研究中',risks=? WHERE id=?",
            ("running-" + action, dump(warnings), j),
        )
        audit(
            db,
            j,
            "unlock-" + action,
            dict(start=str(a), until=str(b), hash=token, risks=warnings),
        )


def execute(root, j, action):
    start = time.monotonic()
    with connect(root) as db:
        row = get(db, j)
    if row["stage"] != "running-" + action:
        return
    f = json.loads(row["locked"])
    try:
        out = analyze(root, f, action, json.loads(row["result"] or "{}"))
        verdict = review(
            out, Protocol.model_validate(f["protocol"]), json.loads(row["risks"])
        )
        out.setdefault("reviews", {})[action] = verdict
        state = verdict["state"] if action != "study" else "研究中"
        content = dump(out)
        error = None
    except Exception as exc:  # noqa: BLE001
        content = row["result"]
        error = str(exc)[:200] if isinstance(exc, ValueError) else type(exc).__name__
        state = "證據不足"
        action = "failed"
    with connect(root) as db, db:
        db.execute(
            "UPDATE evidence SET stage=?,state=?,result=?,error=? WHERE id=?",
            (action, state, content, error, j),
        )
        audit(
            db,
            j,
            action,
            dict(state=state, seconds=round(time.monotonic() - start, 4), error=error),
        )


def detail(db, j, full=False):
    r = dict(get(db, j))
    f = json.loads(r.pop("locked"))
    for k in ["result", "risks"]:
        r[k] = json.loads(r[k] or "null")
    r["audit"] = [
        dict(a) | dict(details=json.loads(a["details"]))
        for a in db.execute("SELECT * FROM audit WHERE job=? ORDER BY id", (j,))
    ]
    r.update(
        protocol=f["protocol"],
        raw=f["raw"],
        count=len(f["group"]),
        candidate=f["group"][f["choice"]],
        plan=f["plan"],
    )
    if full:
        r["locked"] = f
    return r


def evidence_router(root):
    api = APIRouter(prefix="/api/evidence")

    @api.get("")
    def history():
        with connect(root) as db:
            return [
                dict(r)
                for r in db.execute(
                    "SELECT id,created,experiment,stage,state,hash FROM evidence ORDER BY id DESC"
                )
            ]

    @api.post("")
    def submit(p: Protocol):
        try:
            with connect(root) as db, db:
                db.execute("BEGIN IMMEDIATE")
                return dict(id=freeze(db, p))
        except ValueError as e:
            raise HTTPException(422, str(e)) from e

    @api.get("/{j}")
    def read(j: int):
        with connect(root) as db:
            return detail(db, j)

    @api.post("/{j}/{action}")
    def run(j: int, action: str, token: str, tasks: BackgroundTasks):
        reserve(root, j, action, token)
        if action != "nominate":
            tasks.add_task(execute, root, j, action)
        return dict(id=j)

    @api.get("/{j}/export/{fmt}")
    def export(j: int, fmt: str):
        with connect(root) as db:
            db.execute("BEGIN")
            obj = detail(db, j, True)
        if fmt == "json":
            data = dump(obj)
            mime = "application/json"
        elif fmt == "csv":
            buf = io.StringIO()
            w = csv.writer(buf)
            w.writerow(["id", "hash", "path", "json"])

            def emit(path, v):
                if isinstance(v, dict):
                    for k, value in v.items():
                        emit(path + "." + k, value)
                elif isinstance(v, list):
                    for i, value in enumerate(v):
                        emit(f"{path}[{i}]", value)
                else:
                    w.writerow([j, obj["hash"], path, dump(v)])

            emit("report", {k: v for k, v in obj.items() if k != "locked"})
            data = "\ufeff" + buf.getvalue()
            mime = "text/csv"
        else:
            raise HTTPException(404, "格式不存在")
        return Response(
            data,
            media_type=mime,
            headers={"Content-Disposition": f"attachment; filename=evidence-{j}.{fmt}"},
        )

    return api
