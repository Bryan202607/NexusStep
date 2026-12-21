"""Atelier caméras : aide au cadrage (netteté, exposition, jambes visibles) et calibration guidée (intrinsèques, extrinsèques),
avec contrôle de qualité. Pur Python/OpenCV (pas de FastAPI) : testé avec des caméras simulées.
Rien ici n'écrit au journal de passages ni ne touche à la biométrie : on ne fait que regarder les caméras et écrire la calibration."""
from __future__ import annotations

import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

import cv2
import numpy as np

from ..calibration.geometry import (CalibrationError, board_points, calibrate_intrinsics, check_frame_size, estimate_pose,
                                    find_corners)
from ..calibration.store import CalibrationStore
from ..capture import CameraGrabber
from ..config import Config
from ..fusion3d import CameraModel, Rig

ZONE = (0.18, 0.10, 0.82, 0.97)  # zone où les jambes doivent tenir (x0, y0, x1, y1, en fraction de l'image) : l'interface la dessine
MIN_MOVE_PX = 40.0               # déplacement moyen minimal de la mire entre deux vues retenues (image de 1280 px de large)
REPORT = "report.json"
HIP_L, HIP_R, KNEE_L, KNEE_R, ANK_L, ANK_R = 11, 12, 13, 14, 15, 16  # points COCO des jambes


class LabError(RuntimeError):
    """Action impossible dans l'état actuel (caméras fermées, calibration déjà en cours...)."""


# ---------------------------------------------------------------- analyses d'image (pures)
def frame_quality(bgr: np.ndarray) -> dict:
    """Netteté (variance du laplacien, image réduite à 640 px : comparable d'une caméra à l'autre), luminosité et saturation."""
    h, w = bgr.shape[:2]
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    if w > 640:
        gray = cv2.resize(gray, (640, round(h * 640 / w)), interpolation=cv2.INTER_AREA)
    sharp = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    bright = float(gray.mean())
    clipped = float((gray >= 250).mean() * 100)
    dark = float((gray <= 5).mean() * 100)
    hints = []
    if bright < 60 or dark > 40:
        hints.append("dark")
    if bright > 190 or clipped > 12:
        hints.append("bright")
    if sharp < 15:
        hints.append("blur")
    return {"sharp": round(sharp, 1), "bright": round(bright, 1), "clipped_pct": round(clipped, 1), "dark_pct": round(dark, 1), "hints": hints}


def legs_report(kp: np.ndarray | None, shape: tuple[int, ...], conf: float) -> dict:
    """Les deux jambes (hanches, genoux, chevilles) sont-elles vues, et bien cadrées dans la zone ZONE ?
    hint : ok | no_person | low_conf | cut_feet | too_far | too_close | off_center."""
    if kp is None:
        return {"visible": False, "hint": "no_person", "box": None}
    h, w = shape[:2]
    pts = kp[[HIP_L, HIP_R, KNEE_L, KNEE_R, ANK_L, ANK_R]]
    if float(pts[:, 2].min()) < conf:
        return {"visible": False, "hint": "low_conf", "box": None}
    x0, y0 = float(pts[:, 0].min()) / w, float(pts[:, 1].min()) / h
    x1, y1 = float(pts[:, 0].max()) / w, float(pts[:, 1].max()) / h
    box = [round(x0, 3), round(y0, 3), round(x1, 3), round(y1, 3)]
    if y1 > 0.985 or x0 < 0.01 or x1 > 0.99:
        hint = "cut_feet"
    elif y1 - y0 < 0.22:
        hint = "too_far"
    elif y1 - y0 > 0.80:
        hint = "too_close"
    elif not (ZONE[0] <= (x0 + x1) / 2 <= ZONE[2]) or y0 < ZONE[1] * 0.5:
        hint = "off_center"
    else:
        hint = "ok"
    return {"visible": True, "hint": hint, "box": box}


def verdict_intrinsics(rms: float) -> str:
    return "excellent" if rms <= 0.5 else "good" if rms <= 1.0 else "poor"


def verdict_triangulation(mm: float) -> str:
    return "excellent" if mm <= 6 else "good" if mm <= 15 else "poor"


# ---------------------------------------------------------------- calibration guidée
@dataclass
class Job:
    kind: str                      # intrinsics | extrinsics
    cameras: list[str]
    target: int
    halt: threading.Event = field(default_factory=threading.Event)
    thread: threading.Thread | None = None
    count: int = 0
    found: dict[str, bool] = field(default_factory=dict)
    coverage: list[list[bool]] = field(default_factory=lambda: [[False] * 3 for _ in range(3)])
    size: tuple[int, int] | None = None
    message: str = ""
    error: str | None = None
    done: bool = False             # assez de vues : prêt pour finish()
    views: list[np.ndarray] = field(default_factory=list)                  # intrinsèques : coins par vue
    sets: dict[str, list[np.ndarray]] = field(default_factory=dict)        # extrinsèques : coins par caméra
    last: np.ndarray | None = None


class CameraLab:
    """Ouvre les caméras de config.yaml (hors session de surveillance), sert aperçus et mesures, pilote la calibration."""

    def __init__(self, cfg: Config, grabber_factory: Callable = CameraGrabber, detector=None,
                 detector_factory: Callable | None = None) -> None:
        self.cfg = cfg
        self._factory = grabber_factory
        self._detector = detector
        self._detector_factory = detector_factory
        self._grabbers: dict[str, object] = {}
        self._lock = threading.Lock()
        self._annotated: dict[str, np.ndarray] = {}
        self._pose_cache: dict[str, tuple[int, dict]] = {}
        self.job: Job | None = None
        self.store = CalibrationStore(cfg.calibration_dir)

    # ----- ouverture
    @property
    def is_open(self) -> bool:
        return bool(self._grabbers)

    def open(self) -> list[str]:
        if self._grabbers:
            return list(self._grabbers)
        for cam in self.cfg.cameras:
            g = self._factory(cam)
            g.start()
            self._grabbers[cam.id] = g
        if self._detector is None and self._detector_factory is not None:
            try:
                self._detector = self._detector_factory()
            except Exception:  # modèle absent ou illisible : le cadrage fonctionne sans l'indicateur « jambes »
                self._detector = None
        return list(self._grabbers)

    def close(self) -> None:
        self.cancel()
        for g in self._grabbers.values():
            g.stop()
        self._grabbers.clear()
        self._annotated.clear()
        self._pose_cache.clear()

    def _latest(self, cam_id: str):
        g = self._grabbers.get(cam_id)
        return g.latest() if g is not None else None

    # ----- cadrage
    def analysis(self, pose: bool = True) -> dict:
        if not self._grabbers:
            raise LabError("Les caméras ne sont pas ouvertes.")
        cams = {}
        for cid, g in self._grabbers.items():
            item = g.latest()
            if item is None:
                cams[cid] = {"ok": False, "error": getattr(g, "last_error", "") or "aucune image"}
                continue
            image, _, seq = item
            entry = {"ok": True, "size": [int(image.shape[1]), int(image.shape[0])], "seq": int(seq), "quality": frame_quality(image), "legs": None}
            if pose and self._detector is not None:
                cached = self._pose_cache.get(cid)
                if cached and cached[0] == seq:
                    entry["legs"] = cached[1]
                else:
                    try:
                        legs = legs_report(self._detector.detect(image), image.shape, self.cfg.pose_conf)
                    except Exception as exc:
                        legs = {"visible": False, "hint": "error", "box": None, "error": f"{type(exc).__name__}"}
                    self._pose_cache[cid] = (seq, legs)
                    entry["legs"] = legs
            cams[cid] = entry
        return {"cameras": cams, "zone": list(ZONE), "pose_available": self._detector is not None}

    def jpeg(self, cam_id: str, max_width: int = 800, quality: int = 70) -> bytes:
        if not self._grabbers:
            raise LabError("Les caméras ne sont pas ouvertes.")
        if cam_id not in self._grabbers:
            raise KeyError(f"Caméra inconnue : {cam_id}")
        with self._lock:
            image = self._annotated.get(cam_id) if self.job is not None and not self.job.done else None
        if image is None:
            item = self._latest(cam_id)
            if item is None:
                raise LabError(f"{cam_id} : aucune image pour l'instant.")
            image = item[0]
        h, w = image.shape[:2]
        if w > max_width:
            image = cv2.resize(image, (max_width, round(h * max_width / w)), interpolation=cv2.INTER_AREA)
        ok, buf = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, quality])
        if not ok:
            raise LabError("Encodage JPEG impossible.")
        return buf.tobytes()

    # ----- calibration : démarrage / état / fin
    def start(self, kind: str, camera: str | None = None, count: int | None = None) -> dict:
        if not self._grabbers:
            raise LabError("Ouvrez d'abord les caméras.")
        if self.job is not None and not self.job.done and self.job.thread is not None and self.job.thread.is_alive():
            raise LabError("Une calibration est déjà en cours : terminez-la ou annulez-la.")
        if kind == "intrinsics":
            if camera not in self._grabbers:
                raise ValueError("Choisissez la caméra à calibrer.")
            job = Job("intrinsics", [camera], max(10, min(60, count or 25)))
        elif kind == "extrinsics":
            missing = [c for c in self._grabbers if not self._has_intrinsics(c)]
            if missing:
                raise CalibrationError("Calibrez d'abord les intrinsèques de : " + ", ".join(missing) + ".")
            job = Job("extrinsics", list(self._grabbers), max(3, min(40, count or 15)))
            job.sets = {c: [] for c in job.cameras}
        else:
            raise ValueError("Type de calibration inconnu.")
        job.found = {c: False for c in job.cameras}
        self.job = job
        job.thread = threading.Thread(target=self._intrinsics_loop if kind == "intrinsics" else self._extrinsics_loop,
                                      args=(job,), daemon=True, name=f"calib-{kind}")
        job.thread.start()
        return self.state()

    def _has_intrinsics(self, cam_id: str) -> bool:
        try:
            self.store.load_intrinsics(cam_id)
            return True
        except (FileNotFoundError, ValueError, KeyError):
            return False

    def cancel(self) -> None:
        j = self.job
        if j is not None:
            j.halt.set()
            if j.thread is not None and j.thread.is_alive() and j.thread is not threading.current_thread():
                j.thread.join(timeout=5.0)
        self.job = None
        self._annotated.clear()

    def state(self) -> dict:
        j = self.job
        if j is None:
            return {"active": False, "report": self.last_report()}
        return {"active": True, "kind": j.kind, "cameras": j.cameras, "target": j.target, "count": j.count, "found": dict(j.found),
                "coverage": [list(r) for r in j.coverage], "size": list(j.size) if j.size else None, "message": j.message,
                "error": j.error, "ready": j.done or (j.kind == "intrinsics" and j.count >= 10),
                "done": j.done, "report": self.last_report()}

    def last_report(self) -> dict | None:
        p = self.cfg.calibration_dir / REPORT
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    def _write_report(self, entry: dict) -> None:
        rep = self.last_report() or {}
        rep[entry["kind"] + ("" if entry["kind"] == "extrinsics" else ":" + entry["camera"])] = entry
        self.cfg.calibration_dir.mkdir(parents=True, exist_ok=True)
        tmp = self.cfg.calibration_dir / (REPORT + ".tmp")
        tmp.write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(self.cfg.calibration_dir / REPORT)

    # ----- boucles de prise de vues
    def _wait_new(self, cam_id: str, seen: int, halt: threading.Event):
        while not halt.is_set():
            item = self._latest(cam_id)
            if item is not None and item[2] != seen:
                return item
            halt.wait(0.05)
        return None

    def _intrinsics_loop(self, job: Job) -> None:
        cam, seen, last = job.cameras[0], 0, None
        try:
            while not job.halt.is_set() and job.count < job.target:
                item = self._wait_new(cam, seen, job.halt)
                if item is None:
                    break
                image, _, seen = item
                h, w = image.shape[:2]
                job.size = (w, h)
                corners = find_corners(cv2.cvtColor(image, cv2.COLOR_BGR2GRAY), self.cfg.board)
                vis = image.copy()
                job.found[cam] = corners is not None
                if corners is None:
                    job.message = "no_board"
                else:
                    cv2.drawChessboardCorners(vis, (self.cfg.board.cols, self.cfg.board.rows), corners.reshape(-1, 1, 2), True)
                    moved = last is None or float(np.mean(np.linalg.norm(corners - last, axis=1))) > MIN_MOVE_PX * w / 1280
                    if moved:
                        job.views.append(corners)
                        last = corners
                        job.count = len(job.views)
                        cx, cy = corners.mean(axis=0)
                        job.coverage[min(2, int(cy / h * 3))][min(2, int(cx / w * 3))] = True
                        job.message = "captured"
                    else:
                        job.message = "move"
                with self._lock:
                    self._annotated[cam] = vis
            job.done = job.count >= job.target
        except Exception as exc:  # une erreur d'analyse arrête la prise de vues et s'affiche, sans tuer l'application
            job.error = f"{type(exc).__name__}: {exc}"

    def _extrinsics_loop(self, job: Job) -> None:
        seen = {c: 0 for c in job.cameras}
        board = self.cfg.board
        try:
            intr = {c: self.store.load_intrinsics(c) for c in job.cameras}
            with ThreadPoolExecutor(max_workers=len(job.cameras)) as pool:
                while not job.halt.is_set() and job.count < job.target:
                    items = {c: self._latest(c) for c in job.cameras}
                    if any(i is None for i in items.values()) or all(items[c][2] == seen[c] for c in job.cameras):
                        job.halt.wait(0.05)
                        continue
                    for c in job.cameras:
                        seen[c] = items[c][2]
                        check_frame_size(items[c][0].shape, intr[c], c)
                    job.size = (items[job.cameras[0]][0].shape[1], items[job.cameras[0]][0].shape[0])
                    results = list(pool.map(lambda c: find_corners(cv2.cvtColor(items[c][0], cv2.COLOR_BGR2GRAY), board), job.cameras))
                    for c, corners in zip(job.cameras, results):
                        job.found[c] = corners is not None
                        vis = items[c][0].copy()
                        if corners is not None:
                            cv2.drawChessboardCorners(vis, (board.cols, board.rows), corners.reshape(-1, 1, 2), True)
                        with self._lock:
                            self._annotated[c] = vis
                    if all(r is not None for r in results):
                        for c, corners in zip(job.cameras, results):
                            job.sets[c].append(corners)
                        job.count = len(job.sets[job.cameras[0]])
                        job.message = "captured"
                    else:
                        job.message = "missing:" + ",".join(c for c, r in zip(job.cameras, results) if r is None)
            job.done = job.count >= job.target
        except Exception as exc:
            job.error = f"{type(exc).__name__}: {exc}"

    # ----- fin : calcul, contrôle de qualité, enregistrement
    def finish(self) -> dict:
        j = self.job
        if j is None:
            raise LabError("Aucune calibration en cours.")
        if j.error:
            raise CalibrationError(j.error)
        j.halt.set()
        if j.thread is not None:
            j.thread.join(timeout=10.0)
        at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        if j.kind == "intrinsics":
            cam = j.cameras[0]
            if j.size is None:
                raise CalibrationError("Aucune image reçue de la caméra.")
            intr = calibrate_intrinsics(j.views, self.cfg.board, j.size)  # lève CalibrationError (trop peu de vues, erreur trop forte)
            self.store.save_intrinsics(cam, intr)
            cov = sum(sum(r) for r in j.coverage)
            result = {"kind": "intrinsics", "camera": cam, "at": at, "views": len(j.views), "rms": round(intr.rms, 3), "fx": round(float(intr.K[0, 0]), 1),
                      "size": list(j.size), "coverage": cov, "verdict": verdict_intrinsics(intr.rms)}
        else:
            if j.count < 3:
                raise CalibrationError(f"{j.count} prise(s) valide(s) : 3 minimum, la mire doit être vue par toutes les caméras.")
            intr = {c: self.store.load_intrinsics(c) for c in j.cameras}
            poses, mean = {}, {}
            for c in j.cameras:
                mean[c] = np.mean(np.stack(j.sets[c]), axis=0)  # mire immobile : on moyenne le bruit de détection
                poses[c] = estimate_pose(mean[c], self.cfg.board, intr[c])
            tri = self._triangulation_error(poses, intr, mean)
            for c, p in poses.items():
                self.store.save_pose(c, p)
            centers = {c: [round(float(v), 3) for v in p.center] for c, p in poses.items()}
            ids = list(centers)
            gaps = [float(np.linalg.norm(np.array(centers[a]) - np.array(centers[b]))) for i, a in enumerate(ids) for b in ids[i + 1:]]
            result = {"kind": "extrinsics", "at": at, "sets": j.count, "cameras": {c: {"center": centers[c], "reproj_px": round(poses[c].reproj_px, 3)} for c in ids},
                      "min_gap_m": round(min(gaps), 2) if gaps else None, "triangulation_mm": round(tri, 2), "verdict": verdict_triangulation(tri)}
        self._write_report(result)
        j.done = True
        self.job = None
        self._annotated.clear()
        return result

    def _triangulation_error(self, poses: dict, intr: dict, mean: dict) -> float:
        """Coins de la mire triangulés par les caméras et comparés à leurs vraies positions (mm, moyenne quadratique)."""
        rig = Rig({c: CameraModel(intr[c].K, intr[c].dist, poses[c].R, poses[c].t, intr[c].size) for c in poses})
        j2d = {c: np.hstack([mean[c], np.ones((len(mean[c]), 1), np.float32)]) for c in poses}
        pts = rig.triangulate(j2d).points
        truth = board_points(self.cfg.board).astype(float) * np.array([1.0, -1.0, 1.0])
        ok = np.all(np.isfinite(pts), axis=1)
        if not ok.any():
            raise CalibrationError("Triangulation de la mire impossible : positions des caméras incohérentes.")
        return float(np.sqrt(np.mean(np.sum((pts[ok] - truth[ok]) ** 2, axis=1))) * 1000)
