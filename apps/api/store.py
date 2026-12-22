import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

import duckdb


def connect(root: Path):
    db = sqlite3.connect(root / "jobs.sqlite")
    db.row_factory = sqlite3.Row
    return closing(db)


def migrate(root):
    from packages.equity.store import DDL

    from .advanced import DDL as ADV

    for name in ("raw", "normalized", "catalog"):
        (root / name).mkdir(parents=True, exist_ok=True)
    with connect(root) as db, db:
        version = db.execute("PRAGMA user_version").fetchone()[0]
        if version > 2:
            raise RuntimeError("Unsupported schema")
        db.executescript(DDL)
        db.executescript(ADV)
        if version == 0:
            db.executescript("""
                BEGIN;
                CREATE TABLE jobs(id INTEGER PRIMARY KEY, created TEXT DEFAULT CURRENT_TIMESTAMP,
                    status TEXT NOT NULL CHECK(status IN ('queued','running','done','failed')), error TEXT);
                CREATE UNIQUE INDEX single_job ON jobs((1)) WHERE status IN ('queued','running');
                PRAGMA user_version=1;
                COMMIT;
            """)
        if version < 2:
            db.executescript(
                (
                    Path(__file__).resolve().parents[2] / "packages/data/schema.sql"
                ).read_text()
            )
        db.execute(
            "CREATE TABLE IF NOT EXISTS library(id INTEGER PRIMARY KEY,star INTEGER NOT NULL DEFAULT 0,archived INTEGER NOT NULL DEFAULT 0)"
        )
        db.execute("CREATE TABLE IF NOT EXISTS favorites(name TEXT PRIMARY KEY)")
        db.execute(
            "CREATE TABLE IF NOT EXISTS revisions(id INTEGER PRIMARY KEY,book INTEGER NOT NULL,version INTEGER NOT NULL,spec TEXT NOT NULL,info TEXT NOT NULL,created TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(book,version))"
        )
        db.execute(
            "CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, created TEXT DEFAULT CURRENT_TIMESTAMP,spec TEXT,snapshot TEXT,status TEXT,progress INTEGER DEFAULT 0,error TEXT)"
        )
        db.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS one_run ON runs((1)) WHERE status IN ('running','cancelling')"
        )
        db.execute(
            "UPDATE runs SET status='interrupted' WHERE status IN ('running','cancelling')"
        )
        db.execute(
            "UPDATE transfers SET status='interrupted' WHERE status IN ('running','cancelling')"
        )
        db.execute(
            "UPDATE jobs SET status='failed',error='interrupted' WHERE status IN ('queued','running')"
        )


def check_storage(root):
    with (
        tempfile.TemporaryDirectory(dir=root / "normalized") as tmp,
        duckdb.connect() as db,
    ):
        path = str(Path(tmp) / "probe.parquet")
        db.sql("SELECT 1 AS probe").write_parquet(path)
        if db.read_parquet(path).fetchall() != [(1,)]:
            raise ValueError("Invalid probe")


def run_check(root, job):
    with connect(root) as db, db:
        db.execute("UPDATE jobs SET status='running' WHERE id=?", (job,))
    try:
        check_storage(root)
    except (OSError, ValueError, duckdb.Error):
        status, error = "failed", "storage_unavailable"
    else:
        status, error = "done", None
    with connect(root) as db, db:
        db.execute("UPDATE jobs SET status=?,error=? WHERE id=?", (status, error, job))
