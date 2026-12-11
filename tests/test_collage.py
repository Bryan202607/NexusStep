import cv2
import numpy as np
import pytest

from nexusstep.backends import RemoteCapture, SimulatedCapture
from nexusstep.collage import (THUMB_W, decode_preview, encode_preview, make_thumb, synthetic_thumb, tile_collage, write_video)
from nexusstep.config import CameraConfig
from nexusstep.live import LiveCapture
from nexusstep.simulation import Body, make_rig
from tests.test_live import FakeDetector, _video


def _kps():
    return np.column_stack([np.linspace(100, 300, 17), np.linspace(50, 400, 17), np.full(17, 0.9)])


def test_thumb_is_resized_and_annotated():
    frame = np.zeros((720, 1280, 3), np.uint8)
    plain, annotated = make_thumb(frame, None), make_thumb(frame, _kps())
    assert plain.shape == (180, THUMB_W, 3) and plain.max() == 0
    assert annotated.max() > 0  # la brindille est dessinée
    low = _kps()
    low[:, 2] = 0.1
    assert make_thumb(frame, low).max() == 0  # points peu fiables : rien n'est dessiné


def test_2x2_collage_with_missing_tile_and_labels():
    thumbs = {f"cam{i}": np.full((180, THUMB_W, 3), 40 + i, np.uint8) for i in range(3)}  # une caméra absente
    grid = tile_collage(thumbs)
    assert grid.shape == (360, 2 * THUMB_W, 3)
    assert grid[10:20, 10:60].max() > 100  # étiquette CAM0 dessinée dans la tuile
    assert grid[200:340, THUMB_W + 20:2 * THUMB_W - 20].max() <= 32  # tuile 4 vide, fond uni


def test_jpeg_transport_roundtrip():
    rig = make_rig()
    cap = SimulatedCapture(rig, Body(), np.random.default_rng(1), duration=0.5)
    dets, fps = cap.detect_walk()
    back = decode_preview(encode_preview(cap.preview))
    assert len(back) == len(dets) == len(cap.preview)
    a, b = cap.preview[3]["cam1"], back[3]["cam1"]
    assert a.shape == b.shape == (180, THUMB_W, 3) and np.abs(a.astype(int) - b.astype(int)).mean() < 6  # JPEG : perte légère


def test_simulated_capture_provides_synchronised_previews():
    cap = SimulatedCapture(make_rig(), Body(), np.random.default_rng(2))
    dets, fps = cap.detect_walk()
    assert len(cap.preview) == len(dets) and set(cap.preview[0]) == set(dets[0]) and fps == 24.0
    assert cap.preview[0]["cam0"].max() > 0
    assert synthetic_thumb((1280, 720), np.zeros((17, 2)), np.zeros((17, 3))).shape == (180, THUMB_W, 3)


def test_video_export_is_readable(tmp_path):
    frames = [np.full((120, 200, 3), 20 * i, np.uint8) for i in range(10)]
    path = tmp_path / "v.avi"
    write_video(path, frames, 24)
    cap = cv2.VideoCapture(str(path))
    n = 0
    while cap.read()[0]:
        n += 1
    assert n == 10 and cap.get(cv2.CAP_PROP_FRAME_WIDTH) == 200
    with pytest.raises(OSError):
        write_video(tmp_path / "absent" / "v.avi", frames, 24)


def test_live_capture_keeps_one_preview_per_detection_frame(tmp_path):
    cams = []
    for i in range(2):
        _video(tmp_path / f"c{i}.avi", [0] * 15 + [200] * 40 + [0] * 15)
        cams.append(CameraConfig(f"c{i}", str(tmp_path / f"c{i}.avi")))
    cap = LiveCapture(cams, FakeDetector(), max_skew_ms=100, wait_timeout=3.0)
    try:
        dets, _ = cap.detect_walk()
        assert len(cap.preview) == len(dets) and cap.preview[0]["c0"].shape[1] == THUMB_W
    finally:
        cap.close()
    for i in range(2):
        _video(tmp_path / f"d{i}.avi", [0] * 5 + [200] * 40 + [0] * 15)
    off = LiveCapture([CameraConfig(f"d{i}", str(tmp_path / f"d{i}.avi")) for i in range(2)], FakeDetector(), 100, preview=False)
    try:
        off.detect_walk()
        assert off.preview is None  # confidentialité : aucune image conservée
    finally:
        off.close()


def test_remote_capture_without_preview_is_none():
    class Fake:
        def call(self, op, **a):
            return {"frames": [{"cam0": np.zeros((17, 3)).tolist()}], "fps": 24.0, "preview": None}

    cap = RemoteCapture(Fake())
    cap.detect_walk()
    assert cap.preview is None
