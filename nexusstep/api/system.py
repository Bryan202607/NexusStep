"""Outils d'installation côté API (pur Python) : détection et réglage des caméras dans config.yaml, sauvegardes en archive zip
(avec restauration vérifiée), bilan de mise en service. Aucun secret ne sort d'ici : les sauvegardes restent sur disque."""
from __future__ import annotations

import json
import re
import secrets
import shutil
import sys
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

import cv2

from ..updater.backup import PRESERVED_DIRS, create_backup, restore_backup

BACKUP_DIR = "sauvegardes"
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,16}$")


# ---------------------------------------------------------------- caméras
def detect_cameras(max_index: int = 6, opener: Callable[[int], object] | None = None) -> list[dict]:
    """Essaie les index USB 0..max_index-1 : pour chacun qui répond, renvoie sa résolution. Long (jusqu'à 1-2 s par index absent)."""
    def default_open(i: int):
        return cv2.VideoCapture(i, cv2.CAP_DSHOW if sys.platform == "win32" else cv2.CAP_ANY)
    opener = opener or default_open
    found = []
    for i in range(max_index):
        cap = opener(i)
        try:
            if not cap.isOpened():
                continue
            ok, frame = cap.read()
            if ok and frame is not None:
                found.append({"index": i, "width": int(frame.shape[1]), "height": int(frame.shape[0])})
        finally:
            cap.release()
    return found


def clean_cameras(cams: list[dict]) -> list[dict]:
    """Valide la liste saisie : 2 à 8 caméras, identifiants uniques, source = index USB, URL ou fichier."""
    if not 2 <= len(cams) <= 8:
        raise ValueError("Il faut entre 2 et 8 caméras (2 minimum pour trianguler).")
    out, seen = [], set()
    for c in cams:
        cid = str(c.get("id", "")).strip()
        if not ID_RE.match(cid):
            raise ValueError(f"Identifiant de caméra invalide : « {cid} » (lettres, chiffres, - et _, 16 caractères maximum).")
        if cid in seen:
            raise ValueError(f"Identifiant en double : {cid}.")
        seen.add(cid)
        raw = c.get("source")
        src: int | str = raw if isinstance(raw, int) else str(raw if raw is not None else "").strip()
        if isinstance(src, str) and src.isdigit():
            src = int(src)
        if src == "" or (isinstance(src, int) and not 0 <= src <= 63):
            raise ValueError(f"Source manquante ou invalide pour {cid} (index USB 0-63, URL rtsp:// ou fichier vidéo).")
        if isinstance(src, str) and any(ch in src for ch in "\r\n"):
            raise ValueError(f"Source invalide pour {cid}.")
        entry: dict = {"id": cid, "source": src}
        for k in ("width", "height", "fps"):
            v = c.get(k)
            if v in (None, "", 0):
                continue
            if not isinstance(v, int) or isinstance(v, bool) or not 1 <= v <= 8192:
                raise ValueError(f"{k} invalide pour {cid}.")
            entry[k] = v
        out.append(entry)
    return out


def rewrite_cameras(text: str, cams: list[dict]) -> str:
    """Remplace le bloc `cameras:` de config.yaml ; le reste du fichier (commentaires compris) est conservé."""
    cams = clean_cameras(cams)
    block = ["cameras:"] + ["  - {" + ", ".join(f"{k}: {json.dumps(v)}" for k, v in c.items()) + "}" for c in cams]
    lines, out, i, seen = text.splitlines(), [], 0, False
    while i < len(lines):
        if re.match(r"^cameras\s*:", lines[i]):
            seen = True
            i += 1
            while i < len(lines) and (lines[i].startswith((" ", "\t", "-")) or not lines[i].strip()):
                i += 1
            out.extend(block + [""])
        else:
            out.append(lines[i])
            i += 1
    if not seen:
        out = block + [""] + out
    return "\n".join(out).rstrip("\n") + "\n"


# ---------------------------------------------------------------- sauvegardes
def _stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")


def create_archive(data_dir: Path, db_name: str, version: str, label: str = "sauvegarde") -> Path:
    """Archive zip dans <données>/sauvegardes : base, ancre, configuration, calibration et PKI, avec empreintes (manifest.json).
    Attention : l'archive contient la clé de l'autorité (pki/ca/ca.key) et la calibration : à garder en lieu sûr."""
    out = data_dir / BACKUP_DIR
    out.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix=".tmp-", dir=out))
    try:
        folder = create_backup(data_dir, work, version, db_name)
        target = out / f"NexusStep-{label}-{_stamp()}-{secrets.token_hex(2)}.zip"
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
            for f in sorted(folder.rglob("*")):
                if f.is_file():
                    z.write(f, f.relative_to(folder).as_posix())
        return target
    finally:
        shutil.rmtree(work, ignore_errors=True)


def list_archives(data_dir: Path) -> list[dict]:
    out = data_dir / BACKUP_DIR
    items = []
    for p in sorted(out.glob("NexusStep-*.zip"), reverse=True) if out.is_dir() else []:
        st = p.stat()
        items.append({"name": p.name, "size": st.st_size, "at": datetime.fromtimestamp(st.st_mtime, timezone.utc).isoformat(timespec="seconds")})
    return items


def archive_path(data_dir: Path, name: str) -> Path:
    """Chemin sûr d'une archive : nom simple, dans le dossier des sauvegardes, qui existe."""
    if name != Path(name).name or not re.fullmatch(r"NexusStep-[A-Za-z0-9_.-]+\.zip", name):
        raise ValueError("Nom de sauvegarde invalide.")
    p = data_dir / BACKUP_DIR / name
    if not p.is_file():
        raise ValueError("Sauvegarde introuvable.")
    return p


def _allowed(rel: str, db_name: str) -> bool:
    anchor = Path(db_name).with_suffix(".anchor").name
    return rel in (db_name, anchor, "config.yaml", "manifest.json") or any(rel.startswith(d + "/") for d in PRESERVED_DIRS)


def verify_archive(zip_path: Path, db_name: str) -> dict:
    """Ouvre l'archive sans rien restaurer : refuse les chemins dangereux et les fichiers inattendus, renvoie le manifeste."""
    try:
        with zipfile.ZipFile(zip_path) as z:
            names = z.namelist()
            for n in names:
                if n.startswith(("/", "\\")) or ".." in Path(n).parts or ":" in n:
                    raise ValueError("Archive refusée : chemin dangereux.")
            if "manifest.json" not in names:
                raise ValueError("Archive refusée : manifeste absent.")
            files = json.loads(z.read("manifest.json").decode("utf-8")).get("files", {})
            bad = [k for k in files if ".." in Path(k).parts or k.startswith(("/", "\\")) or ":" in k or not _allowed(k, db_name)]
            if bad:
                raise ValueError("Archive refusée : le manifeste désigne un fichier inattendu (" + bad[0] + ").")
            extra = [n for n in names if not n.endswith("/") and not _allowed(n, db_name)]
            if extra:
                raise ValueError("Archive refusée : fichier inattendu (" + extra[0] + ").")
            return {"files": sorted(files)}
    except zipfile.BadZipFile:
        raise ValueError("Archive illisible ou corrompue.") from None


def restore_archive(zip_path: Path, data_dir: Path, db_name: str) -> list[str]:
    """Restaure une archive vérifiée (empreintes comparées au manifeste). La base doit être fermée par l'appelant."""
    info = verify_archive(zip_path, db_name)
    work = Path(tempfile.mkdtemp(prefix=".restore-", dir=data_dir))
    try:
        with zipfile.ZipFile(zip_path) as z:
            z.extractall(work)
        restore_backup(work, data_dir)  # vérifie chaque empreinte avant d'écrire quoi que ce soit
        for leftover in (db_name + "-wal", db_name + "-shm"):
            (data_dir / leftover).unlink(missing_ok=True)  # journal de l'ancienne base : ne doit pas se rejouer sur la restaurée
        return info["files"]
    finally:
        shutil.rmtree(work, ignore_errors=True)
