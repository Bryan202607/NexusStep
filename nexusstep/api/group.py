"""Mode Groupé côté API : réglage du mode dans config.yaml, test de connexion à la machine 1, état des machines.
Pur Python (pas de FastAPI). Aucun secret ici : les certificats restent dans leur dossier, seul leur chemin est écrit."""
from __future__ import annotations

import json
import re
import ssl
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from ..net import pki
from ..net.wire import Client, NetError, RemoteError

CERT_FILES = ("node.crt", "node.key", "ca.crt")


def resolve_certs(certs: str | Path, config_dir: Path) -> Path:
    p = Path(certs)
    return p if p.is_absolute() else config_dir / p


def certs_missing(certs: Path) -> list[str]:
    return [f for f in CERT_FILES if not (certs / f).is_file()]


def validate_group(certs: str, host: str, port: int) -> None:
    if not certs.strip():
        raise ValueError("Indiquez le dossier des certificats de cette machine.")
    if not host.strip() or any(c.isspace() for c in host.strip()):
        raise ValueError("Adresse de la machine 1 invalide.")
    if not 1 <= int(port) <= 65535:
        raise ValueError("Le port doit être compris entre 1 et 65535.")


def rewrite_config(text: str, mode: str, group: dict | None) -> str:
    """Change `mode:` et, si `group` est fourni, le bloc `group:` ; le reste du fichier (commentaires compris) est conservé."""
    lines, out, i = text.splitlines(), [], 0
    seen_mode = seen_group = False
    block = lambda g: ["group:", f"  certs: {json.dumps(g['certs'])}", f"  db_host: {json.dumps(g['db_host'])}", f"  db_port: {int(g['db_port'])}"]
    while i < len(lines):
        ln = lines[i]
        if re.match(r"^mode\s*:", ln):
            out.append(f"mode: {mode}")
            seen_mode = True
            i += 1
        elif re.match(r"^group\s*:", ln):
            seen_group = True
            start = i
            i += 1
            while i < len(lines) and lines[i].startswith((" ", "\t")):
                i += 1
            out.extend(block(group) if group else lines[start:i])
        else:
            out.append(ln)
            i += 1
    if not seen_mode:
        out.append(f"mode: {mode}")
    if not seen_group and group:
        out.extend(block(group))
    return "\n".join(out) + "\n"


def probe(host: str, port: int, certs: Path, name: str) -> dict:
    """Atteint la machine en TLS mutuel. Une réponse « opération inconnue » prouve qu'elle est là et que les certificats sont acceptés."""
    t0 = time.perf_counter()
    try:
        ctx = pki.client_context(certs)
    except (OSError, ssl.SSLError, ValueError) as exc:
        return {"up": False, "ms": None, "error": f"certificats illisibles ({exc.__class__.__name__})"}
    try:
        Client(host, port, ctx, name, connect_timeout=1.5, call_timeout=3.0).call("ping")
    except RemoteError:
        pass
    except NetError as exc:
        return {"up": False, "ms": None, "error": str(exc)}
    return {"up": True, "ms": round((time.perf_counter() - t0) * 1000, 1), "error": None}


def probe_all(targets: list[tuple[str, str, int]], certs: Path) -> list[dict]:
    """[(rôle, hôte, port)] -> état de chaque machine, interrogées en parallèle."""
    with ThreadPoolExecutor(max_workers=max(1, len(targets))) as pool:
        results = list(pool.map(lambda t: probe(t[1], t[2], certs, t[0]), targets))
    return [{"role": r, "host": h, "port": p, **res} for (r, h, p), res in zip(targets, results)]
