import json
import os
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import BackgroundTasks, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from packages.equity.providers import PROVIDERS

from . import trading
from .advanced import advanced_router
from .backtest import backtest_router
from .chart import chart_router
from .equities import equity_router
from .evidence import evidence_router, setup_evidence
from .experiments import Manager, research_router, setup
from .guided import guided_router
from .market import market_router
from .scanner import scanner_router
from .store import connect, migrate, run_check
from .strategies import strategy_router

BASE = Path(__file__).resolve().parents[2]
VERSION = json.loads((BASE / "package.json").read_text())["version"]


def create_app(root, desk=None):
    desk = desk or trading.Desk(root)

    @asynccontextmanager
    async def lifespan(app):
        migrate(root)
        setup(root)
        setup_evidence(root)
        manager = Manager(root)
        desk.start()
        manager.thread.start()
        try:
            yield
        finally:
            desk.close()
            manager.stop.set()
            manager.thread.join(timeout=10)

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.include_router(scanner_router(root))
    app.include_router(trading.router(desk))
    app.include_router(guided_router(root))
    app.include_router(advanced_router(root))
    app.include_router(market_router(root))
    app.include_router(equity_router(root))
    app.include_router(strategy_router(root))
    app.include_router(chart_router(root))
    app.include_router(backtest_router(root))
    app.include_router(research_router(root))
    app.include_router(evidence_router(root))
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])

    @app.middleware("http")
    async def protect(request: Request, call_next):
        if request.url.path.startswith("/api/") and (
            request.headers.get("sec-fetch-site") == "cross-site"
            or (
                request.method != "GET"
                and request.headers.get("x-quantlab") != "research"
            )
        ):
            return JSONResponse({"detail": "access_denied"}, 403)
        if request.url.path.startswith("/api/trading") and request.headers.get(
            "origin", str(request.base_url).rstrip("/")
        ) != str(request.base_url).rstrip("/"):
            return JSONResponse({"detail": "access_denied"}, 403)
        if request.method == "POST" and request.url.path in (
            "/api/backtests",
            "/api/guided",
            "/api/trading",
            "/api/scanner",
            "/api/scanner/lab",
            "/api/research",
            "/api/evidence",
            "/api/strategies",
            "/api/strategies/validate",
        ):
            length = request.headers.get("content-length", "")
            if not length.isdigit() or int(length) > (
                12000000
                if request.url.path == "/api/scanner/lab"
                else 1200000
                if request.url.path.startswith("/api/scanner")
                else 65536
            ):
                return JSONResponse(
                    {
                        "detail": "行情與條件超過容量"
                        if request.url.path.startswith("/api/scanner")
                        else "策略檔上限 64 KiB"
                    },
                    413,
                )

            def unique(pairs):
                obj = dict(pairs)
                if len(obj) != len(pairs):
                    raise ValueError("duplicate")
                return obj

            try:
                decoded = json.loads(await request.body(), object_pairs_hook=unique)
                json.dumps(decoded, allow_nan=False, ensure_ascii=False).encode()
            except (ValueError, RecursionError, OverflowError):
                return JSONResponse({"detail": "JSON 格式、鍵名或數值無效"}, 422)
        if request.url.path == "/api/market/import":
            length = request.headers.get("content-length", "")
            if not length.isdigit() or int(length) > 11300000:
                return JSONResponse({"detail": "oversized"}, 413)
        response = await call_next(request)
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
        )
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(sqlite3.Error)
    async def unavailable(request, exc):
        return JSONResponse({"detail": "queue_unavailable"}, 503)

    @app.get("/api/health")
    def health():
        with connect(root) as db:
            db.execute("SELECT id FROM jobs LIMIT 1")
        return {"status": "ok", "version": VERSION}

    @app.get("/api/version")
    def version():
        return {"version": VERSION}

    @app.get("/api/capabilities")
    def capabilities():
        return {
            "mode": "RESEARCH",
            "paper": False,
            "live": False,
            "storage": ["DuckDB", "Parquet"],
            "jobs": ["storage_check", "spot_download", "backtest", "research"],
            "markets": [
                {
                    "id": key,
                    "active": True,
                    "sources": PROVIDERS[key],
                }
                for key in ("TW", "US", "CRYPTO")
            ],
        }

    @app.get("/api/jobs")
    def jobs():
        with connect(root) as db:
            return [
                dict(row)
                for row in db.execute("SELECT * FROM jobs ORDER BY id DESC LIMIT 20")
            ]

    @app.post("/api/jobs/storage-check", status_code=202)
    def submit(tasks: BackgroundTasks):
        try:
            with connect(root) as db, db:
                job = db.execute("INSERT INTO jobs(status) VALUES('queued')").lastrowid
        except sqlite3.IntegrityError:
            raise HTTPException(409, "busy") from None
        tasks.add_task(run_check, root, job)
        return {"id": job}

    dist = BASE / "apps/web/dist"
    if dist.exists():
        app.mount("/", StaticFiles(directory=dist, html=True))
    return app


app = create_app(Path(os.getenv("QUANTLAB_HOME", BASE / "local")))
