"""Reprise après mise à jour. Avant l'installation, l'application appelle `mark_pending` (après sauvegarde) ; au démarrage suivant,
`post_update` applique les migrations, vérifie l'intégrité et restaure les données si quelque chose ne va pas.
Limite : ce module ne peut restaurer que les DONNÉES ; revenir aux anciens binaires relève de l'installeur."""
from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Callable

from ..migrations import migrate
from .backup import restore_backup

log = logging.getLogger(__name__)
MARKER = "update_pending.json"
REPORT = "update_report.json"


def mark_pending(data_dir: Path, backup: Path, from_version: str, to_version: str, db_name: str = "nexusstep.db") -> None:
    (data_dir / MARKER).write_text(json.dumps({"backup": str(backup), "from": from_version, "to": to_version, "db": db_name}), encoding="utf-8")


def post_update(data_dir: Path, running_version: str, verify: Callable[[], list[str]], migrate_fn=migrate) -> dict:
    """{'status': 'none'|'ok'|'rolled_back'|'failed', ...}. Le rapport est écrit dans update_report.json (affiché à l'utilisateur)."""
    marker = data_dir / MARKER
    if not marker.exists():
        return {"status": "none"}
    info = json.loads(marker.read_text(encoding="utf-8"))
    backup, report = Path(info["backup"]), {"from": info["from"], "to": info["to"], "running": running_version}
    try:
        db = data_dir / info.get("db", "nexusstep.db")
        if db.exists():
            migrate_fn(db)
        problems = verify()
        if problems:
            raise RuntimeError("intégrité : " + " ; ".join(problems))
        report["status"] = "ok"
    except Exception as exc:
        report["error"] = f"{type(exc).__name__}: {exc}"
        try:
            restore_backup(backup, data_dir)
            report["status"] = "rolled_back"
        except Exception as exc2:  # sauvegarde conservée pour une restauration manuelle
            report["status"] = "failed"
            report["restore_error"] = f"{type(exc2).__name__}: {exc2}"
            log.critical("Restauration impossible : %s ; sauvegarde dans %s", exc2, backup)
    (data_dir / REPORT).write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
    if report["status"] != "failed":
        marker.unlink()  # en cas d'échec de restauration, le marqueur reste : la prochaine ouverture ne détruit rien
    return report
