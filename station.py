"""Single loopback listener and filesystem-only shutdown."""

import argparse
import asyncio
import os
import socket
import time
import webbrowser
from pathlib import Path

import uvicorn

from apps.api.main import BASE, app

ROOT = Path(os.getenv("QUANTLAB_HOME", BASE / "local"))
STOP = ROOT / ".stop"
READY = ROOT / ".ready"


async def serve(browser):
    if not (BASE / "apps/web/dist/index.html").exists():
        raise SystemExit("Run npm run build first")
    with socket.socket() as sock:
        if os.name == "nt":
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        else:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("127.0.0.1", 8765))
        sock.listen()
        ROOT.mkdir(parents=True, exist_ok=True)
        READY.unlink(missing_ok=True)
        STOP.unlink(missing_ok=True)
        server = uvicorn.Server(
            uvicorn.Config(app, proxy_headers=False, access_log=False)
        )
        task = asyncio.create_task(server.serve(sockets=[sock]))
        try:
            while not server.started and not task.done():
                await asyncio.sleep(0.1)
            if not server.started:
                await task
                raise SystemExit("Startup failed")
            READY.touch()
            print("http://127.0.0.1:8765", flush=True)
            if browser:
                webbrowser.open("http://127.0.0.1:8765")
            while not task.done() and not STOP.exists():
                await asyncio.sleep(0.2)
            server.should_exit = True
            await task
        finally:
            READY.unlink(missing_ok=True)
            STOP.unlink(missing_ok=True)


def stop():
    if READY.exists():
        STOP.touch()
        for _ in range(100):
            if not READY.exists():
                return
            time.sleep(0.1)
        raise SystemExit("No shutdown confirmation. Check the station console.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["start", "stop"])
    parser.add_argument("--browser", action="store_true")
    parser.add_argument(
        "--iex", action="store_true", help="Prompt locally for market-data credentials"
    )
    args = parser.parse_args()
    if args.action == "stop":
        stop()
    else:
        from packages.equity.providers import configure

        configure(args.iex)
        asyncio.run(serve(args.browser))
