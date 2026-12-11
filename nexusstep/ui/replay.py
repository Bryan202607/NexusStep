"""Vue 4 caméras et 3D : mode Image (un instant, 3D orbitable) et mode Vidéo (le passage rejoué), avec export."""
from __future__ import annotations

import math
import os
import shutil
import tempfile
from pathlib import Path

import cv2
import numpy as np
from PySide6.QtCore import QPointF, Qt, QTimer
from PySide6.QtGui import QColor, QPainter, QPen, QPixmap
from PySide6.QtWidgets import (QCheckBox, QFileDialog, QHBoxLayout, QLabel, QMainWindow, QPushButton, QSlider, QVBoxLayout,
                               QWidget)

from ..collage import tile_collage, write_video
from ..orchestrator import AccessResult
from ..skeleton import BONES, INDEX
from . import theme
from .theme import mono
from .widgets import LEG_BONES, LEG_JOINTS, Panel, _sphere, bgr_from_qimage, qimage_from_bgr


class View3D(QWidget):
    """Brindille 3D en perspective : sol métrique (grille de 0,5 m), trajectoire des chevilles, rotation à la souris."""

    def __init__(self) -> None:
        super().__init__()
        self.pts: np.ndarray | None = None
        self.index, self.yaw, self.pitch, self.zoom = 0, 0.7, 0.28, 1.0
        self._drag: QPointF | None = None
        self._center = np.array([0.0, 0.0, 0.9])
        self.setMinimumSize(520, 400)
        self.setCursor(Qt.OpenHandCursor)

    def set_sequence(self, pts: np.ndarray | None) -> None:
        self.pts, self.index = pts, 0
        if pts is not None:
            hips = pts[:, [INDEX["l_hip"], INDEX["r_hip"]], :2].reshape(-1, 2)
            self._center = np.array([np.nanmean(hips[:, 0]), np.nanmean(hips[:, 1]), 0.9])
        self.update()

    def set_frame(self, i: int) -> None:
        self.index = i
        self.update()

    def mousePressEvent(self, e) -> None:
        self._drag = e.position()

    def mouseMoveEvent(self, e) -> None:
        if self._drag is not None:
            d = e.position() - self._drag
            self._drag = e.position()
            self.yaw -= d.x() * 0.01
            self.pitch = float(np.clip(self.pitch + d.y() * 0.01, -0.2, 1.2))
            self.update()

    def mouseReleaseEvent(self, e) -> None:
        self._drag = None

    def wheelEvent(self, e) -> None:
        self.zoom = float(np.clip(self.zoom * 1.001 ** e.angleDelta().y(), 0.5, 3.0))
        self.update()

    def _project(self, p: np.ndarray, f: float, cx: float, cy: float) -> tuple[QPointF, float]:
        x, y, z = p - self._center
        c, s = math.cos(self.yaw), math.sin(self.yaw)
        xr, yr = x * c - y * s, x * s + y * c
        cp, sp = math.cos(self.pitch), math.sin(self.pitch)
        depth = 4.5 + yr * cp - z * sp
        return QPointF(cx + f * xr / depth, cy - f * (yr * sp + z * cp) / depth), depth

    def paintEvent(self, _) -> None:
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        p.fillRect(self.rect(), QColor(theme.PANEL))
        w, h = self.width(), self.height()
        f, cx, cy = min(w, h) * 1.25 * self.zoom, w / 2, h * 0.55
        proj = lambda q: self._project(np.asarray(q, float), f, cx, cy)
        gx, gy = self._center[0], self._center[1]
        for k in np.arange(-2.5, 2.51, 0.5):  # sol : grille de 0,5 m
            for a, b in (((gx + k, gy - 1.5, 0), (gx + k, gy + 1.5, 0)), ((gx - 2.5, gy + k * 0.6, 0), (gx + 2.5, gy + k * 0.6, 0))):
                (pa, da), (pb, db) = proj(a), proj(b)
                if min(da, db) > 0.4:
                    p.setPen(QPen(QColor(theme.GRID), 1))
                    p.drawLine(pa, pb)
        p.setFont(mono(16))
        p.setPen(QColor(theme.MUTED))
        p.drawText(14, h - 14, "grille : 0,5 m   ·   glisser : tourner   ·   molette : zoom")
        if self.pts is None:
            return
        i = min(self.index, len(self.pts) - 1)
        for name, color in (("l_ankle", theme.AMBER), ("r_ankle", theme.TEAL)):  # trajectoire des chevilles jusqu'à l'instant courant
            trail = [proj(q)[0] for q in self.pts[: i + 1, INDEX[name]] if np.all(np.isfinite(q))]
            p.setPen(QPen(QColor(color), 3))
            for a, b in zip(trail, trail[1:]):
                p.drawLine(a, b)
        pose = self.pts[i]
        ok = np.all(np.isfinite(pose), axis=1)
        items = []
        for a, b in BONES:
            if ok[a] and ok[b]:
                (pa, da), (pb, db) = proj(pose[a]), proj(pose[b])
                items.append(((da + db) / 2, "bone", (pa, pb, (a, b) in LEG_BONES, (da + db) / 2)))
        for j in np.flatnonzero(ok):
            pj, dj = proj(pose[j])
            items.append((dj, "joint", (pj, int(j) in LEG_JOINTS, dj)))
        for _, kind, data in sorted(items, key=lambda t: -t[0]):  # du plus loin au plus proche
            if kind == "bone":
                pa, pb, leg, d = data
                pen = QPen(QColor(theme.STEEL if leg else theme.UPPER), max(2.0, (0.03 if leg else 0.018) * f / d))
                pen.setCapStyle(Qt.RoundCap)
                p.setPen(pen)
                p.drawLine(pa, pb)
            else:
                pj, leg, d = data
                _sphere(p, pj, max(2.5, (0.045 if leg else 0.03) * f / d), QColor(theme.STEEL if leg else theme.UPPER))


class ReplayWindow(QMainWindow):
    def __init__(self) -> None:
        super().__init__()
        self.setWindowTitle("NexusStep — Vue 4 caméras et 3D")
        self.resize(1500, 780)
        self.frames: list | None = None
        self.points: np.ndarray | None = None
        self.fps, self.index, self.mode = 24.0, 0, "image"
        self.timer = QTimer(self)
        self.timer.timeout.connect(self._tick)

        central = QWidget()
        root = QVBoxLayout(central)
        root.setContentsMargins(20, 18, 20, 18)
        root.setSpacing(12)
        bar = QHBoxLayout()
        self.btn_image, self.btn_video = QPushButton("Image"), QPushButton("Vidéo")
        for b in (self.btn_image, self.btn_video):
            b.setCheckable(True)
        self.btn_image.clicked.connect(lambda: self.set_mode("image"))
        self.btn_video.clicked.connect(lambda: self.set_mode("video"))
        self.info = QLabel("Aucun passage à afficher.")
        self.info.setFont(mono(20))
        bar.addWidget(self.btn_image)
        bar.addWidget(self.btn_video)
        bar.addSpacing(18)
        bar.addWidget(self.info, 1)
        root.addLayout(bar)
        row = QHBoxLayout()
        left = Panel("4 CAMÉRAS (brindille détectée)")
        self.collage = QLabel("")
        self.collage.setAlignment(Qt.AlignCenter)
        self.collage.setMinimumSize(660, 380)
        left.body.addWidget(self.collage, 1)
        right = Panel("BRINDILLE 3D")
        self.view = View3D()
        right.body.addWidget(self.view, 1)
        row.addWidget(left, 6)
        row.addWidget(right, 5)
        root.addLayout(row, 1)
        ctl = QHBoxLayout()
        self.btn_play = QPushButton("Lecture")
        self.btn_play.clicked.connect(self._toggle_play)
        self.slider = QSlider(Qt.Horizontal)
        self.slider.valueChanged.connect(self._slider)
        self.orbit = QCheckBox("Rotation automatique")
        self.btn_png = QPushButton("Enregistrer l'image…")
        self.btn_avi = QPushButton("Enregistrer la vidéo…")
        self.btn_png.clicked.connect(self._save_image_dialog)
        self.btn_avi.clicked.connect(self._save_video_dialog)
        for w in (self.btn_play, self.slider, self.orbit, self.btn_png, self.btn_avi):
            ctl.addWidget(w, 1 if w is self.slider else 0)
        root.addLayout(ctl)
        self.setCentralWidget(central)
        self._sync_buttons()

    # ---------- données ----------
    def set_result(self, res: AccessResult) -> None:
        if res.points is None:
            self.info.setText("Ce passage n'a pas de brindille 3D (erreur avant la reconstruction).")
            return
        self.points, self.frames, self.fps = res.points, res.frames, res.fps or 24.0
        n = len(res.points)
        self.view.set_sequence(res.points)
        self.slider.blockSignals(True)
        self.slider.setRange(0, n - 1)
        self.slider.blockSignals(False)
        self.info.setText(f"{n} images · {self.fps:.0f} images/s · {n / self.fps:.1f} s")
        self.set_mode("image")
        self.show_frame(n // 2)

    def set_mode(self, mode: str) -> None:
        self.mode = mode
        self.timer.stop()
        if mode == "video" and self.points is not None:
            self.index = 0
            self.timer.start(max(1, int(1000 / self.fps)))
        self._sync_buttons()

    def _sync_buttons(self) -> None:
        self.btn_image.setChecked(self.mode == "image")
        self.btn_video.setChecked(self.mode == "video")
        self.btn_play.setText("Pause" if self.timer.isActive() else "Lecture")
        has = self.points is not None
        for w in (self.btn_play, self.slider, self.btn_png, self.btn_avi):
            w.setEnabled(has)

    def _toggle_play(self) -> None:
        if self.timer.isActive():
            self.timer.stop()
        elif self.points is not None:
            self.mode = "video"
            self.timer.start(max(1, int(1000 / self.fps)))
        self._sync_buttons()

    def _tick(self) -> None:
        if self.orbit.isChecked():
            self.view.yaw += 0.02
        self.show_frame((self.index + 1) % len(self.points))

    def _slider(self, value: int) -> None:
        self.show_frame(value)

    def collage_image(self, i: int) -> np.ndarray:
        if self.frames:
            return tile_collage(self.frames[i])
        img = np.full((360, 640, 3), (32, 26, 22), np.uint8)  # aperçu désactivé dans config.yaml (preview: false)
        cv2.putText(img, "Aperçu des cameras desactive", (90, 185), cv2.FONT_HERSHEY_DUPLEX, 0.9, (169, 156, 146), 1, cv2.LINE_AA)
        return img

    def show_frame(self, i: int) -> None:
        if self.points is None:
            return
        self.index = max(0, min(i, len(self.points) - 1))
        self.slider.blockSignals(True)
        self.slider.setValue(self.index)
        self.slider.blockSignals(False)
        self.view.set_frame(self.index)
        pix = QPixmap.fromImage(qimage_from_bgr(self.collage_image(self.index)))
        self.collage.setPixmap(pix.scaled(self.collage.size(), Qt.KeepAspectRatio, Qt.SmoothTransformation))

    # ---------- exports ----------
    def compose(self, i: int) -> np.ndarray:
        """Image complète d'un instant : collage des 4 caméras à gauche, brindille 3D à droite."""
        self.view.set_frame(i)
        grid = self.collage_image(i)
        v = bgr_from_qimage(self.view.grab().toImage())
        v = cv2.resize(v, (round(v.shape[1] * grid.shape[0] / v.shape[0]), grid.shape[0]), interpolation=cv2.INTER_AREA)
        out = np.hstack([grid, v])
        return out[:, : out.shape[1] // 2 * 2]  # largeur paire : exigence des codecs vidéo

    def save_image(self, path: Path) -> None:
        ok, buf = cv2.imencode(".png", self.compose(self.index))  # imencode : chemins accentués acceptés sous Windows
        if not ok:
            raise OSError("encodage PNG impossible")
        Path(path).write_bytes(buf.tobytes())

    def save_video(self, path: Path) -> None:
        frames = [self.compose(i) for i in range(len(self.points))]
        self.view.set_frame(self.index)
        public = os.environ.get("PUBLIC")  # dossier ASCII : OpenCV n'écrit pas toujours dans un chemin accentué sous Windows
        with tempfile.TemporaryDirectory(dir=public if public and Path(public).is_dir() else None) as tmp:
            tmp_file = Path(tmp) / "passage.avi"
            write_video(tmp_file, frames, self.fps)
            shutil.move(str(tmp_file), str(path))

    def _save_image_dialog(self) -> None:
        name, _ = QFileDialog.getSaveFileName(self, "Enregistrer l'image", str(Path.home() / "nexusstep-passage.png"), "PNG (*.png)")
        if name:
            self.save_image(Path(name))

    def _save_video_dialog(self) -> None:
        name, _ = QFileDialog.getSaveFileName(self, "Enregistrer la vidéo", str(Path.home() / "nexusstep-passage.avi"), "AVI (*.avi)")
        if name:
            self.save_video(Path(name))

    def closeEvent(self, event) -> None:
        self.timer.stop()
        super().closeEvent(event)
