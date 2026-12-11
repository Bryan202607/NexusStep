import dataclasses
import time

import cv2
import numpy as np
import pytest

pytest.importorskip("PySide6")
from PySide6.QtCore import QPoint, Qt  # noqa: E402
from PySide6.QtTest import QTest  # noqa: E402
from PySide6.QtWidgets import QApplication  # noqa: E402

from nexusstep.security.rbac import Role  # noqa: E402
from nexusstep.testmode import build_test_orchestrator  # noqa: E402
from nexusstep.ui import theme  # noqa: E402
from nexusstep.ui.context import AppContext  # noqa: E402
from nexusstep.ui.control import ControlWindow  # noqa: E402
from nexusstep.ui.replay import ReplayWindow  # noqa: E402
from nexusstep.ui.widgets import bgr_from_qimage, qimage_from_bgr  # noqa: E402


@pytest.fixture(scope="module")
def app():
    a = QApplication.instance() or QApplication([])
    a.setStyleSheet(theme.STYLE)
    a.setFont(theme.sans(20))
    return a


@pytest.fixture(scope="module")
def result():
    orch = build_test_orchestrator(2)
    orch.prepare()
    res = orch.run_once()
    assert res.frames is not None and len(res.frames) == len(res.points)
    return res


def pump(app, seconds):
    end = time.time() + seconds
    while time.time() < end:
        app.processEvents()
        time.sleep(0.01)


def test_image_mode_shows_collage_and_browses_frames(app, result):
    win = ReplayWindow()
    win.show()
    win.set_result(result)
    n = len(result.points)
    assert win.slider.maximum() == n - 1 and win.index == n // 2 and not win.timer.isActive()
    assert not win.collage.pixmap().isNull() and "images" in win.info.text()
    win.show_frame(0)
    first = win.collage.pixmap().toImage().copy()
    win.slider.setValue(n // 2)  # le curseur change d'instant
    assert win.index == n // 2 and win.view.index == n // 2
    assert win.collage.pixmap().toImage() != first  # la personne a bougé entre les deux images
    win.close()


def test_video_mode_plays_loops_and_pauses(app, result):
    win = ReplayWindow()
    win.show()
    win.set_result(result)
    win.set_mode("video")
    assert win.timer.isActive() and win.btn_play.text() == "Pause" and win.index == 0
    pump(app, 0.6)
    assert win.index > 3  # la lecture avance à la cadence du passage
    win.btn_play.click()
    stopped = win.index
    pump(app, 0.2)
    assert not win.timer.isActive() and win.index == stopped and win.btn_play.text() == "Lecture"
    win.show_frame(len(result.points) - 1)
    win._tick()
    assert win.index == 0  # boucle
    win.set_mode("image")
    win.close()


def test_orbit_with_mouse_and_zoom(app, result):
    win = ReplayWindow()
    win.show()
    win.set_result(result)
    yaw, pitch = win.view.yaw, win.view.pitch
    QTest.mousePress(win.view, Qt.LeftButton, Qt.NoModifier, QPoint(100, 100))
    QTest.mouseMove(win.view, QPoint(160, 120))
    QTest.mouseRelease(win.view, Qt.LeftButton, Qt.NoModifier, QPoint(160, 120))
    assert win.view.yaw != yaw and win.view.pitch != pitch
    before = bgr_from_qimage(win.view.grab().toImage())
    win.view.zoom = 2.0
    assert np.abs(before.astype(int) - bgr_from_qimage(win.view.grab().toImage()).astype(int)).mean() > 0.5
    win.close()


def test_exports_image_and_video(app, result, tmp_path):
    win = ReplayWindow()
    win.show()
    win.set_result(result)
    png = tmp_path / "passage accentué é.png"
    win.save_image(png)
    img = cv2.imdecode(np.frombuffer(png.read_bytes(), np.uint8), cv2.IMREAD_COLOR)
    assert img.shape[0] == 360 and img.shape[1] > 900  # 4 caméras (640) + 3D
    avi = tmp_path / "passage.avi"
    win.save_video(avi)
    cap = cv2.VideoCapture(str(avi))
    n = 0
    while cap.read()[0]:
        n += 1
    assert n == len(result.points) and cap.get(cv2.CAP_PROP_FRAME_WIDTH) == img.shape[1]
    win.close()


def test_preview_disabled_and_missing_points(app, result, tmp_path):
    win = ReplayWindow()
    win.show()
    win.set_result(dataclasses.replace(result, frames=None))
    assert "désactivé" in win.collage_image(0).tobytes().decode("latin1", "ignore") or win.collage_image(0).shape == (360, 640, 3)
    win.save_image(tmp_path / "sans-camera.png")  # l'export fonctionne sans miniatures
    win.set_result(dataclasses.replace(result, points=None))
    assert "pas de brindille" in win.info.text()
    pts = result.points.copy()
    pts[:, 4:9] = np.nan  # articulations non triangulées : l'affichage ne plante pas
    win.set_result(dataclasses.replace(result, points=pts))
    win.view.grab()
    win.close()


def test_control_window_feeds_replay(app):
    ctx = AppContext("0.8.0", "INDIVIDUEL", "u", Role.DEVELOPER, False, lambda o, n: None, None, lambda: build_test_orchestrator(4))
    win = ControlWindow(ctx, pause=0.1)
    win.show()
    win.btn_test.click()
    end = time.time() + 60
    while win.passages < 1 and time.time() < end:
        pump(app, 0.05)
    win.btn_replay.click()
    assert win.replay.isVisible() and win.replay.points is not None
    done = win.passages
    while win.passages < done + 1 and time.time() < end:
        pump(app, 0.05)
    assert win.replay.points is win.last_result.points  # la vue suit le dernier passage
    win.btn_test.click()
    while win.worker.isRunning() and time.time() < end:
        pump(app, 0.05)
    win.close()


def test_bgr_roundtrip():
    a = np.random.default_rng(1).integers(0, 255, (20, 30, 3), dtype=np.uint8)
    assert np.array_equal(bgr_from_qimage(qimage_from_bgr(a)), a)
