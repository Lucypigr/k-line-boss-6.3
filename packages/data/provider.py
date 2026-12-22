"""Market data contract. All instants must be timezone-aware."""

from collections.abc import Iterable
from decimal import Decimal
from typing import Literal, Protocol

from pydantic import AwareDatetime, BaseModel

Market = Literal["TW", "US", "CRYPTO"]


class Bar(BaseModel):
    instrument: str
    venue: str
    currency: str
    timeframe: str
    opened_at: AwareDatetime
    available_at: AwareDatetime
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: Decimal


class Provider(Protocol):
    source: str
    market: Market

    def bars(
        self, instrument: str, timeframe: str, start: AwareDatetime, end: AwareDatetime
    ) -> Iterable[Bar]:
        """Return bars for [start, end) in UTC."""
        ...


class TradingCalendar(Protocol):
    def is_open(self, instant: AwareDatetime) -> bool: ...


class CorporateActions(Protocol):
    def events(
        self, instrument: str, start: AwareDatetime, end: AwareDatetime
    ) -> Iterable[dict]: ...


CALENDARS = {"CRYPTO": "UTC-24x7", "TW": "Asia/Taipei", "US": "America/New_York"}
