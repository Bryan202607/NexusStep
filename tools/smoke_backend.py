"""Test de fumée du backend empaqueté : python tools/smoke_backend.py <exe>
Vérifie : refus sans jeton (code 2), démarrage, ligne d'état, /health, jeton exigé, connexion initiale, arrêt propre."""
from __future__ import annotations

import json
import os
import secrets
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request

READY = "NEXUSSTEP_READY "


def call(url: str, token: str | None = None, body: dict | None = None) -> tuple[int, dict]:
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, {}


def main(exe: str) -> int:
    env = {k: v for k, v in os.environ.items() if k != "NEXUSSTEP_TOKEN"}
    with tempfile.TemporaryDirectory() as data:
        env["NEXUSSTEP_DATA"] = data
        r = subprocess.run([exe], env=env, capture_output=True, text=True, timeout=60)
        assert r.returncode == 2, f"sans jeton le backend devait refuser (code 2), obtenu {r.returncode}"
        token = secrets.token_hex(32)
        p = subprocess.Popen([exe], env={**env, "NEXUSSTEP_TOKEN": token}, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                             stderr=subprocess.PIPE, text=True)
        try:
            line = p.stdout.readline()  # bloque jusqu'à la ligne d'état ; le délai global est celui de CI
            if not line.startswith(READY):
                try:
                    p.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    p.kill()
                    p.wait()
                err = p.stderr.read()
                raise AssertionError(f"ligne d'état absente : {line!r} ; code de sortie {p.returncode} ; stderr :\n{err}")
            base = f"http://127.0.0.1:{json.loads(line[len(READY):])['port']}"
            assert call(f"{base}/health")[0] == 200
            assert call(f"{base}/api/v1/system/version")[0] in (401, 403), "l'API doit exiger le jeton"
            code, info = call(f"{base}/api/v1/auth/login", token, {"username": "admin", "password": "admin"})
            assert code == 200 and info["must_change"], (code, info)
            code, _ = call(f"{base}/api/v1/auth/login", token, {"username": "admin", "password": "faux"})
            assert code in (400, 401, 403), code
            p.stdin.write("shutdown\n"); p.stdin.flush()
            assert p.wait(timeout=30) == 0, "arrêt propre attendu (code 0)"
        finally:
            if p.poll() is None:
                p.kill()
    print("backend OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1]))
