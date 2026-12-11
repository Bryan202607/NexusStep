from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from ..migrations import MigrationError, migrate
from .backup import create_backup, restore_backup

log = logging.getLogger(__name__)


class UpdateError(RuntimeError):
    pass


@dataclass(frozen=True)
class UpdateResult:
    ok: bool
    from_version: str
    to_version: str
    backup: Path | None
    steps: tuple[str, ...]
    error: str | None = None
    rolled_back: bool = False


def run_update(data_dir: Path, from_version: str, to_version: str, *, stop: Callable[[], None],
               replace_binaries: Callable[[], None], rollback_binaries: Callable[[], None],
               verify: Callable[[], list[str]], restart: Callable[[], None],
               migrate_fn=migrate, db_name: str = "nexusstep.db") -> UpdateResult:
    """`stop` : sessions, caméras, backend, fermeture SQLite. `verify` : liste d'anomalies (vide = intègre).
    Après la sauvegarde, tout échec déclenche le retour arrière (binaires puis données)."""
    steps: list[str] = []
    backups = data_dir / "backups"
    db = data_dir / db_name
    try:
        stop()
        steps.append("arrêt")
        backup = create_backup(data_dir, backups, from_version, db_name)
        steps.append("sauvegarde")
    except Exception as exc:  # rien n'a encore changé : pas de retour arrière nécessaire
        log.error("Mise à jour abandonnée avant modification : %s", exc)
        return UpdateResult(False, from_version, to_version, None, tuple(steps), f"{type(exc).__name__}: {exc}")
    try:
        if db.exists():
            migrate_fn(db)
        steps.append("migrations")
        replace_binaries()
        steps.append("binaires")
        problems = verify()
        if problems:
            raise UpdateError("vérification d'intégrité échouée : " + " ; ".join(problems))
        steps.append("vérification")
        restart()
        steps.append("redémarrage")
        return UpdateResult(True, from_version, to_version, backup, tuple(steps))
    except Exception as exc:
        log.error("Mise à jour échouée (%s), retour arrière", exc)
        try:
            rollback_binaries()
            restore_backup(backup, data_dir)
            steps.append("retour arrière")
            rolled = True
        except Exception as exc2:  # le plus grave : la sauvegarde reste disponible pour une restauration manuelle
            log.critical("Retour arrière impossible : %s ; sauvegarde conservée dans %s", exc2, backup)
            rolled = False
        return UpdateResult(False, from_version, to_version, backup, tuple(steps), f"{type(exc).__name__}: {exc}", rolled)
