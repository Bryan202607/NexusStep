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


def test_cors_preflight_for_tauri_origin():
    from fastapi.testclient import TestClient

    from nexusstep.api.main import create_app
    from nexusstep.api.settings import ApiSettings
    c = TestClient(create_app(ApiSettings(token="t" * 40)))
    h = {"Origin": "http://tauri.localhost", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type,x-session"}
    r = c.options("/api/v1/auth/login", headers=h)
    assert r.status_code == 200 and r.headers["access-control-allow-origin"] == "http://tauri.localhost"
    assert "access-control-allow-origin" not in c.options("/api/v1/auth/login", headers={**h, "Origin": "http://evil.example"}).headers
