"""Le backend démarre comme le fait l'application de bureau : processus fils, jeton par l'environnement, ligne d'état, arrêt par stdin."""
import json
import os
import subprocess
import sys

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("uvicorn")


def test_backend_process_starts_and_stops_cleanly(tmp_path):
    env = {**os.environ, "NEXUSSTEP_TOKEN": "t" * 40, "NEXUSSTEP_DATA": str(tmp_path / "data"), "PYTHONIOENCODING": "utf-8"}
    p = subprocess.Popen([sys.executable, "-m", "nexusstep.api"], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE, text=True, encoding="utf-8")
    try:
        line = p.stdout.readline()
        assert line.startswith("NEXUSSTEP_READY "), f"{line!r} / {p.stderr.read() if p.poll() is not None else ''}"
        assert json.loads(line.split(" ", 1)[1])["port"] > 0
        assert (tmp_path / "data" / "config.yaml").is_file()  # premier lancement : configuration créée
        p.stdin.write("shutdown\n")
        p.stdin.flush()
        assert p.wait(timeout=30) == 0
    finally:
        if p.poll() is None:
            p.kill()
