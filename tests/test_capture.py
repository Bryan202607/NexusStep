import cv2
import numpy as np
import pytest

from nexusstep.capture import CaptureError, MultiCapture
from nexusstep.config import CameraConfig


def _video(path, value, n=10):
    w = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), 30, (64, 48))
    for _ in range(n):
        w.write(np.full((48, 64, 3), value, np.uint8))
    w.release()


def test_read_synced_from_files(tmp_path):
    _video(tmp_path / "a.avi", 50)
    _video(tmp_path / "b.avi", 200)
    cams = [CameraConfig("a", str(tmp_path / "a.avi")), CameraConfig("b", str(tmp_path / "b.avi"))]
    with MultiCapture(cams, max_skew_ms=1000) as cap:
        sf = cap.read_synced(timeout=5.0)
    assert set(sf.frames) == {"a", "b"}
    assert sf.frames["a"].shape == (48, 64, 3)
    assert sf.frames["a"].mean() < sf.frames["b"].mean()


def test_timeout_on_missing_source(tmp_path):
    cams = [CameraConfig("x", str(tmp_path / "absent.avi"))]
    with MultiCapture(cams, max_skew_ms=40) as cap:
        with pytest.raises(CaptureError, match="x"):
            cap.read_synced(timeout=0.5)


def test_capture_times_frame_ids_and_stats(tmp_path):
    _video(tmp_path / "a.avi", 50, 30)
    _video(tmp_path / "b.avi", 200, 30)
    cams = [CameraConfig("a", str(tmp_path / "a.avi")), CameraConfig("b", str(tmp_path / "b.avi"))]
    with MultiCapture(cams, max_skew_ms=1000) as cap:
        s1 = cap.read_synced(timeout=5.0)
        s2 = cap.read_synced(timeout=5.0)
        stats = {s.cam_id: s for s in cap.sync_stats()}
    assert set(s1.capture_ns) == {"a", "b"} and s1.skew_ms == (max(s1.capture_ns.values()) - min(s1.capture_ns.values())) / 1e6
    assert all(s2.frame_ids[c] > s1.frame_ids[c] for c in "ab")  # jamais de trame réutilisée
    assert s2.t > s1.t and stats["a"].frames >= 2 and stats["b"].latency_ms_p50 >= 0
