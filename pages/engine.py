"""The browser accepts continuous crypto spot bars only."""

import hashlib
import json

import pandas as pd

from packages.advanced.regime import LABELS, classify
from packages.backtest.engine import simulate
from packages.backtest.model import Spec
from packages.data.quality import FIELDS, STEPS, clean
from packages.strategy.evaluate import evaluate


def execute(payload):
    obj = json.loads(payload)
    s = Spec(**obj["spec"], strategy="Rules", engine="event")
    rows, qa = clean(obj["rows"], s.frame)
    step = STEPS[s.frame]
    if (
        len(rows) < 2
        or len(rows) != qa["input"]
        or any(b[0] - a[0] != step for a, b in zip(rows, rows[1:]))
    ):
        raise ValueError("缺漏、重複、未收盤或價格異常，請重新選取完整期間")
    data = pd.DataFrame(rows, columns=FIELDS).set_index("timestamp").astype(float)
    signals, _ = evaluate(data, s)
    result = simulate(data, signals, s)
    state = classify(data, step).iloc[-1]
    labels = [name for k, name in LABELS.items() if state[k] == 1]
    return json.dumps(
        dict(
            stats=result["stats"],
            state=labels,
            hash=hashlib.sha256(payload.encode()).hexdigest(),
        ),
        allow_nan=False,
        default=float,
    )


def screen(payload):
    from packages.scanner import respond

    return json.dumps(respond(json.loads(payload)), allow_nan=False)


def lab_features(payload):
    from packages.lab_signals import evaluate

    return json.dumps(evaluate(json.loads(payload)), allow_nan=False)
