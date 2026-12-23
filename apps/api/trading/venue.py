"""Spot REST v3. Fixed destinations, no redirects, no automatic POST retries."""

import hashlib
import hmac
import logging
import os
import sys
import time
from decimal import ROUND_DOWN, ROUND_UP
from decimal import Decimal as D
from urllib.parse import urlencode

import httpx

PUBLIC = "https://data-api.binance.vision"
TEST = "https://testnet.binance.vision"
LIVE = "https://api.binance.com"


class Block(ValueError):
    """Only user-safe diagnostic messages belong here."""


def require(condition, reason):
    if not condition:
        raise Block(reason)


def ms():
    return time.time_ns() // 1000000


def money(x):
    return format(D(x), "f")


def rounded(x, unit, up=False):
    return (x / unit).to_integral_value(rounding=ROUND_UP if up else ROUND_DOWN) * unit


def fresh(q):
    require(0 <= ms() - q["at"] <= 5000, "報價已逾 5 秒，請重新取得")


class Binance:
    def __init__(self, *, test=False, credentials=None):
        self.test = test
        self.url = TEST if test else LIVE if credentials else PUBLIC
        self._credentials = credentials
        self.blocked_until = 0
        self.rules = {}

    def request(self, path, params=None, method="GET", signed=False):
        require(time.monotonic() >= self.blocked_until, "交易所限速，暫停連線")
        args = dict(params or {})
        headers = {"Cache-Control": "no-cache"}
        if signed:
            require(self._credentials is not None, "未載入帳戶")
            require(
                self.test or not (os.environ.get("CI") or "pytest" in sys.modules),
                "測試環境禁止連接實盤",
            )
            key, secret = self._credentials
            args.update(recvWindow=5000, timestamp=ms())
            args["signature"] = hmac.new(
                secret.encode(), urlencode(args).encode(), hashlib.sha256
            ).hexdigest()
            headers["X-MBX-APIKEY"] = key
        try:
            # Signed URLs must never appear in HTTP client logging.
            if signed:
                for name in [
                    "httpx",
                    "httpcore",
                    "httpcore.http11",
                    "httpcore.connection",
                ]:
                    logging.getLogger(name).disabled = True
            with httpx.Client(
                timeout=4, follow_redirects=False, trust_env=not signed
            ) as client:
                r = client.request(
                    method, self.url + path, params=args, headers=headers
                )
            if r.status_code in (418, 429):
                self.blocked_until = time.monotonic() + max(
                    60, int(r.headers.get("Retry-After", 120))
                )
                raise Block("交易所限速，已停止請求")
            require(
                r.status_code == 200, "交易所未確認，請檢查連線、資格、時間及查單狀態"
            )
            return r.json()
        except (httpx.HTTPError, ValueError) as exc:
            if isinstance(exc, Block):
                raise
            raise Block("交易所連線或回應異常，請重新對帳") from None

    def info(self, symbol):
        cached = self.rules.get(symbol)
        if cached and 0 <= ms() - cached[0] < 60000:
            return cached[1]
        item = self.request("/api/v3/exchangeInfo", dict(symbol=symbol))["symbols"][0]
        require(
            item["symbol"] == symbol
            and item["status"] == "TRADING"
            and item["isSpotTradingAllowed"]
            and "LIMIT" in item["orderTypes"],
            "商品未開放現貨限價交易",
        )
        filters = {x["filterType"]: x for x in item["filters"]}
        lot = filters["LOT_SIZE"]
        price = filters["PRICE_FILTER"]
        amount = filters.get("NOTIONAL") or filters["MIN_NOTIONAL"]
        rules = dict(
            base=item["baseAsset"],
            quote=item["quoteAsset"],
            step=lot["stepSize"],
            tick=price["tickSize"],
            minQty=lot["minQty"],
            maxQty=lot["maxQty"],
            minPrice=price["minPrice"],
            maxPrice=price["maxPrice"],
            minimum=amount["minNotional"],
            maximum=amount.get("maxNotional", "0"),
        )
        self.rules[symbol] = (ms(), rules)
        return rules

    def quote(self, symbol):
        info = self.info(symbol)
        start = ms()
        depth = self.request("/api/v3/depth", dict(symbol=symbol, limit=5))
        now = self.request("/api/v3/time")["serverTime"]
        require(abs(ms() - now) < 3000, "交易所時間偏移過大")
        bid, bq = depth["bids"][0]
        ask, aq = depth["asks"][0]
        require(0 < D(bid) <= D(ask) and min(D(bq), D(aq)) > 0, "無可用買賣價")
        q = dict(
            info,
            symbol=symbol,
            bid=bid,
            ask=ask,
            bidQty=bq,
            askQty=aq,
            at=start,
            update=depth["lastUpdateId"],
            server=now,
        )
        fresh(q)
        return q

    def bars(self, spec):
        import pandas as pd

        from packages.data.quality import STEPS, clean

        step = STEPS[spec.frame]
        # Use the exchange clock before reading klines. A bar closing in flight
        # cannot become eligible simply because the response arrived later.
        now = self.request("/api/v3/time")["serverTime"] // 1000
        require(abs(now - ms() // 1000) <= 3, "交易所時鐘不符")
        rows = self.request(
            "/api/v3/klines", dict(symbol=spec.symbol, interval=spec.frame, limit=1000)
        )
        data, report = clean(rows, spec.frame, now=now)
        require(
            len(data) >= 200
            and report["input"] == report["accepted"] + report.get("unfinished", 0)
            and data[-1][0] + step == now // step * step
            and all(b[0] - a[0] == step for a, b in zip(data, data[1:], strict=False)),
            "已收盤行情不連續或暖機不足",
        )
        return (
            pd.DataFrame(
                data, columns=["timestamp", "open", "high", "low", "close", "volume"]
            )
            .set_index("timestamp")
            .astype(float)
        )

    def account(self):
        if not self.test:
            p = self.request("/sapi/v1/account/apiRestrictions", signed=True)
            require(
                p.get("ipRestrict") is True
                and p.get("enableReading") is True
                and p.get("enableSpotAndMarginTrading") is True
                and all(
                    p.get(k) is False
                    for k in (
                        "enableWithdrawals",
                        "enableInternalTransfer",
                        "permitsUniversalTransfer",
                        "enableMargin",
                        "enableFutures",
                    )
                )
                and not any(
                    p.get(k)
                    for k in (
                        "enableVanillaOptions",
                        "enablePortfolioMarginTrading",
                        "enableFixApiTrade",
                        "enableFastWithdrawSwitch",
                    )
                ),
                "限 IP 白名單、讀取及現貨權限，請移除提款、轉帳及其他權限",
            )
        a = self.request("/api/v3/account", signed=True)
        require(
            a.get("canTrade") and a.get("accountType") == "SPOT" and a.get("uid"),
            "現貨帳戶不可交易或缺少識別碼",
        )
        assets = {
            x["asset"]: dict(free=x["free"], locked=x["locked"])
            for x in a["balances"]
            if D(x["free"]) + D(x["locked"]) > 0
        }
        return str(a["uid"]), assets

    def open_orders(self, symbol):
        return self.request("/api/v3/openOrders", dict(symbol=symbol), signed=True)

    def submit(self, o):
        # Even a marketable order has an explicit worst acceptable price.
        return self.request(
            "/api/v3/order",
            dict(
                symbol=o["symbol"],
                side=o["side"],
                type="LIMIT",
                timeInForce=o["tif"],
                quantity=o["qty"],
                price=o["limit"],
                newClientOrderId=o["id"],
                newOrderRespType="RESULT",
            ),
            "POST",
            True,
        )

    def lookup(self, o, cancel=False):
        return self.request(
            "/api/v3/order",
            dict(symbol=o["symbol"], origClientOrderId=o["id"]),
            "DELETE" if cancel else "GET",
            True,
        )

    def fills(self, o, exchange_id):
        return self.request(
            "/api/v3/myTrades",
            dict(symbol=o["symbol"], orderId=exchange_id, limit=1000),
            signed=True,
        )
