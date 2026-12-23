"""Optional local-only signed connector. Never reads credentials from flags."""

import argparse
import getpass
import os
import sys
import warnings

import uvicorn

from ..main import BASE, create_app
from . import Desk
from .venue import Binance


def main():
    p = argparse.ArgumentParser()
    p.add_argument("profile", choices=["TESTNET", "LIVE_MANUAL", "LIVE_AUTO"])
    mode = p.parse_args().profile
    if not sys.stdin.isatty() or not sys.stdout.isatty() or os.getenv("CI"):
        raise SystemExit("請使用私人互動式終端機")
    warnings.simplefilter("error", getpass.GetPassWarning)
    if input("限專用現貨帳戶。確認地區與權限後輸入 " + mode + " > ") != mode:
        return
    key = getpass.getpass("API key > ").strip()
    secret = getpass.getpass("HMAC secret > ").strip()
    if not key or not secret:
        return
    root = BASE / "local"
    desk = Desk(root, Binance(test=mode == "TESTNET", credentials=(key, secret)), mode)
    uvicorn.run(
        create_app(root, desk),
        host="127.0.0.1",
        port=8765,
        proxy_headers=False,
        access_log=False,
    )


if __name__ == "__main__":
    main()
