"""Transport vidéo binaire : JPEG brut précédé de l'en-tête de 24 octets (id de trame, instant de capture, taille).
Pas de base64, pas de JSON. Une trame lente est remplacée par la suivante (la dernière gagne)."""
from __future__ import annotations

import threading
import time
from typing import Callable

import cv2
import numpy as np

from ..schemas import pack_video_header


def encode_frame(image: np.ndarray, frame_id: int, capture_ns: int, max_width: int = 960, quality: int = 75) -> bytes:
    """Message binaire prêt à l'envoi. La taille indiquée dans l'en-tête est celle de l'image ENVOYÉE ;
    l'overlay 2D utilise les coordonnées de l'image d'origine, mises à l'échelle côté client."""
    h, w = image.shape[:2]
    if w > max_width:
        image = cv2.resize(image, (max_width, round(h * max_width / w)), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, quality])
    if not ok:
        raise ValueError("encodage JPEG impossible")
    return pack_video_header(frame_id, capture_ns, image.shape[1], image.shape[0]) + buf.tobytes()


class VideoBus:
    """Dernière trame encodée par caméra. Les lecteurs (WebSocket) comparent l'id de trame pour savoir s'il y a du nouveau."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._latest: dict[str, tuple[int, bytes]] = {}
        self.published: dict[str, int] = {}

    def publish(self, cam_id: str, frame_id: int, message: bytes) -> None:
        with self._lock:
            self._latest[cam_id] = (frame_id, message)
            self.published[cam_id] = self.published.get(cam_id, 0) + 1

    def latest(self, cam_id: str, after_id: int = 0) -> tuple[int, bytes] | None:
        """(id, message) si une trame plus récente que `after_id` existe, sinon None."""
        with self._lock:
            cur = self._latest.get(cam_id)
        return cur if cur and cur[0] > after_id else None


class VideoPump(threading.Thread):
    """Lit les dernières images des caméras à cadence fixe, les encode et les publie sur le bus.
    N'encode que les caméras ayant au moins un lecteur (`wanted`), pour ne pas gaspiller de CPU."""

    def __init__(self, source: Callable[[], dict], bus: VideoBus, fps: float = 15.0, max_width: int = 960,
                 quality: int = 75, wanted: Callable[[str], bool] = lambda cam: True) -> None:
        super().__init__(daemon=True, name="video-pump")
        self.source, self.bus, self.period = source, bus, 1.0 / fps
        self.max_width, self.quality, self.wanted = max_width, quality, wanted
        self._halt = threading.Event()
        self._sent: dict[str, int] = {}

    def stop(self) -> None:
        self._halt.set()
        self.join(timeout=2.0)

    def step(self) -> int:
        n = 0
        for cam, item in self.source().items():
            if item is None or not self.wanted(cam):
                continue
            image, capture_ns, seq = item
            if seq <= self._sent.get(cam, 0):
                continue
            self.bus.publish(cam, seq, encode_frame(image, seq, capture_ns, self.max_width, self.quality))
            self._sent[cam] = seq
            n += 1
        return n

    def run(self) -> None:
        while not self._halt.is_set():
            t0 = time.monotonic()
            self.step()
            self._halt.wait(max(0.0, self.period - (time.monotonic() - t0)))
