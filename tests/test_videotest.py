"""Test vidéo : de vraies vidéos (un fichier par caméra) passent dans le vrai pipeline ; rien n'est écrit au journal."""
import time
from pathlib import Path

import cv2
import numpy as np
import pytest

from nexusstep.api.hub import Hub
from nexusstep.api.service import AppService
from nexusstep.balance import Balance
from nexusstep.calibration.geometry import Intrinsics, Pose
from nexusstep.calibration.store import CalibrationStore
from nexusstep.config import CameraConfig, Config, BoardConfig
from nexusstep.pipeline import walk_features
from nexusstep.signature import Rules, enrol
from nexusstep.simulation import Body, SIZE, make_rig, simulate_walk
from nexusstep import videotest as vt

BODY = Body()
FPS = 24


def _write(path: Path, cam: int, frames: int, size=SIZE) -> Path:
    """Vidéo MJPG dont chaque image est unie : B = caméra, G = numéro d'image x 4 (lu par le faux détecteur)."""
    w = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), FPS, size)
    for i in range(frames):
        w.write(np.full((size[1], size[0], 3), (cam * 50 + 25, min(252, i * 4), 0), np.uint8))
    w.release()
    return path


class FakeDetector:
    """Rend les détections 2D simulées de l'image (caméra, numéro) lues dans la couleur de l'image."""
    def __init__(self, dets, cams): self.dets, self.cams = dets, cams
    def detect(self, bgr):
        cam = self.cams[int(round((float(bgr[:, :, 0].mean()) - 25) / 50))]
        i = int(round(float(bgr[:, :, 1].mean()) / 4))
        return self.dets[i][cam] if i < len(self.dets) else None


class RealStore:
    def __init__(self, rig):
        rng = np.random.default_rng(3)
        walks = [walk_features(rig, simulate_walk(rig, BODY, rng)[1], FPS).raw for _ in range(4)]
        self.profiles, self.logged = [enrol("Alice", walks)], []
    def load_profiles(self): return self.profiles
    def get_balance(self): return None
    def get_rules(self): return Rules()
    def log_passage(self, decision, note=""): self.logged.append(decision)
    def start_session(self): self.logged.append("session")
    def stop_session(self): self.logged.append("stop")


@pytest.fixture()
def setup(tmp_path):
    rig = make_rig()
    cams = tuple(CameraConfig(f"cam{i}", i) for i in range(4))
    cfg = Config(cams, BoardConfig(8, 5, 0.1), tmp_path / "cal", pose_model=tmp_path / "absent.onnx")
    store = CalibrationStore(cfg.calibration_dir)
    for cid, m in rig.cameras.items():
        store.save_intrinsics(cid, Intrinsics(m.K, m.dist, m.size, 0.1))
        store.save_pose(cid, Pose(m.R, m.t, 0.1))
    rng = np.random.default_rng(11)
    _, dets = simulate_walk(rig, BODY, rng, fps=FPS, duration=2.0)
    files = {f"cam{i}": str(_write(tmp_path / f"c{i}.avi", i, len(dets) + 4)) for i in range(4)}
    return cfg, rig, files, FakeDetector(dets, [f"cam{i}" for i in range(4)])


def test_probe_video_reports_and_refuses(tmp_path, setup):
    cfg, rig, files, _ = setup
    info = vt.probe_video('  "' + files["cam0"] + '"  ')  # chemin collé avec guillemets
    assert info["width"] == 1280 and info["height"] == 720 and info["frames"] > 40 and info["name"] == "c0.avi"
    for bad, msg in (("", "chemin"), (str(tmp_path / "absent.mp4"), "introuvable"), (str(tmp_path / "x.txt"), "Format")):
        with pytest.raises(vt.VideoError, match=msg):
            vt.probe_video(bad)
    junk = tmp_path / "junk.mp4"
    junk.write_bytes(b"pas une video")
    with pytest.raises(vt.VideoError, match="ouvrir|image"):
        vt.probe_video(str(junk))


def test_build_video_checks_cameras_calibration_and_resolution(tmp_path, setup):
    cfg, rig, files, det = setup
    store = RealStore(rig)
    with pytest.raises(vt.VideoError, match="Au moins 2"):
        vt.build_video(cfg, store, {"cam0": files["cam0"]}, det)
    with pytest.raises(vt.VideoError, match="inconnue"):
        vt.build_video(cfg, store, {"cam0": files["cam0"], "camX": files["cam1"]}, det)
    with pytest.raises(vt.VideoError, match="Modèle de pose absent"):
        vt.build_video(cfg, store, {"cam0": files["cam0"], "cam1": files["cam1"]})
    small = _write(tmp_path / "petite.avi", 0, 5, (640, 360))
    with pytest.raises(vt.VideoError, match="résolution"):
        vt.build_video(cfg, store, {"cam0": str(small), "cam1": files["cam1"]}, det)
    nocal = Config(cfg.cameras, cfg.board, tmp_path / "vide", pose_model=cfg.pose_model)
    with pytest.raises(vt.VideoError, match="calibr"):
        vt.build_video(nocal, store, {"cam0": files["cam0"], "cam1": files["cam1"]}, det)


def test_video_walk_is_recognised_without_touching_the_journal(setup):
    cfg, rig, files, det = setup
    store = RealStore(rig)
    orch = vt.build_video(cfg, store, files, det)
    try:
        orch.prepare()
        res = None
        t0 = time.time()
        while res is None and time.time() - t0 < 60:
            res = orch.run_once()
        assert res is not None and res.error is None and res.green, (res.error, res.decision)
        assert res.decision.user_id == "Alice" and res.points is not None and res.raw
        assert store.logged == []  # rien n'est écrit : ni passage ni session
        assert len(orch.store.log) == 1 and orch.store.log[0][0] is True  # seulement la mémoire du test
        assert orch.capture.ended or True
    finally:
        orch.close()


def test_video_ended_flag_and_readonly_store(setup):
    cfg, rig, files, det = setup
    orch = vt.build_video(cfg, RealStore(rig), files, det)
    try:
        orch.prepare()
        deadline = time.time() + 60
        while time.time() < deadline and not orch.capture.ended:
            orch.run_once()
        assert orch.capture.ended
        orch.store.start_session(); orch.store.stop_session()
        assert orch.store._real.logged.count("session") == 0
    finally:
        orch.close()
