"""Public REST only. Match in an isolated temporary directory."""

from pathlib import Path
from tempfile import TemporaryDirectory

from apps.api.trading import Command, Desk
from apps.api.trading.signals import decision
from apps.api.trading.venue import Binance, D, money, ms, rounded


def smoke(test):
    with TemporaryDirectory() as root:
        from apps.api.evidence import setup_evidence
        from apps.api.store import migrate

        migrate(Path(root))
        setup_evidence(Path(root))
        desk = Desk(Path(root), public=Binance(test=test))
        desk.start()

        def run(action, **kwargs):
            desk.run(Command(action=action, session=desk.session, **kwargs))

        try:
            run("select", mode="PAPER")
            print("testnet" if test else "public", desk.q, flush=True)
            run("arm")
            for side in ("BUY", "SELL"):
                q = desk.q
                qty = (
                    money(rounded(D(50) / D(q["ask"]), D(q["step"])))
                    if side == "BUY"
                    else desk.b["position"]
                )
                price = money(
                    rounded(
                        D(q["ask"]) * D("1.002")
                        if side == "BUY"
                        else D(q["bid"]) * D(".998"),
                        D(q["tick"]),
                    )
                )
                run("preview", side=side, qty=qty, price=price)
                run("confirm", token=desk.ticket["id"])
                print(
                    desk.b["orders"][-1],
                    desk.b["cash"],
                    desk.b["position"],
                    desk.b["fees"],
                    flush=True,
                )
            run("select", mode="PAPER", strategy="EMA")
            data = desk.gateway.bars(desk.spec)
            print(ms(), len(data), data.index[-1], decision(data, desk.spec))
        finally:
            desk.close()


if __name__ == "__main__":
    for test in [False, True]:
        try:
            smoke(test)
        except ValueError as e:
            print("BLOCKED", e)
