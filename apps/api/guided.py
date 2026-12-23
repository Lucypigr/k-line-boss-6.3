"""Guided mode orchestrates M06/M07 without opening either reserved segment."""

import json
import sqlite3
from datetime import date, timedelta

from fastapi import APIRouter, HTTPException
from pydantic import Field

from packages.research.space import Market, Plan, Strict, paths
from packages.validation.model import Protocol

from . import evidence, experiments
from .store import connect


class Request(Strict):
    market: Market
    key: str = Field(max_length=48)
    start: date
    end: date
    cash: float = Field(gt=0, le=1e12)


def recipe(db, req):
    m = req.market
    n = (req.end - req.start).days + 1
    minimum = 60 if m.source.startswith("eq-") else 30 if m.frame == "1d" else 11
    if n < minimum:
        raise ValueError(
            f"一鍵研究至少需要 {minimum} 天，請延長日期、補齊行情或只做回測。"
        )
    if n > 3650:
        raise ValueError("請選十年以內的研究期間")
    base = experiments.resolve(db, req.key)
    program = base["program"]
    fields = paths(program)
    axis = "size"
    values = [55, 75, 95]
    if req.key.startswith("v"):
        values = sorted(set([*values, base["settings"]["size"]]))
    if "entry.left.params.n" in fields:
        left = program["entry"]["left"]
        length = left["params"]["n"]
        axis = left["key"] + ".left.n"
        values = sorted(
            {max(2, min(2000, round(length * f))) for f in [0.5, 0.75, 1, 1.25]}
        )
        if len(values) < 3:
            values = sorted({length, 2, 3, 4})
    costs = {}
    if m.source.startswith("eq-"):
        costs = dict(maker=0, taker=0)
    if req.key.startswith("v"):
        old = json.loads(
            db.execute(
                "select spec from revisions where id=?", (int(req.key[1:]),)
            ).fetchone()[0]
        )
        if (
            old["source"] != m.source
            or old["symbol"] != m.symbol
            or old["frame"] != m.frame
        ):
            raise ValueError("已存策略請使用原商品與週期。要更換市場請至策略工坊另存。")
        costs = {k: old[k] for k in ("maker", "taker", "slip", "spread")}
    hypothesis = f"{m.symbol} {program['name']} 在扣除成本後能否穩定優於持有？"

    def at(i):
        return req.start + timedelta(days=i)

    cut = n * 3 // 4
    plan = Plan(
        hypothesis=hypothesis,
        markets=[m],
        strategies=[req.key],
        start=req.start,
        validation=at(n // 2),
        holdout=at(cut),
        end=req.end,
        cash=req.cash,
        costs=[costs],
        axes=[dict(path=axis, values=values)],
        trials=len(values),
        top=len(values),
    )
    protocol = Protocol(
        experiment=1,
        hypothesis=hypothesis,
        final=at((cut + n) // 2),
        train=max(2, n // 4),
        test=max(1, n // 12),
        purge=1,
        embargo=1,
        draws=200,
        seen=True,
    )
    return plan, protocol.model_dump(mode="json", exclude={"experiment"})


def advance(root, db):
    """Run once on the existing sequential coordinator. Never retry an unlock."""
    row = db.execute("""SELECT g.* FROM guided g JOIN experiments x ON x.id=g.experiment
        LEFT JOIN evidence e ON e.id=g.evidence
        WHERE x.status='done' AND g.error IS NULL AND (g.evidence IS NULL OR e.stage='frozen')
        AND NOT EXISTS (SELECT 1 FROM evidence WHERE stage LIKE 'running-%')
        ORDER BY g.experiment LIMIT 1""").fetchone()
    if not row:
        return
    job = row["experiment"]
    try:
        with db:
            db.execute("BEGIN IMMEDIATE")
            j = row["evidence"]
            if not j:
                p = Protocol(experiment=job, **json.loads(row["protocol"]))
                j = evidence.freeze(db, p)
                db.execute("UPDATE guided SET evidence=? WHERE experiment=?", (j, job))
            token = evidence.get(db, j)["hash"]
        evidence.reserve(root, j, "study", token)
        evidence.execute(root, j, "study")
    except (HTTPException, ValueError, sqlite3.Error) as exc:
        reason = exc.detail if isinstance(exc, HTTPException) else str(exc)[:200]
        with db:
            db.execute("UPDATE guided SET error=? WHERE experiment=?", (reason, job))


def guided_router(root):
    router = APIRouter(prefix="/api/guided")

    @router.post("", status_code=202)
    def start(req: Request):
        try:
            with connect(root) as db:
                plan, protocol = recipe(db, req)
            return dict(id=experiments.create(root, plan, protocol=protocol))
        except ValueError as e:
            raise HTTPException(422, str(e)) from e

    @router.get("")
    def links():
        with connect(root) as db:
            return [
                dict(r)
                for r in db.execute("SELECT experiment,evidence,error FROM guided")
            ]

    return router
