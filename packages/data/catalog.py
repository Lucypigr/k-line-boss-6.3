import csv
import hashlib
import io
import json
import os
import tempfile
from contextlib import nullcontext
from pathlib import Path

import duckdb

from .quality import FIELDS, STEPS, DataError, aggregate, iso


def sha(blob):
    return hashlib.sha256(blob).hexdigest()


def immutable(path, blob):
    if path.exists():
        if sha(path.read_bytes()) != sha(blob):
            raise DataError("corrupt_local")
        return
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(blob)
    os.replace(f.name, path)


def raw_file(root, blob):
    digest = sha(blob)
    immutable(root / "raw" / digest, blob)
    return digest


def canonical(rows):
    return "".join(
        ",".join([str(r[0]), *(format(x, ".18f") for x in r[1:])]) + "\n" for r in rows
    ).encode()


def path_for(root, digest):
    return root / "normalized" / (digest + ".parquet")


def write_partition(root, rows, step, *, connection=None):
    blob = canonical(rows)
    digest = sha(str(step).encode() + b"\n" + blob)
    path = path_for(root, digest)
    if not path.exists():
        with (
            tempfile.TemporaryDirectory(dir=path.parent) as folder,
            duckdb.connect() if connection is None else nullcontext(connection) as con,
        ):
            src = Path(folder) / "bars.csv"
            src.write_bytes(blob)
            cols = ",".join(
                f"'{key}':'{'BIGINT' if key == 'timestamp' else 'DECIMAL(38,18)'}'"
                for key in FIELDS
            )
            table = con.sql(
                f'SELECT *, "timestamp"+{step} AS available_at FROM read_csv(?, header=false, columns={{{cols}}})',
                params=[str(src)],
            )
            tmp = Path(folder) / "bars.parquet"
            table.write_parquet(str(tmp), compression="zstd")
            os.replace(tmp, path)
    return digest, path.stat().st_size


def read_rows(root, items, limit=None, start=0, end=2**40):
    if not items:
        return []
    files = [str(path_for(root, m["digest"])) for m in items]
    sql = 'SELECT "timestamp",open,high,low,close,volume FROM read_parquet(?) WHERE "timestamp">=? AND "timestamp"<? ORDER BY 1'
    args = [files, start, end]
    if limit:
        sql += " LIMIT ?"
        args.append(limit)
    with duckdb.connect() as con:
        return con.execute(sql, args).fetchall()


def current(db, symbol, frame, source, start=0, end=2**40):
    return db.execute(
        "SELECT * FROM current_data WHERE symbol=? AND frame=? AND source=? AND last>=? AND first<? ORDER BY day",
        (symbol, frame, source, start, end),
    ).fetchall()


def cross_check(root, db, symbol, source, frame, day, rows):
    checks = {}
    for m in db.execute(
        "SELECT * FROM current_data WHERE symbol=? AND source=? AND day=? AND frame<>?",
        (symbol, source, day, frame),
    ):
        other = m["frame"]
        old = read_rows(root, [m])
        if STEPS[frame] < STEPS[other]:
            small, big, parts, target = frame, other, rows, old
        else:
            small, big, parts, target = other, frame, old, rows
        merged = {r[0]: r for r in aggregate(parts, small, big)}
        compared = [r for r in target if r[0] in merged]
        checks[other] = {
            "compared": len(compared),
            "mismatch": sum(merged[r[0]] != r for r in compared),
            "other_version": m["id"],
        }
    return checks


def save(
    root,
    db,
    symbol,
    frame,
    source,
    day,
    rows,
    raw,
    origin,
    rights,
    qa,
    *,
    connection=None,
):
    previous = current(db, symbol, frame, source, day, day + 86400)
    qa = qa.copy()
    if previous:
        old = {r[0]: r for r in read_rows(root, previous)}
        qa["overlap"] = sum(old.get(r[0]) == r for r in rows)
        qa["revised"] = sum(r[0] in old and r != old[r[0]] for r in rows)
        if source != "binance":
            old.update({r[0]: r for r in rows})
            rows = sorted(old.values())
    if not rows:
        raise DataError("no_valid_rows")
    digest, size = write_partition(root, rows, STEPS[frame], connection=connection)
    qa["cross"] = cross_check(root, db, symbol, source, frame, day, rows)
    if (
        previous
        and previous[0]["digest"] == digest
        and previous[0]["raw"] == raw
        and previous[0]["rights"] == rights
        and previous[0]["origin"] == origin
    ):
        return {"id": previous[0]["id"], "unchanged": True, "qa": qa}
    with db:
        version = db.execute(
            """INSERT INTO manifest(symbol,frame,source,day,digest,raw,origin,rights,rows,first,last,bytes,qa)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                symbol,
                frame,
                source,
                day,
                digest,
                raw,
                origin,
                rights,
                len(rows),
                rows[0][0],
                rows[-1][0],
                size,
                json.dumps(qa),
            ),
        ).lastrowid
    return {"id": version, "unchanged": False, "qa": qa}


def catalog(db):
    out = []
    for r in db.execute(
        """SELECT symbol,frame,source,min(first) AS first,max(last) AS last,sum(rows) AS count,sum(bytes) AS bytes,max(id) AS version FROM current_data GROUP BY symbol,frame,source ORDER BY version DESC"""
    ):
        step = STEPS[r["frame"]]
        out.append(
            {
                **dict(r),
                "gaps": (r["last"] - r["first"]) // step + 1 - r["count"],
                "start": iso(r["first"]),
                "end": iso(r["last"] + step),
            }
        )
    return out


def mapped(root, blob, fmt, mapping):
    columns = [mapping.get(f, f) for f in FIELDS]
    if len(set(columns)) != 6 or set(mapping) - set(FIELDS):
        raise DataError("mapping")
    if fmt == "csv":
        with io.TextIOWrapper(io.BytesIO(blob), encoding="utf-8-sig") as text:
            reader = csv.reader(text, strict=True)
            names = next(reader, [])
            if not set(columns) <= set(names) or len(set(names)) != len(names):
                raise DataError("mapping")
            indices = [names.index(c) for c in columns]
            for row in reader:
                yield [row[i] if i < len(row) else None for i in indices]
    else:
        with (
            tempfile.TemporaryDirectory(dir=root / "catalog") as folder,
            duckdb.connect() as con,
        ):
            path = Path(folder) / "upload.parquet"
            path.write_bytes(blob)
            con.execute("SET memory_limit='256MB'")
            con.execute("SET threads=1")
            relation = con.read_parquet(str(path))
            names = relation.columns
            if not set(columns) <= set(names):
                raise DataError("mapping")
            indices = [names.index(c) for c in columns]
            for row in relation.limit(100001).fetchall():
                yield [row[i] for i in indices]
