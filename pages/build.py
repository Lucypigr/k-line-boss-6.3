"""Bundle only public strategy code. Never read local research or credentials."""

import json
import shutil
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from packages.strategy.registry import REGISTRY  # noqa: E402

out = root / "pages/dist"
subprocess.run(
    ["node_modules/.bin/vite", "build", "pages", "--base=./"], cwd=root, check=True
)
files = {"packages/__init__.py": ""}
for mod in (
    "data/quality indicators/engine indicators/registry indicators/pipeline "
    "backtest/model backtest/engine backtest/stats strategy/schema strategy/evaluate "
    "price_action/engine price_action/registry advanced/regime"
).split():
    path = Path("packages") / (mod + ".py")
    src = (root / path).read_text()
    if mod == "indicators/pipeline":
        src = src.replace("import duckdb", "").replace(
            "from packages.data.catalog import path_for", ""
        )
        src = src[: src.index("def load(")] + src[src.index("def resample(") :]
    if mod == "advanced/regime":
        src = src.replace(
            "    from packages.equity.store import adjusted",
            '    if "eq" in data.attrs: raise ValueError("Spot only")',
        )
    files[path.as_posix()] = src
    files[(path.parent / "__init__.py").as_posix()] = ""
code = (root / "pages/engine.py").read_text()
compile(code, "engine.py", "exec")
(out / "runtime.json").write_text(json.dumps(dict(files=files, code=code)))
version = json.loads((root / "package.json").read_text())["version"]
sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
(out / "release.json").write_text(
    json.dumps(
        dict(version=version, commit=sha, strategies=list(REGISTRY.values())),
        ensure_ascii=False,
    )
)
for name in ["LICENSE", "THIRD_PARTY_NOTICES.md", "apps/web/public/icon.svg"]:
    shutil.copy(root / name, out)
shutil.copytree(root / "apps/web/public/m09-1", out / "m09-1")
(out / ".nojekyll").touch()
