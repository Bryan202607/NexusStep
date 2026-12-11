from __future__ import annotations

import sys
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Callable

import cv2
import numpy as np

from .api.sync import SyncMonitor
from .config import CameraConfig


class CaptureError(RuntimeError):
    pass


@dataclass(frozen=True)
class SyncedFrames:
    frames: dict[str, np.ndarray]
    skew_ms: float  # écart max entre les horodatages de capture des caméras
    t: float  # horodatage moyen de capture (secondes, horloge time.monotonic)
    capture_ns: dict[str, int] = field(default_factory=dict)  # instant de capture par caméra (time.monotonic_ns)
    frame_ids: dict[str, int] = field(default_factory=dict)  # numéro de trame par caméra


def _is_url(src: int | str) -> bool:
    return isinstance(src, str) and src.lower().startswith(("rtsp://", "http://", "https://"))


def _open(cfg: CameraConfig) -> cv2.VideoCapture | None:
    src = cfg.source
    if isinstance(src, int):
        backend = cv2.CAP_DSHOW if sys.platform == "win32" else cv2.CAP_ANY
        cap = cv2.VideoCapture(src, backend)
    elif _is_url(src):
        cap = cv2.VideoCapture(src, cv2.CAP_FFMPEG)
    else:
        cap = cv2.VideoCapture(src)
    if not cap.isOpened():
        cap.release()
        return None
    if isinstance(src, int):
        if cfg.width:
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, cfg.width)
        if cfg.height:
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, cfg.height)
        if cfg.fps:
            cap.set(cv2.CAP_PROP_FPS, cfg.fps)
    cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
    return cap


class CameraGrabber:
    """Lit une caméra en continu dans un thread et ne conserve que la dernière image."""

    HISTORY = 32  # trames conservées pour l'appariement par proximité temporelle

    def __init__(self, cfg: CameraConfig, on_frame: Callable[[str, int, int, int], None] | None = None,
                 on_failure: Callable[[str], None] | None = None) -> None:
        self.cfg = cfg
        self.last_error = ""
        self.on_frame, self.on_failure = on_frame, on_failure
        self._lock = threading.Lock()
        self._frame: np.ndarray | None = None
        self._t = 0.0
        self._seq = 0
        self._hist: deque[tuple[int, int, np.ndarray]] = deque(maxlen=self.HISTORY)  # (capture_ns, seq, image)
        self._halt = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True, name=f"grab-{cfg.id}")

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._halt.set()
        self._thread.join(timeout=3.0)

    def snapshot(self) -> tuple[np.ndarray | None, float, int]:
        with self._lock:
            return self._frame, self._t, self._seq

    def history(self) -> list[tuple[int, int, np.ndarray]]:
        with self._lock:
            return list(self._hist)

    def latest(self) -> tuple[np.ndarray, int, int] | None:
        """(image, instant de capture en ns, numéro de trame) de la dernière image, ou None."""
        with self._lock:
            return (self._hist[-1][2], self._hist[-1][0], self._hist[-1][1]) if self._hist else None

    @property
    def ended(self) -> bool:
        """Vrai quand une source fichier est épuisée (jamais pour une caméra : une caméra perdue reste une erreur)."""
        return self.last_error == "fin du fichier" and not self._thread.is_alive()

    def _run(self) -> None:
        is_file = not isinstance(self.cfg.source, int) and not _is_url(self.cfg.source)
        cap = None
        period, next_t = 0.0, 0.0
        while not self._halt.is_set():
            if cap is None:
                cap = _open(self.cfg)
                if cap is None:
                    self.last_error = "ouverture impossible"
                    self._halt.wait(1.0)
                    continue
                self.last_error = ""
                period, next_t = 1.0 / (cap.get(cv2.CAP_PROP_FPS) or 30.0), time.monotonic()
            ok = cap.grab()  # l'instant est pris juste après grab() : au plus près de l'exposition (retrieve décode ensuite)
            t_ns = time.monotonic_ns()
            frame = cap.retrieve()[1] if ok else None
            ok = ok and frame is not None
            if ok:
                with self._lock:
                    seq = self._seq + 1
                    self._frame, self._t, self._seq = frame, t_ns / 1e9, seq
                    self._hist.append((t_ns, seq, frame))
                if self.on_frame:
                    self.on_frame(self.cfg.id, t_ns, time.monotonic_ns(), seq)
                if is_file:  # un fichier vidéo est lu en temps réel, comme une caméra
                    next_t += period
                    self._halt.wait(max(0.0, next_t - time.monotonic()))
                continue
            cap.release()
            cap = None
            if is_file:
                self.last_error = "fin du fichier"
                break
            if self.on_failure:
                self.on_failure(self.cfg.id)
            self.last_error = "flux perdu, reconnexion"
            self._halt.wait(1.0)
        if cap is not None:
            cap.release()


class MultiCapture:
    def __init__(self, cameras: list[CameraConfig] | tuple[CameraConfig, ...], max_skew_ms: float) -> None:
        self.max_skew_ms = max_skew_ms
        self.monitor = SyncMonitor([c.id for c in cameras], tolerance_ms=max_skew_ms)
        self._mon_lock = threading.Lock()
        self._grabbers = {c.id: CameraGrabber(c, self._observe, self._failed) for c in cameras}
        self._last_ref = 0
        self._last_seq = {c.id: 0 for c in cameras}

    def _observe(self, cam_id: str, capture_ns: int, recv_ns: int, seq: int) -> None:
        with self._mon_lock:
            self.monitor.observe(cam_id, capture_ns, recv_ns, seq)

    def _failed(self, cam_id: str) -> None:
        with self._mon_lock:
            self.monitor.mark_lost(cam_id)

    def all_ended(self) -> bool:
        """Toutes les sources sont des fichiers épuisés : la rediffusion est terminée, ce n'est pas une panne de caméra."""
        return all(g.ended for g in self._grabbers.values())

    def sync_stats(self):
        with self._mon_lock:
            return self.monitor.stats()

    def latest(self) -> dict[str, tuple[np.ndarray, int, int] | None]:
        return {cid: g.latest() for cid, g in self._grabbers.items()}

    def __enter__(self) -> "MultiCapture":
        for g in self._grabbers.values():
            g.start()
        return self

    def __exit__(self, *exc) -> None:
        for g in self._grabbers.values():
            g.stop()

    def read_synced(self, timeout: float = 2.0) -> SyncedFrames:
        """Renvoie un jeu d'images (une par caméra) apparié par instant de capture : l'instant de référence est celui de la
        dernière image de la caméra la plus lente, et chaque caméra fournit sa trame la plus proche. Le jeu est nouveau
        depuis le dernier appel et l'écart de capture est <= max_skew_ms. Lève CaptureError sinon."""
        deadline = time.monotonic() + timeout
        while True:
            hist = {cid: g.history() for cid, g in self._grabbers.items()}
            if all(hist.values()):
                ref = min(h[-1][0] for h in hist.values())
                if ref > self._last_ref:
                    picked = {cid: min(h, key=lambda e: abs(e[0] - ref)) for cid, h in hist.items()}
                    caps = [e[0] for e in picked.values()]
                    skew = (max(caps) - min(caps)) / 1e6
                    fresh = all(e[1] > self._last_seq[cid] for cid, e in picked.items())  # aucune trame réutilisée
                    if skew <= self.max_skew_ms and fresh:
                        self._last_ref = ref
                        self._last_seq = {cid: e[1] for cid, e in picked.items()}
                        return SyncedFrames(
                            frames={cid: e[2] for cid, e in picked.items()},
                            skew_ms=skew,
                            t=sum(caps) / len(caps) / 1e9,
                            capture_ns={cid: e[0] for cid, e in picked.items()},
                            frame_ids={cid: e[1] for cid, e in picked.items()},
                        )
            if time.monotonic() >= deadline:
                raise CaptureError(self._diagnose({cid: g.snapshot() for cid, g in self._grabbers.items()}))
            time.sleep(0.002)

    def _diagnose(self, snaps) -> str:
        problems = []
        for cid, (f, _, seq) in snaps.items():
            g = self._grabbers[cid]
            if f is None:
                problems.append(f"{cid}: aucune image ({g.last_error or 'en attente'})")
            elif g.last_error:
                problems.append(f"{cid}: {g.last_error}")
        if not problems:
            problems.append(f"désynchronisation > {self.max_skew_ms:.0f} ms")
        return "Capture synchronisée impossible : " + " ; ".join(problems)
