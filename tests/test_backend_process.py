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


def _options(app, origin: str) -> dict[str, str]:
    """Requête OPTIONS directe sur l'application ASGI (aucune dépendance de test supplémentaire)."""
    import asyncio

    async def run() -> dict[str, str]:
        headers = {"origin": origin, "access-control-request-method": "POST",
                   "access-control-request-headers": "authorization,content-type,x-session", "host": "127.0.0.1"}
        scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "OPTIONS", "path": "/api/v1/auth/login",
                 "raw_path": b"/api/v1/auth/login", "query_string": b"", "scheme": "http", "server": ("127.0.0.1", 80), "client": ("127.0.0.1", 1),
                 "root_path": "", "headers": [(k.encode(), v.encode()) for k, v in headers.items()]}
        out: dict[str, str] = {}

        async def receive():
            return {"type": "http.request", "body": b"", "more_body": False}

        async def send(msg):
            if msg["type"] == "http.response.start":
                out["status"] = str(msg["status"])
                out.update({k.decode(): v.decode() for k, v in msg["headers"]})

        await app(scope, receive, send)
        return out

    return asyncio.run(run())


def test_cors_preflight_for_tauri_origin():
    from nexusstep.api.main import create_app
    from nexusstep.api.settings import ApiSettings
    app = create_app(ApiSettings(token="t" * 40))
    ok = _options(app, "http://tauri.localhost")
    assert ok["status"] == "200" and ok["access-control-allow-origin"] == "http://tauri.localhost"
    assert "access-control-allow-origin" not in _options(app, "http://evil.example")
