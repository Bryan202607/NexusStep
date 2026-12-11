"""Migrations du schéma SQLite. Chaque migration est transactionnelle et ne touche pas aux tables signées
(accounts, records) sauf si elle les resigne explicitement : le manifeste détecterait sinon une falsification."""
from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Callable

Migration = Callable[[sqlite3.Connection], None]

# {version cible: fonction}. La version 1 est le schéma de base (0.4.0 à 0.8.0) : rien à faire.
MIGRATIONS: dict[int, Migration] = {}


class MigrationError(RuntimeError):
    pass


def current_version(conn: sqlite3.Connection) -> int:
    row = conn.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()
    return int(row[0]) if row else 1  # base antérieure à ce mécanisme = schéma de base


def target_version() -> int:
    return max([1, *MIGRATIONS])


def migrate(db_path: str | Path, migrations: dict[int, Migration] | None = None) -> tuple[int, int]:
    """Applique les migrations manquantes, une transaction chacune. Renvoie (version avant, version après).
    Toute erreur annule la migration en cours et lève MigrationError : l'appelant restaure la sauvegarde."""
    plan = MIGRATIONS if migrations is None else migrations
    conn = sqlite3.connect(db_path, isolation_level=None)
    try:
        before = version = current_version(conn)
        if version > max([1, *plan]):
            raise MigrationError(f"Base en version {version}, plus récente que l'application ({max([1, *plan])}).")
        for target in sorted(v for v in plan if v > version):
            try:
                conn.execute("BEGIN IMMEDIATE")
                plan[target](conn)
                conn.execute("INSERT OR REPLACE INTO meta VALUES('schema_version', ?)", (str(target),))
                conn.execute("COMMIT")
            except Exception as exc:
                conn.execute("ROLLBACK")
                raise MigrationError(f"Migration vers {target} échouée : {exc}") from exc
            version = target
        if before == 1 and version == 1 and conn.execute("SELECT 1 FROM meta WHERE key='schema_version'").fetchone() is None:
            conn.execute("INSERT INTO meta VALUES('schema_version', '1')")
        return before, version
    finally:
        conn.close()
