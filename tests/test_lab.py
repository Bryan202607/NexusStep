"""Atelier caméras : cadrage et calibration guidée, avec de fausses caméras qui montrent une vraie mire dessinée."""
import time

import cv2
import numpy as np
import pytest

from nexusstep.api.lab import CameraLab, LabError, ZONE, frame_quality, legs_report, verdict_intrinsics, verdict_triangulation
from nexusstep.calibration.geometry import CalibrationError, Intrinsics
from nexusstep.calibration.store import CalibrationStore
from nexusstep.config import BoardConfig, CameraConfig, Config
from nexusstep.simulation import SIZE, default_intrinsics, look_at

BOARD = BoardConfig(cols=8, rows=5, square_m=0.12)
K, _ = default_intrinsics()
DIST0 = np.zeros(5)
INTR = Intrinsics(K, DIST0, SIZE, 0.1)
FLIP = np.diag([1.0, -1.0, -1.0])  # repère monde (Z haut) <- repère mire, comme dans calibration.geometry


def render_board(R_cb: np.ndarray, t_cb: np.ndarray, sq: int = 60) -> np.ndarray:
    """Image BGR d'une vraie mire (damier avec marge blanche) vue par une caméra dont la pose mire->caméra est (R_cb, t_cb)."""
    nx, ny = BOARD.cols + 1, BOARD.rows + 1
    tex = np.full(((ny + 2) * sq, (nx + 2) * sq), 255, np.uint8)
    for r in range(ny):
        for c in range(nx):
            if (r + c) % 2 == 1:  # convention de couleur du détecteur : premier coin en haut à gauche
                tex[(r + 1) * sq:(r + 2) * sq, (c + 1) * sq:(c + 2) * sq] = 0
    h, w = tex.shape
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    board_xy = np.array([[(u / sq - 2) * BOARD.square_m, (v / sq - 2) * BOARD.square_m, 0.0] for u, v in src])
    img, _ = cv2.projectPoints(board_xy, cv2.Rodrigues(R_cb)[0], t_cb, K, DIST0)
    M = cv2.getPerspectiveTransform(src, img.reshape(-1, 2).astype(np.float32))
    out = cv2.warpPerspective(tex, M, SIZE, flags=cv2.INTER_LINEAR, borderValue=110)
    return cv2.cvtColor(out, cv2.COLOR_GRAY2BGR)


def intrinsic_view(k: int) -> np.ndarray:
    """k-ième vue pour les intrinsèques : la mire change de position et d'inclinaison devant la caméra."""
    rng = np.random.default_rng(100 + k)
    R, _ = cv2.Rodrigues(rng.uniform(-0.45, 0.45, 3))
    center = np.array([(BOARD.cols - 1) / 2, (BOARD.rows - 1) / 2, 0]) * BOARD.square_m
    t = -R @ center + np.array([rng.uniform(-0.25, 0.25), rng.uniform(-0.15, 0.15), rng.uniform(1.4, 2.0)])
    return render_board(R, t)


class FakeGrabber:
    """Se comporte comme CameraGrabber : latest() = (image, ns, numéro de trame), chaque appel apporte une nouvelle trame."""
    def __init__(self, make):
        self.make, self.n, self.last_error = make, 0, ""

    def start(self): pass
    def stop(self): pass

    def latest(self):
        self.n += 1
        time.sleep(0.002)
        return self.make(self.n), time.monotonic_ns(), self.n


def _cfg(tmp_path, n=4):
    cams = tuple(CameraConfig(f"cam{i}", i) for i in range(n))
    return Config(cams, BOARD, tmp_path / "cal", pose_conf=0.4)


def _wait(cond, timeout=60.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        if cond():
            return True
        time.sleep(0.05)
    return False


# ------------------------------------------------------------------ analyses pures
def test_quality_tells_sharp_from_blurred_and_exposure():
    rng = np.random.default_rng(0)
    sharp = (rng.random((720, 1280, 3)) * 255).astype(np.uint8)
    blur = cv2.GaussianBlur(sharp, (0, 0), 6)
    qs, qb = frame_quality(sharp), frame_quality(blur)
    assert qs["sharp"] > 10 * qb["sharp"] and "blur" in qb["hints"] and "blur" not in qs["hints"]
    assert "dark" in frame_quality(np.full((720, 1280, 3), 12, np.uint8))["hints"]
    assert "bright" in frame_quality(np.full((720, 1280, 3), 252, np.uint8))["hints"]


def _kp(box, conf=0.9, shape=(720, 1280)):
    """Points COCO : seules les jambes comptent ; box = (x0, y0, x1, y1) en fractions de l'image."""
    h, w = shape
    kp = np.zeros((17, 3), np.float32)
    x0, y0, x1, y1 = box
    xs = np.linspace(x0, x1, 2) * w
    for (hip, knee, ank), x in zip(((11, 13, 15), (12, 14, 16)), xs):
        kp[hip] = (x, y0 * h, conf)
        kp[knee] = (x, (y0 + y1) / 2 * h, conf)
        kp[ank] = (x, y1 * h, conf)
    return kp


def test_legs_hints_guide_the_installer():
    s = (720, 1280)
    assert legs_report(None, s, 0.4)["hint"] == "no_person"
    assert legs_report(_kp((0.45, 0.4, 0.55, 0.9), conf=0.2), s, 0.4)["hint"] == "low_conf"
    assert legs_report(_kp((0.45, 0.4, 0.55, 0.9)), s, 0.4) == {"visible": True, "hint": "ok", "box": [0.45, 0.4, 0.55, 0.9]}
    assert legs_report(_kp((0.45, 0.4, 0.55, 1.0)), s, 0.4)["hint"] == "cut_feet"
    assert legs_report(_kp((0.45, 0.6, 0.55, 0.7)), s, 0.4)["hint"] == "too_far"
    assert legs_report(_kp((0.45, 0.05, 0.55, 0.95)), s, 0.4)["hint"] == "too_close"
    assert legs_report(_kp((0.02, 0.4, 0.1, 0.9)), s, 0.4)["hint"] in ("off_center", "cut_feet")
    assert ZONE[0] < ZONE[2] and ZONE[1] < ZONE[3]


def test_verdict_thresholds():
    assert [verdict_intrinsics(x) for x in (0.3, 0.8, 1.4)] == ["excellent", "good", "poor"]
    assert [verdict_triangulation(x) for x in (3, 10, 40)] == ["excellent", "good", "poor"]


# ------------------------------------------------------------------ cadrage
class FakeDetector:
    def __init__(self, kp): self.kp, self.calls = kp, 0
    def detect(self, bgr):
        self.calls += 1
        return self.kp


def test_framing_analysis_and_preview(tmp_path):
    img = np.random.default_rng(1).integers(0, 255, (720, 1280, 3), dtype=np.uint8)
    det = FakeDetector(_kp((0.45, 0.4, 0.55, 0.9), shape=(720, 1280)))
    lab = CameraLab(_cfg(tmp_path, 2), lambda cam: FakeGrabber(lambda n: img), detector=det)
    with pytest.raises(LabError):
        lab.analysis()
    assert lab.open() == ["cam0", "cam1"]
    a = lab.analysis()
    assert a["pose_available"] and a["zone"] == list(ZONE)
    assert a["cameras"]["cam0"]["legs"]["hint"] == "ok" and a["cameras"]["cam0"]["size"] == [1280, 720]
    assert lab.analysis(pose=False)["cameras"]["cam1"]["legs"] is None
    jpg = lab.jpeg("cam0", max_width=400)
    assert cv2.imdecode(np.frombuffer(jpg, np.uint8), cv2.IMREAD_COLOR).shape[1] == 400
    with pytest.raises(KeyError):
        lab.jpeg("nope")
    lab.close()
    with pytest.raises(LabError):
        lab.jpeg("cam0")


def test_framing_without_pose_model_still_works(tmp_path):
    def broken():
        raise FileNotFoundError("modèle absent")
    lab = CameraLab(_cfg(tmp_path, 2), lambda cam: FakeGrabber(lambda n: np.zeros((720, 1280, 3), np.uint8)), detector_factory=broken)
    lab.open()
    a = lab.analysis()
    assert a["pose_available"] is False and a["cameras"]["cam0"]["legs"] is None
    lab.close()


def test_camera_without_image_is_reported(tmp_path):
    class Dead(FakeGrabber):
        def latest(self): return None
    lab = CameraLab(_cfg(tmp_path, 2), lambda cam: Dead(None))
    lab.open()
    a = lab.analysis()["cameras"]["cam0"]
    assert a["ok"] is False and a["error"]
    with pytest.raises(LabError):
        lab.jpeg("cam0")
    lab.close()


# ------------------------------------------------------------------ calibration guidée
def test_guided_intrinsics_end_to_end(tmp_path):
    cfg = _cfg(tmp_path, 2)
    lab = CameraLab(cfg, lambda cam: FakeGrabber(intrinsic_view))
    lab.open()
    with pytest.raises(ValueError):
        lab.start("intrinsics", "inconnue")
    st = lab.start("intrinsics", "cam0", count=12)
    assert st["active"] and st["kind"] == "intrinsics" and st["target"] == 12
    with pytest.raises(LabError, match="déjà en cours"):
        lab.start("intrinsics", "cam1")
    assert _wait(lambda: lab.state()["count"] >= 12 or lab.state()["error"]), lab.state()
    s = lab.state()
    assert s["error"] is None and s["count"] >= 12 and s["found"]["cam0"] is not None and sum(map(sum, s["coverage"])) >= 1
    preview = lab.jpeg("cam0")  # l'aperçu pendant la prise de vues montre les coins détectés
    assert preview[:2] == b"\xff\xd8"
    res = lab.finish()
    assert res["kind"] == "intrinsics" and res["camera"] == "cam0" and res["views"] >= 12
    assert res["rms"] < 1.0 and res["verdict"] in ("excellent", "good") and res["fx"] == pytest.approx(800, rel=0.04)
    saved = CalibrationStore(cfg.calibration_dir).load_intrinsics("cam0")
    assert saved.size == SIZE and saved.K[0, 0] == pytest.approx(800, rel=0.04)
    assert lab.last_report()["intrinsics:cam0"]["views"] == res["views"]
    assert lab.state()["active"] is False
    lab.close()


def _world_cams():
    target = np.array([0.5, -0.25, 0.0])  # centre de la mire dans le repère monde
    return {f"cam{i}": look_at(target + np.array(o), target) for i, o in enumerate([(-1.4, -1.4, 1.9), (1.4, -1.4, 1.9), (1.4, 1.4, 1.9), (-1.4, 1.4, 1.9)])}


def _cam_view(R_w: np.ndarray, t_w: np.ndarray) -> np.ndarray:
    return render_board(R_w @ FLIP, t_w)


def test_guided_extrinsics_end_to_end(tmp_path):
    cfg = _cfg(tmp_path, 4)
    store = CalibrationStore(cfg.calibration_dir)
    cams = _world_cams()
    for cid in cams:
        store.save_intrinsics(cid, INTR)
    views = {cid: _cam_view(*pose) for cid, pose in cams.items()}
    ids = list(cams)
    lab = CameraLab(cfg, lambda cam: FakeGrabber(lambda n, c=cam.id: views[c]))
    lab.open()
    lab.start("extrinsics", count=4)
    assert _wait(lambda: lab.state()["count"] >= 4 or lab.state()["error"]), lab.state()
    assert lab.state()["error"] is None and all(lab.state()["found"].values())
    res = lab.finish()
    assert res["kind"] == "extrinsics" and res["sets"] >= 4 and res["verdict"] in ("excellent", "good")
    assert res["triangulation_mm"] < 15 and res["min_gap_m"] > 1.0
    for cid, (R, t) in cams.items():
        true_center = -R.T @ t
        assert np.allclose(res["cameras"][cid]["center"], true_center, atol=0.03), (cid, res["cameras"][cid], true_center)
        assert np.allclose(store.load_pose(cid).center, true_center, atol=0.03)
    assert lab.last_report()["extrinsics"]["sets"] == res["sets"] and ids == list(res["cameras"])
    lab.close()


def test_extrinsics_requires_intrinsics_and_reports_the_blind_camera(tmp_path):
    cfg = _cfg(tmp_path, 4)
    lab = CameraLab(cfg, lambda cam: FakeGrabber(lambda n: np.full((720, 1280, 3), 110, np.uint8)))
    lab.open()
    with pytest.raises(CalibrationError, match="intrinsèques"):
        lab.start("extrinsics")
    store = CalibrationStore(cfg.calibration_dir)
    cams = _world_cams()
    for cid in cams:
        store.save_intrinsics(cid, INTR)
    good = {cid: _cam_view(*pose) for cid, pose in cams.items()}
    blind = lambda cam: FakeGrabber((lambda n: np.full((720, 1280, 3), 110, np.uint8)) if cam.id == "cam2" else (lambda n, c=cam.id: good[c]))
    lab.close()
    lab2 = CameraLab(cfg, blind)
    lab2.open()
    lab2.start("extrinsics", count=3)
    assert _wait(lambda: lab2.state()["message"].startswith("missing"))
    s = lab2.state()
    assert s["message"] == "missing:cam2" and s["found"]["cam2"] is False and s["found"]["cam0"] is True and s["count"] == 0
    with pytest.raises(CalibrationError, match="3 minimum"):
        lab2.finish()
    lab2.close()


def test_finish_and_cancel_edge_cases(tmp_path):
    lab = CameraLab(_cfg(tmp_path, 2), lambda cam: FakeGrabber(lambda n: np.full((720, 1280, 3), 110, np.uint8)))
    with pytest.raises(LabError):
        lab.start("intrinsics", "cam0")  # caméras fermées
    lab.open()
    with pytest.raises(LabError):
        lab.finish()
    with pytest.raises(ValueError):
        lab.start("autre", "cam0")
    lab.start("intrinsics", "cam0", count=10)
    time.sleep(0.2)
    with pytest.raises(CalibrationError):  # aucune mire vue : trop peu de vues, rien n'est écrit
        lab.finish()
    assert not CalibrationStore(lab.cfg.calibration_dir).load_intrinsics.__self__._path("cam0", "intrinsics").exists()
    lab.start("intrinsics", "cam0", count=10)
    lab.cancel()
    assert lab.state()["active"] is False
    lab.close()
