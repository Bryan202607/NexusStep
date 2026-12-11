import asyncio
import sqlite3

import pytest

from nexusstep.api.auth import check_token, new_token
from nexusstep.api.hub import Hub
from nexusstep.api.schemas import (AccessState, DecisionPayload, Pose2DPayload, make_envelope, pack_video_header,
                                   unpack_video_header)
from nexusstep.api.sync import FrameAligner, SyncMonitor
from nexusstep.migrations import MigrationError, current_version, migrate
from nexusstep.security.vault import SecureDB
from nexusstep.updater import restore_backup, create_backup, run_update


def _db(tmp_path):
    db = SecureDB.initialize(tmp_path / "nexusstep.db")
    db.close()
    (tmp_path / "config.yaml").write_text("mode: individual\n")
    return tmp_path / "nexusstep.db"


def test_vault_close_releases_file_and_records_schema(tmp_path):
    path = _db(tmp_path)
    path.rename(tmp_path / "moved.db")  # échoue sous Windows si la connexion restait ouverte
    conn = sqlite3.connect(tmp_path / "moved.db")
    assert current_version(conn) == 1
    conn.close()


def test_migrate_applies_in_order_and_rolls_back_on_error(tmp_path):
    path = _db(tmp_path)
    ok = {2: lambda c: c.execute("CREATE TABLE t2(x)"), 3: lambda c: c.execute("CREATE TABLE t3(x)")}
    assert migrate(path, ok) == (1, 3)
    assert migrate(path, ok) == (3, 3)  # idempotent

    def boom(c):
        c.execute("CREATE TABLE t4(x)")
        raise RuntimeError("x")
    with pytest.raises(MigrationError):
        migrate(path, {**ok, 4: boom})
    conn = sqlite3.connect(path)
    assert current_version(conn) == 3
    assert conn.execute("SELECT name FROM sqlite_master WHERE name='t4'").fetchone() is None
    conn.close()
    with pytest.raises(MigrationError):  # base plus récente que l'application
        migrate(path, {2: ok[2]})


def test_backup_restore_and_tamper_detection(tmp_path):
    path = _db(tmp_path)
    (tmp_path / "nexusstep.anchor").exists() or pytest.fail("ancre absente")
    b = create_backup(tmp_path, tmp_path / "backups", "0.8.0")
    path.write_bytes(b"corrompu")
    restore_backup(b, tmp_path)
    with SecureDB(path) as db:
        assert db.verify_integrity(True) == []
    (b / "nexusstep.db").write_bytes(b"x")
    with pytest.raises(ValueError):
        restore_backup(b, tmp_path)


def _hooks(log, fail_at=None, problems=()):
    def h(name):
        def f():
            log.append(name)
            if name == fail_at:
                raise RuntimeError(name)
            return list(problems) if name == "verify" else None
        return f
    return {k: h(k) for k in ("stop", "replace_binaries", "rollback_binaries", "verify", "restart")}


def test_update_success_and_rollback_paths(tmp_path):
    path = _db(tmp_path)
    log: list[str] = []
    r = run_update(tmp_path, "0.8.0", "0.9.0", **_hooks(log), migrate_fn=lambda p: migrate(p, {2: lambda c: None}))
    assert r.ok and r.steps[-1] == "redémarrage"

    # échec de vérification : retour arrière et base restaurée en version 1
    log.clear()
    r = run_update(tmp_path, "0.9.0", "0.10.0", **_hooks(log, problems=["manifeste invalide"]),
                   migrate_fn=lambda p: migrate(p, {2: lambda c: None, 3: lambda c: c.execute("CREATE TABLE z(x)")}))
    assert not r.ok and r.rolled_back and "rollback_binaries" in log and "restart" not in log
    conn = sqlite3.connect(path)
    assert conn.execute("SELECT name FROM sqlite_master WHERE name='z'").fetchone() is None
    conn.close()

    # échec à l'arrêt : rien n'a changé, pas de retour arrière
    log.clear()
    r = run_update(tmp_path, "0.9.0", "0.10.0", **_hooks(log, fail_at="stop"))
    assert not r.ok and not r.rolled_back and r.backup is None and "replace_binaries" not in log


def test_sync_check_rejects_before_triangulation():
    m = SyncMonitor(["a", "b", "c", "d"], tolerance_ms=20)
    assert m.check({"a": 0, "b": 5_000_000}).ok
    assert m.check({"a": 0, "b": 30_000_000}).reason == "SYNC_REJECTED"
    assert m.check({"a": 0}).reason == "INSUFFICIENT_DATA"
    assert m.check_quality({"a": True, "b": False}, 1.0, 5.0).reason == "CALIBRATION_REQUIRED"
    assert m.check_quality({"a": True}, 9.0, 5.0).reason == "RESIDUAL_TOO_HIGH"
    assert m.check_quality({"a": True}, 1.0, 5.0) is None


def test_sync_stats_loss_latency_drift_offset():
    m = SyncMonitor(["a", "b"])
    for i in range(100):
        t = i * 33_333_333
        m.observe("a", t, t + 10_000_000, i)
        if i % 10 != 5:  # b perd 10 images ; décalé de +4 ms ; horloge qui dérive de +100 ppm
            m.observe("b", int(t * 1.0001) + 4_000_000, t + 12_000_000, i)
    s = {x.cam_id: x for x in m.stats()}
    assert s["b"].lost == 10 and s["a"].lost == 0
    assert s["a"].latency_ms_p50 == pytest.approx(10, abs=0.01)
    assert s["b"].drift_ppm == pytest.approx(100, abs=15)
    assert s["b"].offset_ms == pytest.approx(4, abs=1)


def test_aligner_picks_nearest_and_reports_skew():
    al = FrameAligner(["a", "b"])
    for t in (0, 33, 66, 100):
        al.add("a", t * 1_000_000, t)
    for t in (10, 45, 80):
        al.add("b", t * 1_000_000, t)
    got, skew = al.match(40_000_000)
    assert got["a"][1] == 33 and got["b"][1] == 45
    assert skew == pytest.approx(12.0)
    assert al.match(0)[0]["b"][1] == 10


def test_envelope_and_video_header():
    env = make_envelope("decision", DecisionPayload(state=AccessState.DENIED, reason="écart", nearest_profile="Alice"), "s1")
    assert env.v == 1 and env.payload["state"] == "ACCESS_DENIED" and env.session_id == "s1"
    with pytest.raises(TypeError):
        make_envelope("decision", Pose2DPayload(cam_id="c", frame_id=1, points=[[0, 0, 1]] * 17))
    with pytest.raises(Exception):
        Pose2DPayload(cam_id="c", frame_id=1, points=[[0, 0, 1]] * 16)  # 17 points exigés
    h = pack_video_header(7, 123456789, 1280, 720)
    assert len(h) == 24 and unpack_video_header(h + b"jpeg") == (7, 123456789, 1280, 720)
    with pytest.raises(ValueError):
        unpack_video_header(b"XXXX" + h[4:])


def test_token_and_hub():
    t = new_token()
    assert check_token(t, f"Bearer {t}") and check_token(t, None, t)
    assert not check_token(t, "Bearer faux") and not check_token("", "Bearer ") and not check_token(t, None)

    async def run():
        hub = Hub(maxsize=2)
        q = hub.subscribe()
        dropped = sum(hub.publish(str(i)) for i in range(4))
        return dropped, [q.get_nowait() for _ in range(2)]
    assert asyncio.run(run()) == (2, ["2", "3"])


def test_video_transport_and_pump():
    import cv2
    import numpy as np
    from nexusstep.api.video import VideoBus, VideoPump, encode_frame
    img = np.full((720, 1280, 3), 90, np.uint8)
    msg = encode_frame(img, 5, 42, max_width=640)
    fid, cap_ns, w, h = unpack_video_header(msg)
    assert (fid, cap_ns, w, h) == (5, 42, 640, 360)
    dec = cv2.imdecode(np.frombuffer(msg[24:], np.uint8), cv2.IMREAD_COLOR)
    assert dec.shape == (360, 640, 3) and abs(int(dec.mean()) - 90) < 3
    assert b"base64" not in msg[:24] and len(msg) < 20_000

    frames = {"a": (img, 10, 1), "b": None, "c": (img, 11, 1)}
    bus = VideoBus()
    pump = VideoPump(lambda: frames, bus, wanted=lambda cam: cam != "c")
    assert pump.step() == 1 and pump.step() == 0  # b vide, c non demandée, a déjà envoyée
    frames["a"] = (img, 20, 2)
    assert pump.step() == 1
    assert bus.latest("a", 1)[0] == 2 and bus.latest("a", 2) is None and bus.latest("c") is None


# ---------- couche de service ----------
def _cfg(tmp_path):
    from nexusstep.config import BoardConfig, CameraConfig, Config
    return Config((CameraConfig("c0", 0), CameraConfig("c1", 1)), BoardConfig(8, 5, 0.1), tmp_path / "cal",
                  database=tmp_path / "svc.db")


def _service(tmp_path, **kw):
    from nexusstep.api.service import AppService
    return AppService(_cfg(tmp_path), Hub(), pace=False, **kw)


def _founder(svc):
    t = svc.login("admin", "admin")["token"]
    svc.change_password(t, "admin", "Fondateur#2026")
    return t


def test_service_roles_and_isolation(tmp_path):
    from nexusstep.api.service import AuthExpired
    svc = _service(tmp_path)
    r = svc.login("admin", "admin")
    assert r["must_change"] and r["official"] and r["admin"]
    with pytest.raises(PermissionError):  # mot de passe initial à changer avant tout
        svc.start_run(r["token"], simulate=True)
    svc.change_password(r["token"], "admin", "Fondateur#2026")
    ctx = svc.session(r["token"]).ctx
    from nexusstep.security.rbac import Role
    ctx.admin.create_account("dev", "Developpeur#1", Role.DEVELOPER)
    assert svc.profiles(r["token"]) == [] and svc.integrity(r["token"]) == []
    d = svc.login("dev", "Developpeur#1")
    assert not d["official"] and not d["admin"]
    with pytest.raises(PermissionError):
        svc.start_run(d["token"])  # développeur : pas de session officielle
    with pytest.raises(PermissionError):
        svc.audit(d["token"])
    with pytest.raises(Exception):
        svc.login("dev", "mauvais")
    svc.logout(d["token"])
    with pytest.raises(AuthExpired):
        svc.session(d["token"])
    svc.shutdown()


def test_session_expires_after_idle(tmp_path):
    from nexusstep.api.service import AuthExpired
    now = [0.0]
    svc = _service(tmp_path, ttl=900, clock=lambda: now[0])
    t = svc.login("admin", "admin")["token"]
    now[0] = 800
    svc.session(t)  # l'activité repousse l'expiration
    now[0] = 1600
    svc.session(t)
    now[0] = 2600
    with pytest.raises(AuthExpired):
        svc.session(t)
    svc.shutdown()


def test_simulation_run_publishes_typed_messages_and_never_writes_journal(tmp_path):
    import json
    from nexusstep.api.service import RunConflict
    svc = _service(tmp_path)
    t = _founder(svc)

    async def run():
        q = svc.hub.subscribe()
        assert svc.start_run(t, simulate=True) == "simulation"
        with pytest.raises(RunConflict):
            svc.start_run(t, simulate=True)
        seen = {}
        while "ACCESS_GRANTED" not in {m["payload"].get("state") for m in seen.get("decision", [])}:
            m = json.loads(await asyncio.wait_for(q.get(), 60))
            seen.setdefault(m["type"], []).append(m)
        svc.stop_run(t)
        return seen
    seen = asyncio.run(run())
    assert len(seen["pose3d"]) >= 10 and len(seen["pose3d"][0]["payload"]["points"]) == 17
    rows = seen["measures"][0]["payload"]["rows"]
    assert len(rows) == 14 and {r["unit"] for r in rows} == {"mm", "steps/s", "deg"}
    assert all(m["v"] == 1 for ms in seen.values() for m in ms)
    states = {m["payload"]["state"] for m in seen["decision"]}
    assert {"ANALYSING", "PENDING", "ACCESS_GRANTED"} <= states
    assert svc.history(t) == []  # la simulation n'écrit jamais de passage dans le journal officiel
    svc.shutdown()


def test_decision_payload_mapping():
    from nexusstep.api.service import decision_payload
    from nexusstep.orchestrator import AccessResult
    from nexusstep.signature import Decision
    err = lambda e: decision_payload(AccessResult(False, None, e, {})).state
    assert err("CaptureError: x") == AccessState.CAMERAS_UNAVAILABLE
    assert err("CalibrationError: x") == AccessState.CALIBRATION_REQUIRED
    assert err("GaitError: x") == AccessState.INSUFFICIENT_DATA
    assert err("RuntimeError: x") == AccessState.ERROR
    d = Decision(False, None, "Alice", 2.0, {}, "k")
    p = decision_payload(AccessResult(False, d, None, {}))
    assert p.state == AccessState.DENIED and p.nearest_profile == "Alice"
    # décision calculée mais journalisation impossible : jamais « autorisé »
    assert decision_payload(AccessResult(True, Decision(True, "Alice", "Alice", 0.1, {}, "k"), "journalisation impossible", {})).state == AccessState.ERROR


def test_hub_publish_from_another_thread():
    import threading

    async def run():
        hub = Hub()
        q = hub.subscribe()
        threading.Thread(target=hub.publish, args=("depuis un thread",)).start()
        return await asyncio.wait_for(q.get(), 2)
    assert asyncio.run(run()) == "depuis un thread"


def test_history_reads_official_passages_from_journal(tmp_path):
    from nexusstep.signature import Decision
    svc = _service(tmp_path)
    t = _founder(svc)
    s = svc._db.login("admin", "Fondateur#2026")
    svc._db.start_session(s)
    svc._db.log_passage(s, Decision(True, "Alice", "Alice", 0.4, {}, "k"))
    svc._db.log_passage(s, Decision(False, None, "Bruno", 2.5, {}, "k2"), "test")
    h = svc.history(t)
    assert [x["result"] for x in h] == ["rouge", "vert"] and h[0]["nearest"] == "Bruno" and h[1]["profile"] == "Alice"
    assert h[0]["note"] == "test"
    svc.shutdown()


# ---------- reprise après mise à jour, démarrage du backend, calibration ----------
def test_post_update_ok_rollback_and_failed_restore(tmp_path):
    from nexusstep.updater import create_backup
    from nexusstep.updater.boot import MARKER, REPORT, mark_pending, post_update
    path = _db(tmp_path)
    assert post_update(tmp_path, "0.9.4", lambda: [])["status"] == "none"
    b = create_backup(tmp_path, tmp_path / "backups", "0.9.3")
    mark_pending(tmp_path, b, "0.9.3", "0.9.4")
    assert post_update(tmp_path, "0.9.4", lambda: [])["status"] == "ok" and not (tmp_path / MARKER).exists()

    mark_pending(tmp_path, b, "0.9.3", "0.9.4")
    path.write_bytes("corrompu par la nouvelle version".encode())
    r = post_update(tmp_path, "0.9.4", lambda: ["manifeste invalide"], migrate_fn=lambda p: None)
    assert r["status"] == "rolled_back" and "manifeste" in r["error"]
    with SecureDB(path) as db:
        assert db.verify_integrity(True) == []  # base d'origine restaurée
    assert (tmp_path / REPORT).exists() and not (tmp_path / MARKER).exists()

    mark_pending(tmp_path, b, "0.9.3", "0.9.4")
    (b / "nexusstep.db").write_bytes("altérée".encode())  # sauvegarde elle-même altérée
    r = post_update(tmp_path, "0.9.4", lambda: ["x"], migrate_fn=lambda p: None)
    assert r["status"] == "failed" and (tmp_path / MARKER).exists()  # marqueur conservé : rien n'est détruit


def test_backend_startup_helpers(tmp_path):
    import io
    import os
    import subprocess
    import sys
    import threading
    from nexusstep.api.serve import announce_ready, bind_local_socket, parse_ready, watch_stdin
    sock = bind_local_socket()
    assert sock.getsockname()[0] == "127.0.0.1" and sock.getsockname()[1] > 0
    out = io.StringIO()
    announce_ready(out, sock.getsockname()[1], "0.9.4")
    assert parse_ready(out.getvalue()) == {"port": sock.getsockname()[1], "version": "0.9.4"} and parse_ready("autre") is None
    sock.close()
    for payload in ("shutdown\n", ""):  # ordre d'arrêt, puis tube fermé (application disparue)
        r, w = os.pipe()
        done = threading.Event()
        watch_stdin(os.fdopen(r), done.set)
        os.write(w, payload.encode())
        if not payload:
            os.close(w)
        else:
            os.close(w)
        assert done.wait(2)


def test_backend_refuses_to_start_without_token():
    import os
    import subprocess
    import sys
    from pathlib import Path
    pytest.importorskip("pydantic_settings")  # dépendance du backend, absente de certains environnements de test
    env = {k: v for k, v in os.environ.items() if k != "NEXUSSTEP_TOKEN"}
    root = str(Path(__file__).resolve().parent.parent)
    p = subprocess.run([sys.executable, "-m", "nexusstep.api"], env={**env, "PYTHONPATH": root}, capture_output=True, text=True, timeout=60)
    assert p.returncode == 2 and "refusé" in p.stderr  # sans jeton, le backend ne démarre pas


def test_calibration_state_reflects_stored_calibration(tmp_path):
    import numpy as np
    from nexusstep.calibration.geometry import Intrinsics, Pose
    from nexusstep.calibration.store import CalibrationStore
    from nexusstep.config import BoardConfig, CameraConfig, Config
    from nexusstep.simulation import make_rig
    from nexusstep.api.service import AppService
    rig = make_rig()
    ids = list(rig.cameras)[:2]
    cfg = Config(tuple(CameraConfig(i, 0) for i in ids), BoardConfig(8, 5, 0.1), tmp_path / "cal", database=tmp_path / "svc.db")
    svc = AppService(cfg, Hub(), pace=False)
    t = _founder(svc)
    assert svc.calibration_state(t) == {"cameras": [{"id": i, "calibrated": False} for i in ids], "balance": False}
    store = CalibrationStore(cfg.calibration_dir)
    c = rig.cameras[ids[0]]
    store.save_intrinsics(ids[0], Intrinsics(c.K, np.zeros(5), tuple(c.size), 0.3))
    assert not svc.calibration_state(t)["cameras"][0]["calibrated"]  # intrinsèques seuls : toujours « non calibrée »
    store.save_pose(ids[0], Pose(c.R, c.t, 0.5))
    cam = svc.calibration_state(t)["cameras"][0]
    assert cam["calibrated"] and np.allclose(cam["center"], -c.R.T @ c.t.reshape(3)) and 20 < cam["fov_deg"] < 120
    assert not svc.calibration_state(t)["cameras"][1]["calibrated"]
    svc.shutdown()


def test_prepare_update_backs_up_closes_db_and_next_boot_recovers(tmp_path):
    from nexusstep.security.rbac import Role
    from nexusstep.updater.boot import post_update
    svc = _service(tmp_path)
    t = _founder(svc)
    svc.session(t).ctx.admin.create_account("dev", "Developpeur#1", Role.DEVELOPER)
    d = svc.login("dev", "Developpeur#1")["token"]
    with pytest.raises(PermissionError):
        svc.prepare_update(d, "0.9.4")  # réservé aux rôles d'administration
    name = svc.prepare_update(t, "0.9.4")
    assert (tmp_path / "backups" / name / "manifest.json").exists() and svc._db is None
    (tmp_path / "svc.db").write_bytes("installation interrompue".encode())  # la mise à jour casse la base
    r = post_update(tmp_path, "0.9.4", lambda: ["x"], migrate_fn=lambda p: None)
    assert r["status"] == "rolled_back"
    with SecureDB(tmp_path / "svc.db") as db:
        assert db.verify_integrity(True) == []
    svc.shutdown()
