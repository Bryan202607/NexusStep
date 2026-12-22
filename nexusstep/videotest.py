"""Test vidéo : le vrai moteur (détection 2D, triangulation, mesures, balance, comparaison aux vrais profils) appliqué à des vidéos
déjà enregistrées, une par caméra. C'est un second mode test : le magasin est en lecture seule, aucun passage n'est écrit au journal
officiel, aucune session officielle n'est ouverte et le résultat ne peut jamais ouvrir quoi que ce soit."""
from __future__ import annotations

import dataclasses
from pathlib import Path

import cv2

from .backends import StoreBackend
from .calibration.store import CalibrationStore
from .config import CameraConfig, Config
from .fusion3d import Rig
from .live import LiveCapture
from .orchestrator import Orchestrator
from .backends import LocalSkeleton

EXTENSIONS = (".mp4", ".avi", ".mov", ".mkv", ".webm", ".m4v", ".wmv")
MIN_SKEW_MS = 120.0  # des fichiers lus en parallèle ne démarrent pas au même instant qu'une caméra synchronisée


class VideoError(ValueError):
    """Vidéo inutilisable (introuvable, illisible, mauvaise résolution...) : le message est affiché tel quel."""


class ReadOnlyStore:
    """Profils, balance et règles réels, en lecture seule. Les passages sont gardés en mémoire pour l'affichage seulement."""

    def __init__(self, real: StoreBackend) -> None:
        self._real, self.log = real, []

    def load_profiles(self):
        return self._real.load_profiles()

    def get_balance(self):
        return self._real.get_balance()

    def get_rules(self):
        return self._real.get_rules()

    def log_passage(self, decision, note: str = "") -> None:
        self.log.append((decision.green, decision.user_id or decision.nearest, note))  # jamais en base

    def start_session(self) -> None:
        pass

    def stop_session(self) -> None:
        pass


def clean_path(raw: str) -> Path:
    """Accepte le chemin collé depuis l'Explorateur (« Copier en tant que chemin » ajoute des guillemets)."""
    text = str(raw or "").strip().strip('"').strip("'").strip()
    if not text:
        raise VideoError("Indiquez le chemin du fichier vidéo.")
    return Path(text).expanduser()


def probe_video(raw_path: str) -> dict:
    """Vérifie qu'une vidéo s'ouvre et lit une image : résolution, cadence, durée."""
    p = clean_path(raw_path)
    if p.suffix.lower() not in EXTENSIONS:
        raise VideoError("Format non pris en charge (" + ", ".join(EXTENSIONS) + ").")
    if not p.is_file():
        raise VideoError(f"Fichier introuvable : {p}")
    cap = cv2.VideoCapture(str(p))
    try:
        if not cap.isOpened():
            raise VideoError("Impossible d'ouvrir cette vidéo (codec non pris en charge ?).")
        ok, frame = cap.read()
        if not ok or frame is None:
            raise VideoError("Cette vidéo ne contient aucune image lisible.")
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        return {"path": str(p), "name": p.name, "width": int(frame.shape[1]), "height": int(frame.shape[0]),
                "fps": round(fps, 2), "frames": n, "seconds": round(n / fps, 1) if fps > 0 and n > 0 else None}
    finally:
        cap.release()


def build_video(cfg: Config, real_store: StoreBackend, files: dict[str, str], detector=None) -> Orchestrator:
    """Orchestrateur de test vidéo. `files` : {id de caméra de la configuration -> chemin de la vidéo}, 2 caméras au minimum.
    Utilise la calibration enregistrée de ces caméras : une vidéo doit avoir la résolution de la calibration."""
    ids = [c.id for c in cfg.cameras]
    unknown = [k for k in files if k not in ids]
    if unknown:
        raise VideoError("Caméra inconnue : " + ", ".join(unknown))
    if len(files) < 2:
        raise VideoError("Au moins 2 vidéos (2 caméras) sont nécessaires pour reconstruire la 3D.")
    cams, sizes = [], {}
    for cid, raw in files.items():
        info = probe_video(raw)
        cams.append(CameraConfig(cid, info["path"]))
        sizes[cid] = (info["width"], info["height"])
    try:
        rig = Rig.from_store(CalibrationStore(cfg.calibration_dir), [c.id for c in cams])
    except (FileNotFoundError, ValueError, KeyError) as exc:
        raise VideoError(f"Caméra non calibrée : calibrez d'abord {', '.join(c.id for c in cams)} ({type(exc).__name__}).") from None
    for cid, cam in rig.cameras.items():
        if tuple(cam.size) != sizes[cid]:
            raise VideoError(f"{cid} : vidéo en {sizes[cid][0]}x{sizes[cid][1]}, calibration en {cam.size[0]}x{cam.size[1]}. "
                             "Une vidéo doit avoir la résolution utilisée pour calibrer la caméra.")
    if detector is None:
        from .pose2d import PoseDetector
        if not cfg.pose_model.is_file():
            raise VideoError(f"Modèle de pose absent : {cfg.pose_model}")
        detector = PoseDetector(cfg.pose_model, cfg.pose_conf)
    capture = LiveCapture(cams, detector, max(cfg.max_skew_ms, MIN_SKEW_MS), {c: tuple(r.size) for c, r in rig.cameras.items()},
                          preview=cfg.preview)
    return Orchestrator(ReadOnlyStore(real_store), capture, LocalSkeleton(rig))
