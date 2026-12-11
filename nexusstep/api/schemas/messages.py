"""Protocole WebSocket typé : enveloppe {v, ts, wall, session_id, type, payload} + en-tête binaire des trames vidéo.
Source unique des types : le schéma JSON de ce module produit les types TypeScript et les schémas Zod du frontend."""
from __future__ import annotations

import struct
import time
from datetime import datetime, timezone
from enum import Enum
from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field

SCHEMA_VERSION = 1
N_JOINTS = 17


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AccessState(str, Enum):
    GRANTED = "ACCESS_GRANTED"
    DENIED = "ACCESS_DENIED"
    PENDING = "PENDING"
    ANALYSING = "ANALYSING"
    CAMERAS_UNAVAILABLE = "CAMERAS_UNAVAILABLE"
    CALIBRATION_REQUIRED = "CALIBRATION_REQUIRED"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"
    ERROR = "ERROR"
    SESSION_INTERRUPTED = "SESSION_INTERRUPTED"


class Pose3DPayload(_Model):
    points: list[list[float | None]] = Field(min_length=N_JOINTS, max_length=N_JOINTS)  # mètres, Z haut ; null = non triangulé
    confidence: list[float] = Field(min_length=N_JOINTS, max_length=N_JOINTS)
    reproj_px: list[float | None] = Field(min_length=N_JOINTS, max_length=N_JOINTS)
    frame_ns: int


class Pose2DPayload(_Model):
    cam_id: str
    frame_id: int
    points: list[list[float]] = Field(min_length=N_JOINTS, max_length=N_JOINTS)  # x, y px, score


class MeasureRow(_Model):
    name: str
    category: str
    raw: float
    corrected: float
    profile: float | None = None
    deviation: float | None = None  # écart normalisé à la tolérance (<= 1 : dans la tolérance)
    unit: Literal["mm", "steps/s", "deg"]


class MeasuresPayload(_Model):
    rows: list[MeasureRow]


class DecisionPayload(_Model):
    state: AccessState
    reason: str | None = None
    nearest_profile: str | None = None
    signature_key: str | None = None


class CamSync(_Model):
    cam_id: str
    frames: int
    lost: int
    latency_ms_p50: float | None
    latency_ms_p95: float | None
    drift_ppm: float | None
    offset_ms: float | None


class SyncPayload(_Model):
    tolerance_ms: float
    skew_ms: float | None
    ok: bool
    reason: str | None = None
    cameras: list[CamSync]


class CameraStatusPayload(_Model):
    cam_id: str
    state: Literal["ok", "degraded", "lost", "reconnecting", "disabled"]
    fps: float | None = None
    width: int | None = None
    height: int | None = None
    latency_ms: float | None = None
    detection: bool = False
    last_error: str | None = None


class NotificationPayload(_Model):
    level: Literal["info", "warning", "error"]
    code: str
    message: str


class ErrorPayload(_Model):
    code: str
    message: str


class Envelope(_Model):
    v: int = SCHEMA_VERSION
    ts: int  # horloge monotone, ns
    wall: str  # ISO 8601 UTC
    session_id: str | None = None
    type: Literal["pose3d", "pose2d", "measures", "decision", "sync", "camera_status", "notification", "error"]
    payload: dict


_PAYLOADS = {"pose3d": Pose3DPayload, "pose2d": Pose2DPayload, "measures": MeasuresPayload, "decision": DecisionPayload,
             "sync": SyncPayload, "camera_status": CameraStatusPayload, "notification": NotificationPayload,
             "error": ErrorPayload}


def make_envelope(type_: str, payload: BaseModel, session_id: str | None = None) -> Envelope:
    """Valide le type de charge utile puis construit l'enveloppe horodatée."""
    if not isinstance(payload, _PAYLOADS[type_]):
        raise TypeError(f"{type_} attend {_PAYLOADS[type_].__name__}")
    return Envelope(ts=time.monotonic_ns(), wall=datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
                    session_id=session_id, type=type_, payload=payload.model_dump(mode="json"))


# ---------- trames vidéo binaires : 24 octets d'en-tête puis JPEG ----------
_VIDEO = struct.Struct(">4sIQII")  # magic, frame_id, capture_ns, largeur, hauteur
VIDEO_MAGIC = b"NXV1"
VIDEO_HEADER_SIZE = _VIDEO.size


def pack_video_header(frame_id: int, capture_ns: int, width: int, height: int) -> bytes:
    return _VIDEO.pack(VIDEO_MAGIC, frame_id, capture_ns, width, height)


def unpack_video_header(data: bytes) -> tuple[int, int, int, int]:
    if len(data) < VIDEO_HEADER_SIZE:
        raise ValueError("en-tête vidéo tronqué")
    magic, frame_id, capture_ns, w, h = _VIDEO.unpack_from(data)
    if magic != VIDEO_MAGIC:
        raise ValueError("en-tête vidéo invalide")
    return frame_id, capture_ns, w, h
