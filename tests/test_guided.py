"""Guided mode must not promote development results or unlock final data."""

from datetime import date

import pytest
from pydantic import ValidationError

from apps.api import experiments
from apps.api.guided import Request, recipe
from packages.research.space import build, validate_axes
from packages.validation.model import Protocol


def request(key="EMA", **changes):
    return Request(
        **(
            dict(
                market=dict(symbol="BTCUSDT", source="binance", frame="1h"),
                key=key,
                start="2024-01-01",
                end="2024-12-31",
                cash=100000,
            )
            | changes
        )
    )


def test_registered_programs_have_a_valid_guided_axis():
    for key in experiments.REGISTRY:
        plan, config = recipe(None, request(key))
        validate_axes(plan, {key: experiments.resolve(None, key)})
        assert 2 <= len(set(plan.axes[0].values)) == plan.top == plan.trials
        for value in plan.axes[0].values:
            build(
                plan,
                experiments.resolve(None, key),
                dict(market=0, cost=0, family=key, params={plan.axes[0].path: value}),
            )
        protocol = Protocol(experiment=19, **config)
        assert protocol.seen and protocol.experiment == 19
        assert plan.start < plan.validation < plan.holdout < protocol.final < plan.end


def test_guided_recipe_is_reproducible():
    req = request()
    plan, config = recipe(None, req)
    assert (plan, config) == recipe(None, req)
    assert plan.validation == date(2024, 7, 2)
    assert plan.holdout == date(2024, 10, 1)
    assert plan.axes[0].path == "EMA.left.n"


def test_guided_does_not_allow_unlock_options():
    with pytest.raises(ValidationError):
        request(seen=False)
    with pytest.raises(ValueError, match="找不到策略"):
        recipe(None, request("Unknown"))


def test_guided_short_stock_period():
    with pytest.raises(ValueError, match="60 天"):
        recipe(
            None,
            request(
                market=dict(symbol="2330", source="eq-tw", frame="1d"), end="2024-02-01"
            ),
        )


def test_accept_m09_history_only_with_matching_engines():
    old = experiments.VERSIONS | dict(platform="0.9.0")
    assert experiments.compatible(old)
    assert not experiments.compatible(old | dict(engine="unknown"))
