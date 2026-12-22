"""Read-only inspection of a completed audit. Never opens price data."""

import json
import os
import sys
from pathlib import Path

from apps.api.evidence import detail
from apps.api.store import connect
from packages.strategy.schema import digest


def verify(obj):
    f = obj["locked"]
    assert digest(f) == obj["hash"] and obj["stage"] == "final"
    assert [x["action"] for x in obj["audit"]] == [
        "freeze",
        "unlock-study",
        "study",
        "unlock-oos",
        "oos",
        "unlock-final",
        "final",
    ]
    decisions = [x["details"] for x in obj["audit"] if x["action"].startswith("unlock")]
    assert all(x["hash"] == obj["hash"] for x in decisions)
    assert decisions[0]["until"] == decisions[1]["start"] == obj["plan"]["holdout"]
    assert decisions[1]["until"] == decisions[2]["start"] == obj["protocol"]["final"]
    assert f["group"][f["choice"]] == obj["candidate"]
    assert obj["candidate"]["score"] == max(
        t["score"] for t in f["group"] if t["score"] is not None
    )
    r = obj["result"]
    assert len(r["matrix"]) == obj["count"]
    times = [t for t, _, _ in r["walk"].get("curve", [])]
    assert times == sorted(set(times))
    for k in ["oos", "final"]:
        assert r[k]["stats"]["start"] == decisions[1 if k == "oos" else 2]["start"]
        assert len(r[k]["curve"]) == r[k]["stats"]["bars"]
    return dict(
        id=obj["id"],
        hash=obj["hash"],
        state=obj["state"],
        seq=obj["candidate"]["seq"],
        count=obj["count"],
        unique=r["unique"],
        pbo=r["cscv"].get("pbo"),
        dsr=r["deflated"].get("dsr"),
        oos=r["oos"]["stats"]["total"],
        final=r["final"]["stats"]["total"],
    )


if __name__ == "__main__":
    root = Path(os.getenv("QUANTLAB_HOME", "local"))
    with connect(root) as db:
        for arg in sys.argv[1:]:
            print(json.dumps(verify(detail(db, int(arg), True)), ensure_ascii=False))
