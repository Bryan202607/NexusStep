"""Synchronisation des caméras : horloge monotone commune (ns), tampon par caméra, appariement par proximité,
mesure du décalage, de la dérive, des pertes et de la latence. Pur Python : testable sans caméra."""
from __future__ import annotations

import bisect
from collections import deque
from dataclasses import dataclass, field
from typing import Any

import numpy as np


@dataclass(frozen=True)
class SyncVerdict:
    ok: bool
    skew_ms: float
    reason: str | None = None  # None si ok ; sinon SYNC_REJECTED / INSUFFICIENT_DATA / CALIBRATION_REQUIRED / RESIDUAL_TOO_HIGH


@dataclass(frozen=True)
class CameraSyncStats:
    cam_id: str
    frames: int
    lost: int
    latency_ms_p50: float
    latency_ms_p95: float
    drift_ppm: float
    offset_ms: float  # décalage médian par rapport à la caméra de référence (0 pour la référence)


@dataclass
class _Cam:
    capture: deque = field(default_factory=lambda: deque(maxlen=600))
    recv: deque = field(default_factory=lambda: deque(maxlen=600))
    last_id: int | None = None
    lost: int = 0
    frames: int = 0


class FrameAligner:
    """Tampon circulaire (≈ `horizon_ns`) par caméra ; `match(t_ref)` renvoie la trame la plus proche de chaque caméra."""

    def __init__(self, cam_ids: list[str], horizon_ns: int = 1_000_000_000) -> None:
        self.cam_ids, self.horizon_ns = list(cam_ids), horizon_ns
        self._t: dict[str, list[int]] = {c: [] for c in cam_ids}
        self._items: dict[str, list[tuple[int, Any]]] = {c: [] for c in cam_ids}

    def add(self, cam_id: str, capture_ns: int, frame_id: int, payload: Any = None) -> None:
        ts, items = self._t[cam_id], self._items[cam_id]
        i = bisect.bisect_right(ts, capture_ns)
        ts.insert(i, capture_ns)
        items.insert(i, (frame_id, payload))
        cut = bisect.bisect_left(ts, ts[-1] - self.horizon_ns)
        if cut:
            del ts[:cut], items[:cut]

    def match(self, t_ref_ns: int) -> tuple[dict[str, tuple[int, int, Any]], float]:
        """({cam: (capture_ns, frame_id, payload)}, écart maximal en ms). Une caméra sans trame est absente du dict."""
        out: dict[str, tuple[int, int, Any]] = {}
        for c in self.cam_ids:
            ts = self._t[c]
            if not ts:
                continue
            i = bisect.bisect_left(ts, t_ref_ns)
            best = min((j for j in (i - 1, i) if 0 <= j < len(ts)), key=lambda j: abs(ts[j] - t_ref_ns))
            out[c] = (ts[best], self._items[c][best][0], self._items[c][best][1])
        if len(out) < 2:
            return out, float("inf")
        caps = [v[0] for v in out.values()]
        return out, (max(caps) - min(caps)) / 1e6


class SyncMonitor:
    def __init__(self, cam_ids: list[str], tolerance_ms: float = 40.0, min_cameras: int = 2) -> None:
        if tolerance_ms <= 0:
            raise ValueError("La tolérance doit être > 0.")
        self.cam_ids, self.tolerance_ms, self.min_cameras = list(cam_ids), tolerance_ms, min_cameras
        self._cams = {c: _Cam() for c in cam_ids}

    def observe(self, cam_id: str, capture_ns: int, recv_ns: int, frame_id: int) -> None:
        c = self._cams[cam_id]
        if c.last_id is not None and frame_id > c.last_id + 1:
            c.lost += frame_id - c.last_id - 1
        c.last_id = frame_id
        c.capture.append(capture_ns)
        c.recv.append(recv_ns)
        c.frames += 1

    def mark_lost(self, cam_id: str, n: int = 1) -> None:
        """Échec de lecture d'une caméra (perte sans numéro de trame, ex. flux coupé)."""
        self._cams[cam_id].lost += n

    def check(self, capture_times_ns: dict[str, int]) -> SyncVerdict:
        """Verdict pour un jeu d'images : à appeler AVANT la triangulation."""
        if len(capture_times_ns) < self.min_cameras:
            return SyncVerdict(False, float("inf"), "INSUFFICIENT_DATA")
        skew = (max(capture_times_ns.values()) - min(capture_times_ns.values())) / 1e6
        if skew > self.tolerance_ms:
            return SyncVerdict(False, skew, "SYNC_REJECTED")
        return SyncVerdict(True, skew)

    @staticmethod
    def check_quality(calibrated: dict[str, bool], mean_reproj_px: float | None, max_reproj_px: float) -> SyncVerdict | None:
        """Contrôles avant décision : calibration et résidu. None si tout va bien."""
        if not all(calibrated.values()):
            return SyncVerdict(False, 0.0, "CALIBRATION_REQUIRED")
        if mean_reproj_px is None or mean_reproj_px > max_reproj_px:
            return SyncVerdict(False, 0.0, "RESIDUAL_TOO_HIGH")
        return None

    def stats(self) -> list[CameraSyncStats]:
        ref = next((c for c in self.cam_ids if self._cams[c].frames), None)
        out = []
        for cid in self.cam_ids:
            c = self._cams[cid]
            if not c.frames:
                out.append(CameraSyncStats(cid, 0, 0, float("nan"), float("nan"), float("nan"), float("nan")))
                continue
            cap, rcv = np.asarray(c.capture, float), np.asarray(c.recv, float)
            lat = (rcv - cap) / 1e6
            drift = float("nan")
            if len(cap) >= 10 and np.ptp(rcv) > 0:  # pente capture/réception : 1 = horloges alignées
                drift = float((np.polyfit(rcv - rcv[0], cap - cap[0], 1)[0] - 1.0) * 1e6)
            offset = 0.0
            if cid != ref:
                rc = np.asarray(self._cams[ref].capture, float)
                nearest = rc[np.abs(rc[:, None] - cap[None, :]).argmin(axis=0)]
                offset = float(np.median(cap - nearest) / 1e6)
            out.append(CameraSyncStats(cid, c.frames, c.lost, float(np.percentile(lat, 50)), float(np.percentile(lat, 95)),
                                       drift, offset))
        return out
