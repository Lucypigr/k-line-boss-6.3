import json

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from packages.backtest.model import Spec
from packages.strategy.registry import REGISTRY
from packages.strategy.schema import identity

from .store import connect


class Save(BaseModel, extra="forbid"):
    spec: Spec
    parent: int | None = Field(None, gt=0, le=2**63 - 1, strict=True)


def checked(s):
    if not s.program:
        raise HTTPException(422, "需要策略工坊規則")
    return identity(s)


def strategy_router(root):
    router = APIRouter(prefix="/api/strategies")

    @router.get("")
    def library():
        with connect(root) as db:
            rows = db.execute(
                "SELECT r.*,l.star FROM revisions r JOIN library l ON r.book=l.id WHERE l.archived=0 ORDER BY r.id DESC"
            )
            return dict(
                templates=list(REGISTRY.values()),
                versions=[
                    dict(r)
                    | dict(spec=json.loads(r["spec"]), info=json.loads(r["info"]))
                    for r in rows
                ],
                stars=[r[0] for r in db.execute("SELECT name FROM favorites")],
            )

    @router.post("/validate")
    def inspect(spec: Spec):
        return dict(info=checked(spec), spec=spec)

    @router.post("")
    def save(body: Save):
        spec = body.spec.model_copy(update={"revision": None})
        info = checked(spec)
        with connect(root) as db, db:
            db.execute("BEGIN IMMEDIATE")
            if body.parent:
                old = db.execute(
                    "SELECT r.book,r.version FROM revisions r JOIN library l ON l.id=r.book WHERE r.id=? AND l.archived=0",
                    (body.parent,),
                ).fetchone()
                if not old:
                    raise HTTPException(404, "策略不存在")
                book, version = old
                if (
                    db.execute(
                        "SELECT max(version) FROM revisions WHERE book=?", (book,)
                    ).fetchone()[0]
                    != version
                ):
                    raise HTTPException(409, "版本已更新，請另存副本")
                version += 1
            else:
                book = db.execute("INSERT INTO library DEFAULT VALUES").lastrowid
                version = 1
            job = db.execute(
                "INSERT INTO revisions(book,version,spec,info) VALUES(?,?,?,?)",
                (book, version, spec.model_dump_json(), json.dumps(info)),
            ).lastrowid
        return dict(id=job, book=book, version=version, info=info)

    @router.post("/favorite")
    def favorite(key: str = Query(max_length=36)):
        with connect(root) as db, db:
            if key in REGISTRY:
                if not db.execute(
                    "DELETE FROM favorites WHERE name=?", (key,)
                ).rowcount:
                    db.execute("INSERT INTO favorites VALUES(?)", (key,))
            elif not db.execute(
                "UPDATE library SET star=1-star WHERE id=? AND archived=0", (key,)
            ).rowcount:
                raise HTTPException(404, "策略不存在")
        return {"ok": True}

    @router.delete("/{book}")
    def archive(book: int):
        with connect(root) as db, db:
            if not db.execute(
                "UPDATE library SET archived=1 WHERE id=? AND archived=0", (book,)
            ).rowcount:
                raise HTTPException(404, "策略不存在")
        return {"ok": True}

    return router
