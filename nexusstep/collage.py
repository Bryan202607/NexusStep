"""Collage des 4 caméras : miniatures avec la brindille détectée, assemblage 2x2, transport JPEG, export vidéo.
Les images ne servent qu'à l'affichage du dernier passage : elles restent en mémoire et ne sont ni journalisées ni stockées."""
from __future__ import annotations

import base64
from pathlib import Path

import cv2
import numpy as np

from .skeleton import BONES, INDEX

THUMB_W = 320
BG, GRID, TEXT, MUTED = (32, 26, 22), (66, 56, 49), (237, 232, 228), (169, 156, 146)  # BGR
STEEL, UPPER = (224, 165, 96), (156, 140, 126)
LEGS = {INDEX[f"{s}_{j}"] for s in "lr" for j in ("hip", "knee", "ankle")}
LEG_BONES = {(11, 13), (13, 15), (12, 14), (14, 16), (11, 12)}


def draw_overlay(img: np.ndarray, xy: np.ndarray, score: np.ndarray, min_score: float = 0.3) -> None:
    """Brindille 2D : os en segments, articulations en ronds, jambes en acier."""
    ok = score >= min_score
    pt = lambda i: (int(round(xy[i, 0])), int(round(xy[i, 1])))
    for a, b in BONES:
        if ok[a] and ok[b]:
            leg = (a, b) in LEG_BONES
            cv2.line(img, pt(a), pt(b), STEEL if leg else UPPER, 3 if leg else 2, cv2.LINE_AA)
    for i in np.flatnonzero(ok):
        cv2.circle(img, pt(int(i)), 4 if int(i) in LEGS else 3, STEEL if int(i) in LEGS else UPPER, -1, cv2.LINE_AA)


def make_thumb(frame: np.ndarray, kps: np.ndarray | None, width: int = THUMB_W) -> np.ndarray:
    h, w = frame.shape[:2]
    f = width / w
    thumb = cv2.resize(frame, (width, max(1, round(h * f))), interpolation=cv2.INTER_AREA)
    if kps is not None:
        draw_overlay(thumb, kps[:, :2] * f, kps[:, 2])
    return thumb


def synthetic_thumb(size: tuple[int, int], true_xy: np.ndarray, det: np.ndarray, width: int = THUMB_W) -> np.ndarray:
    """Image de caméra simulée : sol, silhouette du mannequin, brindille détectée. Marquée SIMULATION."""
    f = width / size[0]
    h = round(size[1] * f)
    img = np.full((h, width, 3), BG, np.uint8)
    for y in range(int(h * 0.55), h, 14):
        cv2.line(img, (0, y), (width, y), GRID, 1)
    xy = true_xy * f
    for a, b in BONES:
        cv2.line(img, (int(xy[a, 0]), int(xy[a, 1])), (int(xy[b, 0]), int(xy[b, 1])), (86, 76, 68), 9, cv2.LINE_AA)
    draw_overlay(img, det[:, :2] * f, det[:, 2])
    cv2.putText(img, "SIMULATION", (width - 118, h - 8), cv2.FONT_HERSHEY_DUPLEX, 0.45, MUTED, 1, cv2.LINE_AA)
    return img


def tile_collage(thumbs: dict[str, np.ndarray], cols: int = 2) -> np.ndarray:
    """Assemble les miniatures en grille (2x2 pour 4 caméras), chacune étiquetée par son identifiant."""
    ids = sorted(thumbs)
    th, tw = max(t.shape[0] for t in thumbs.values()), max(t.shape[1] for t in thumbs.values())
    rows = -(-len(ids) // cols)
    grid = np.full((rows * th, cols * tw, 3), BG, np.uint8)
    for n, cid in enumerate(ids):
        r, c = divmod(n, cols)
        t = thumbs[cid]
        grid[r * th:r * th + t.shape[0], c * tw:c * tw + t.shape[1]] = t
        cv2.rectangle(grid, (c * tw + 6, r * th + 6), (c * tw + 86, r * th + 32), BG, -1)
        cv2.putText(grid, cid.upper(), (c * tw + 12, r * th + 26), cv2.FONT_HERSHEY_DUPLEX, 0.7, TEXT, 1, cv2.LINE_AA)
        cv2.rectangle(grid, (c * tw, r * th), ((c + 1) * tw - 1, (r + 1) * th - 1), GRID, 1)
    return grid


def encode_preview(frames: list[dict[str, np.ndarray]], quality: int = 70) -> dict[str, list[str]]:
    """JPEG en base64 par caméra, pour le transport entre machines (mode Groupé)."""
    out: dict[str, list[str]] = {cid: [] for cid in frames[0]}
    for frame in frames:
        for cid, thumb in frame.items():
            ok, buf = cv2.imencode(".jpg", thumb, [cv2.IMWRITE_JPEG_QUALITY, quality])
            if not ok:
                raise ValueError("encodage JPEG impossible")
            out[cid].append(base64.b64encode(buf.tobytes()).decode("ascii"))
    return out


def decode_preview(data: dict[str, list[str]]) -> list[dict[str, np.ndarray]]:
    n = len(next(iter(data.values())))
    return [{cid: cv2.imdecode(np.frombuffer(base64.b64decode(imgs[i]), np.uint8), cv2.IMREAD_COLOR) for cid, imgs in data.items()}
            for i in range(n)]


def write_video(path: Path, frames: list[np.ndarray], fps: float) -> None:
    """Vidéo AVI (MJPG : lisible partout sans codec à installer)."""
    h, w = frames[0].shape[:2]
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), max(1.0, fps), (w, h))
    if not writer.isOpened():
        raise OSError(f"Impossible d'écrire la vidéo : {path}")
    for f in frames:
        writer.write(f)
    writer.release()
