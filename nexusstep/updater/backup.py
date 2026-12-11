from __future__ import annotations

import hashlib
import json
import shutil
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

PRESERVED = ("nexusstep.db", "nexusstep.anchor", "config.yaml")  # noms par défaut ; la base configurée a la priorité

PRESERVED_DIRS = ("calibration_data", "pki")


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _copy_db(src: Path, dst: Path) -> None:
    """Copie cohérente d'une base SQLite (API de sauvegarde : fonctionne même si un journal WAL existe)."""
    a, b = sqlite3.connect(src), sqlite3.connect(dst)
    try:
        a.backup(b)
    finally:
        b.close()
        a.close()


def create_backup(data_dir: Path, backups_dir: Path, version: str, db_name: str = "nexusstep.db") -> Path:
    """Sauvegarde horodatée des données dans backups_dir/<version>-<horodatage>/ avec un manifeste d'empreintes."""
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    dest = backups_dir / f"{version}-{stamp}"
    dest.mkdir(parents=True)
    manifest: dict[str, str] = {}
    for name in (db_name, Path(db_name).with_suffix(".anchor").name, "config.yaml"):  # base, ancre associée, configuration
        src = data_dir / name
        if not src.exists():
            continue
        if name.endswith(".db"):
            _copy_db(src, dest / name)
        else:
            shutil.copy2(src, dest / name)
        manifest[name] = _sha(dest / name)
    for name in PRESERVED_DIRS:
        src = data_dir / name
        if src.is_dir():
            shutil.copytree(src, dest / name)
            for f in sorted((dest / name).rglob("*")):
                if f.is_file():
                    manifest[f.relative_to(dest).as_posix()] = _sha(f)
    (dest / "manifest.json").write_text(json.dumps({"version": version, "files": manifest}, indent=1), encoding="utf-8")
    return dest


def restore_backup(backup: Path, data_dir: Path) -> None:
    """Restaure les données après vérification des empreintes ; refuse une sauvegarde altérée."""
    meta = json.loads((backup / "manifest.json").read_text(encoding="utf-8"))
    for rel, digest in meta["files"].items():
        if not (backup / rel).is_file() or _sha(backup / rel) != digest:
            raise ValueError(f"Sauvegarde altérée : {rel}")
    for rel in meta["files"]:
        target = data_dir / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(backup / rel, target)
