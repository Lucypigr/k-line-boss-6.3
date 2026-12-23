import secrets
import threading
import time
from copy import deepcopy
from typing import Literal

from pydantic import BaseModel, Field

from packages.data.quality import STEPS
from packages.strategy.schema import digest

from .book import (
    Journal,
    check_order,
    initial,
    marks,
    match,
    observe,
    pending,
    performance,
    reconcile,
)
from .signals import choices, decision, resolve
from .venue import Binance, Block, D, fresh, money, ms, require, rounded


class Command(BaseModel, extra="forbid", strict=True):
    action: Literal[
        "select", "refresh", "arm", "beat", "stop", "preview", "confirm", "cancel"
    ]
    session: str = ""
    mode: Literal["RESEARCH", "PAPER", "LIVE_MANUAL", "LIVE_AUTO"] = "RESEARCH"
    symbol: str = Field(default="BTCUSDT", pattern=r"^[A-Z0-9]{5,22}$")
    frame: Literal["1m", "5m", "15m", "1h", "4h", "1d"] = "1m"
    strategy: str = Field(default="", max_length=80)
    cap: int = Field(default=100, ge=1, le=100000)
    position: int = Field(default=500, ge=1, le=1000000)
    daily: int = Field(default=50, ge=1, le=100000)
    exposure: int = Field(default=100, ge=1, le=100)
    principal: int = Field(default=100500, ge=1, le=100500)
    loss: int = Field(default=50, ge=1, le=100000)
    side: Literal["BUY", "SELL"] = "BUY"
    qty: str = Field(default="0", pattern=r"^\d{1,12}(\.\d{1,12})?$")
    price: str = Field(default="0", pattern=r"^\d{1,12}(\.\d{1,12})?$")
    tif: Literal["GTC", "IOC"] = "IOC"
    token: str = ""
    approval: str = ""


def reason(e):
    return (
        str(e) if isinstance(e, Block) else "資料或連線異常，已停止，請核對交易所帳戶"
    )


class Desk:
    def __init__(self, root, venue=None, profile="PAPER", public=None):
        self.root = root
        self.store = Journal(root)
        self.venue = venue
        self.profile = profile
        self.public = public or Binance()
        self.lock = threading.RLock()
        self.quit = threading.Event()
        self.halt = threading.Event()
        self.reset()

    def reset(self):
        self.halt.set()
        self.session = secrets.token_hex(16)
        self.active = False
        self.code = self.ticket = self.b = self.q = self.spec = None
        self.assets = {}
        self.checked = 0
        self.c = Command(action="select")
        self.uid = ""
        self.signed = False
        self.warning = ""

    def start(self):
        self.store.start()
        self.thread = threading.Thread(target=self.monitor, daemon=True)
        self.thread.start()

    def close(self):
        self.halt.set()
        self.quit.set()
        self.thread.join()
        if self.active:
            self.stop("工作站關閉")
        self.store.lock.close()

    def monitor(self):
        while not self.quit.wait(3):
            with self.lock:
                if self.active:
                    try:
                        self.guard()
                        self.tick()
                    except Exception as e:  # noqa: BLE001
                        self.stop(reason(e))

    def guard(self):
        require(
            self.active and not self.halt.is_set() and time.monotonic() < self.deadline,
            "操作頁連線中斷或已停止",
        )

    def save(self):
        if self.b:
            self.store.write(self.key, self.b)

    def stop(self, message):
        self.halt.set()
        self.active = False
        self.ticket = self.code = None
        self.warning = message
        if self.b:
            if not self.signed and pending(self.b):
                pending(self.b)["status"] = "CANCELED"
            self.b["alerts"].append(dict(at=ms(), message=message))
            self.save()

    def select(self, c):
        self.stop("切換帳戶，已停止")
        self.reset()
        if c.mode == "RESEARCH":
            return
        require(c.cap <= c.position, "單筆金額不可高於持倉上限")
        require(
            c.mode == "PAPER" or c.mode == self.profile,
            "實盤未開放，須由本機終端機啟用對應後端",
        )
        self.signed = c.mode != "PAPER" or self.profile == "TESTNET"
        self.gateway = self.venue if self.signed else self.public
        self.spec = resolve(self.root, c)
        identity = digest(
            dict(
                symbol=c.symbol,
                strategy=c.strategy,
                spec=self.spec.model_dump(mode="json") if self.spec else None,
                cap=c.cap,
                position=c.position,
                loss=c.loss,
                version=1,
                **c.model_dump(
                    include={"daily", "exposure", "principal"}, exclude_defaults=True
                ),
            )
        )
        paper = "paper:" + (identity if self.spec else c.symbol)
        if c.mode == "LIVE_AUTO":
            proof = self.store.read(paper)
            require(
                proof
                and proof["rounds"]
                and not pending(proof)
                and not D(proof["position"])
                and proof["identity"] == identity,
                "同版策略與風控須先完成本機模擬進出場並平倉",
            )
        if self.signed:
            require(
                self.gateway and self.gateway.test == (self.profile == "TESTNET"),
                "帳戶環境不符",
            )
        self.q = self.gateway.quote(c.symbol)
        fresh(self.q)
        cash = "10000"
        self.key = paper
        if self.signed:
            self.uid, self.assets = self.gateway.account()
            self.key = ("test:" if self.gateway.test else "live:") + self.uid
            cash = self.balance(self.q["quote"])
        b = self.store.read(self.key)
        if b:
            require(
                b["symbol"] == c.symbol
                and (
                    not self.signed or b["identity"] == identity and b["mode"] == c.mode
                ),
                "專用帳戶已綁定其他策略、商品、模式或限額",
            )
        else:
            if self.signed:
                require(
                    not D(self.balance(self.q["base"]))
                    and D(cash) > 0
                    and not self.gateway.open_orders(c.symbol),
                    "首次連接須為無掛單、無基礎幣且有報價幣的專用帳戶",
                )
            b = initial(c.symbol, cash, identity) | dict(mode=c.mode)
        if not self.signed and pending(b):
            pending(b)["status"] = "CANCELED"
            b["alerts"].append(dict(at=ms(), message="復原時取消先前模擬掛單"))
        self.b = b
        self.c = c.model_copy(update=dict(approval="", token="", session=""))
        self.sync()
        observe(b, self.q, c.daily)
        self.save()
        self.challenge()

    def challenge(self):
        if self.signed:
            self.code = secrets.token_hex(6)
            self.expiry = time.monotonic() + 90
            print(
                "QuantLab",
                self.c.mode,
                self.uid,
                self.c.symbol,
                self.c.strategy,
                "單筆/倉位/損失",
                self.c.cap,
                self.c.position,
                self.c.loss,
                "日損/曝險%/單筆風險",
                self.c.daily,
                self.c.exposure,
                self.c.principal,
                "本次啟用確認碼",
                self.code,
                flush=True,
            )

    def balance(self, asset):
        a = self.assets.get(asset, dict(free="0", locked="0"))
        require(not D(a["locked"]), "帳戶有凍結資金，請先查核委託")
        return a["free"]

    def sync(self):
        if self.signed:
            reconcile(self.b, self.q, self.gateway)
            self.save()
            uid, self.assets = self.gateway.account()
            require(
                uid == self.uid
                and not self.gateway.open_orders(self.c.symbol)
                and not pending(self.b),
                "有未結或未知委託，禁止重送",
            )
            require(
                D(self.balance(self.q["base"])) == D(self.b["position"])
                and D(self.balance(self.q["quote"])) == D(self.b["cash"]),
                "交易所與帳本餘額不一致，請人工核帳",
            )

            self.checked = ms()

    def risk(self):
        fresh(self.q)
        previous = self.b.get("daily", {}).copy()
        d = observe(self.b, self.q, self.c.daily)
        if d != previous:
            self.save()
        if d["locked"]:
            self.stop("已達每日虧損上限，當日鎖定，不自動平倉")
            raise Block(self.warning)
        m = marks(self.b, self.q)
        require(D(m["pnl"]) > -self.c.loss, "已達最大損失，停止送單，請人工管理持倉")

    def quote(self):
        q = self.gateway.quote(self.c.symbol)
        require(
            q["symbol"] == self.c.symbol
            and q["base"] == self.q["base"]
            and q["quote"] == self.q["quote"]
            and q["update"] >= self.q["update"],
            "商品或深度序號異常",
        )
        self.q = q
        self.risk()

    def arm(self, c):
        require(not self.active and self.b, "請先選擇帳戶")
        if self.signed:
            token, self.code = self.code, None
            require(
                token
                and time.monotonic() < self.expiry
                and secrets.compare_digest(token, c.approval),
                "確認碼失效，請重新連接",
            )
        if self.c.mode == "LIVE_AUTO":
            require(resolve(self.root, self.c) == self.spec, "策略驗證不符")
        self.sync()
        self.quote()
        if self.spec:
            data = self.gateway.bars(self.spec)
            decision(data, self.spec)
            self.b["last"] = int(data.index[-1])
            self.b["signal"] = "等待新收盤"
        require(not self.halt.is_set(), "啟用已取消")
        self.b["events"].append(
            dict(
                at=ms(),
                mode=self.c.mode,
                strategy=self.c.strategy,
                cap=self.c.cap,
                position=self.c.position,
                loss=self.c.loss,
                daily=self.c.daily,
                exposure=self.c.exposure,
                principal=self.c.principal,
                checked=self.checked,
            )
        )
        self.save()
        self.deadline = time.monotonic() + 25
        self.warning = ""
        self.active = True

    def order(self, side, qty, price, tif, bar=0):
        require(not self.signed or tif == "IOC", "交易所僅允許 IOC 限價")
        o = dict(
            id="ql" + secrets.token_hex(14),
            symbol=self.c.symbol,
            side=side,
            qty=qty,
            limit=price,
            tif=tif,
            filled="0",
            status="UNKNOWN",
            at=ms(),
            bar=bar,
        )
        check_order(self.b, self.q, self.c, o)
        return o

    def send(self, o):
        self.guard()
        self.risk()
        check_order(self.b, self.q, self.c, o)
        self.b["orders"].append(o)
        self.save()
        if self.signed:
            self.risk()
            self.guard()
            if self.c.mode == "LIVE_AUTO":
                require(resolve(self.root, self.c) == self.spec, "策略驗證已變更")
                self.guard()
                self.risk()
            self.gateway.submit(o)
            self.sync()
            require(o["status"] != "REJECTED", "交易所拒單")
        else:
            o["status"] = "NEW"
            match(self.b, self.q)
        self.save()
        self.quote_after_fill()

    def quote_after_fill(self):
        day = observe(self.b, self.q, self.c.daily)
        self.save()
        if day["locked"]:
            self.stop("已達每日虧損上限，當日鎖定，不自動平倉")
        elif D(marks(self.b, self.q)["pnl"]) <= -self.c.loss:
            self.stop("已達最大損失，仍須人工管理持倉")

    def tick(self):
        if self.signed and ms() - self.checked >= 60000:
            self.sync()
        self.quote()
        self.guard()
        if not self.signed and pending(self.b):
            match(self.b, self.q)
            self.save()
            self.quote_after_fill()
        if not self.spec or not self.active:
            return
        b, s = self.b, self.spec
        step = STEPS[s.frame]
        if ms() // 1000 < b["last"] + 2 * step:
            return
        data = self.gateway.bars(s)
        t = int(data.index[-1])
        require(t == b["last"] + step, "收盤資料中斷，禁止追單")
        action = decision(data, s)
        b.update(last=t, signal={1: "進場", 0: "出場", -1: "觀望"}[action])
        self.save()
        self.sync()
        self.quote()
        require(ms() // 1000 - t - step <= 20, "訊號延遲過高")
        q = self.q
        p = s.program
        holding = D(b["position"]) >= D(q["step"])
        fills = b["fills"]
        if holding:
            if action != 0 and not (
                p and p.maxHold and t - fills[-1]["bar"] >= p.maxHold * step
            ):
                return
            qty = rounded(
                min(D(b["position"]), D(self.c.cap) / D(q["bid"])), D(q["step"])
            )
            o = self.order("SELL", money(qty), q["bid"], "IOC", t)
        elif action == 1:
            if (
                p
                and fills
                and (
                    t - fills[-1]["bar"] <= p.cooldown * step
                    or (
                        p.perDay
                        and sum(
                            f["side"] == "BUY" and f["bar"] // 86400 == t // 86400
                            for f in fills
                        )
                        >= p.perDay
                    )
                )
            ):
                return
            budget = min(
                D(self.c.cap),
                D(b["cash"]) * D(str(s.size)) / 100,
                D(b["cash"]) / D("1.005"),
            )
            qty = rounded(budget / D(q["ask"]), D(q["step"]))
            o = self.order("BUY", money(qty), q["ask"], "IOC", t)
        else:
            return
        self.send(o)

    def run(self, c):
        if c.action == "stop" and c.session == self.session:
            self.halt.set()
        with self.lock:
            require(c.session == self.session, "工作階段已變更，請重新載入")
            if c.action == "select":
                try:
                    self.select(c)
                except Exception as e:  # noqa: BLE001
                    self.reset()
                    self.warning = reason(e)
                    raise Block(self.warning) from None
                return
            if c.action == "stop":
                self.stop("手動停止，不會自動平倉")
                self.session = secrets.token_hex(16)
                return
            require(self.b, "請先選擇帳戶")
            try:
                if c.action == "arm":
                    self.halt.clear()
                    self.arm(c)
                    self.guard()
                elif c.action == "refresh":
                    self.sync()
                    self.quote()
                else:
                    self.guard()
                    if c.action == "beat":
                        self.deadline = time.monotonic() + 25
                    elif c.action == "cancel":
                        o = pending(self.b)
                        require(o and o["id"] == c.token, "無相符未結單")
                        if self.signed:
                            self.gateway.lookup(o, True)
                            self.sync()
                        else:
                            o["status"] = "CANCELED"
                        self.save()
                    elif c.action == "preview":
                        require(not self.spec, "策略專用帳戶禁止人工混單")
                        self.ticket = None
                        self.sync()
                        self.quote()
                        self.ticket = self.order(c.side, c.qty, c.price, c.tif)
                    elif c.action == "confirm":
                        o, self.ticket = self.ticket, None
                        require(
                            o and o["id"] == c.token and 0 <= ms() - o["at"] <= 15000,
                            "委託預覽逾時或已使用",
                        )
                        if self.signed:
                            require(
                                c.approval
                                == f"{o['side']} {o['symbol']} {o['qty']} @ {o['limit']}",
                                "請逐筆確認方向、商品、數量及限價",
                            )
                        self.sync()
                        self.quote()
                        self.send(o)
            except Exception as e:  # noqa: BLE001
                if (
                    isinstance(e, Block)
                    and c.action in ("preview", "confirm")
                    and self.b
                ):
                    self.b["alerts"].append(
                        dict(at=ms(), message="委託檢查異常 · " + reason(e))
                    )
                    self.save()
                if (
                    not isinstance(e, Block)
                    or c.action not in ("preview", "confirm")
                    or self.signed
                    or pending(self.b)
                ):
                    self.stop(reason(e))
                raise Block(reason(e)) from None

    def view(self):
        with self.lock:
            b = self.b
            return dict(
                session=self.session,
                profile=self.profile,
                mode=self.c.mode,
                active=self.active and not self.halt.is_set(),
                signed=self.signed,
                account=self.uid[-4:],
                assets=self.assets,
                checked=self.checked,
                warning=self.warning,
                config=self.c.model_dump(
                    include={
                        "symbol",
                        "strategy",
                        "frame",
                        "position",
                        "loss",
                        "cap",
                        "principal",
                        "daily",
                        "exposure",
                    }
                ),
                quote=self.q,
                marks=marks(b, self.q) if b else None,
                performance=performance(b) if b else None,
                book=deepcopy(b),
                ticket=deepcopy(self.ticket),
                choices=[
                    dict(
                        id=k,
                        name=n,
                        symbol=s.symbol if s else "",
                        frame=s.frame if s else "",
                    )
                    for k, (n, s) in choices(self.root).items()
                ],
            )
