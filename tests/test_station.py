import json
import os
import subprocess
import sys
import time
from urllib.request import urlopen


def test_start_stop_restart(tmp_path):
    env = dict(os.environ, QUANTLAB_HOME=str(tmp_path))
    for _ in range(2):
        process = subprocess.Popen([sys.executable, "station.py", "start"], env=env)
        try:
            for _ in range(150):
                if (tmp_path / ".ready").exists() or process.poll() is not None:
                    break
                time.sleep(0.1)
            assert process.poll() is None and (tmp_path / ".ready").exists()
            with urlopen("http://127.0.0.1:8765/api/health", timeout=5) as response:
                assert json.load(response) == {"status": "ok", "version": "0.6.0"}
            subprocess.run(
                [sys.executable, "station.py", "stop"], check=True, env=env, timeout=20
            )
            assert process.wait(10) == 0
            assert not (tmp_path / ".ready").exists()
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(10)
