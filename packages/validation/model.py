from datetime import date
from typing import Literal

from pydantic import Field, model_validator

from packages.research.space import Strict


class Protocol(Strict):
    experiment: int = Field(gt=0, lt=2**63)
    hypothesis: str = Field(min_length=2, max_length=250)
    market: int = Field(0, ge=0, lt=24)
    cost: int = Field(0, ge=0, lt=8)
    parent: int | None = Field(None, gt=0, lt=2**63)
    final: date
    mode: Literal["anchored", "rolling"] = "anchored"
    train: int = Field(180, ge=2, le=3650)
    test: int = Field(60, ge=1, le=730)
    purge: int = Field(2, ge=0, le=365)
    embargo: int = Field(2, ge=0, le=365)
    blocks: int = Field(6, ge=2, le=12, multiple_of=2)
    draws: int = Field(1000, ge=100, le=5000)
    block: int = Field(5, ge=1, le=5000)
    seed: int = Field(42, ge=0, le=2**32 - 1)
    trades: int = Field(3, ge=1, le=10000)
    minReturn: float = Field(0, ge=-1, le=100)
    minExcess: float = Field(0, ge=-100, le=100)
    maxDD: float = Field(0.25, ge=0, le=1)
    maxPBO: float = Field(0.5, ge=0, le=1)
    minDSR: float = Field(0.95, ge=0, le=1)
    minStable: float = Field(0.5, ge=0, le=1)
    minStress: float = Field(0, ge=-1, le=100)
    minRobust: float = Field(0.5, ge=0, le=1)
    tolerance: float = Field(0.05, ge=0, le=1)
    seen: bool = True

    @model_validator(mode="after")
    def clean(self):
        if len(self.hypothesis.strip()) < 2:
            raise ValueError("請填入研究假設")
        return self


def windows(size, p):
    # Purge before testing, leave an unscored embargo following each test.
    end = p.train
    gap = p.purge
    while end + gap + p.test <= size:
        yield (
            0 if p.mode == "anchored" else end - p.train,
            end,
            end + gap,
            end + gap + p.test,
        )
        end += p.test + p.embargo
