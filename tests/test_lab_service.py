"""Atelier caméras, réglage des caméras, bilan de mise en service et sauvegardes, vus par le service (comme l'API les appelle)."""
import shutil
import time
from pathlib import Path

import numpy as np
import pytest
import yaml

from nexusstep.api.hub import Hub
from nexusstep.api.lab import CameraLab, LabError
from nexusstep.api.service import AppService, AuthExpired, RunConflict
from nexusstep.config import load_config
from test_lab import FakeGrabber, _wait, intrinsic_view

ROOT = Path(__file__).resolve().parent.parent
PW = "Fondateur#2026"


def _service(tmp_path, cameras_ok=True):
    cfgp = tmp_path / "config.yaml"
    shutil.copy(ROOT / "config.example.yaml", cfgp)
    svc = AppService(load_config(cfgp), Hub(), pace=False, config_path=cfgp)
    svc.lab_factory = lambda cfg: CameraLab(cfg, lambda cam: FakeGrabber(intrinsic_view))
    t = svc.login("admin", "admin")["token"]
    svc.change_password(t, "admin", PW)
    return svc, t


def test_lab_flow_and_exclusive_use_of_cameras(tmp_path):
    svc, t = _service(tmp_path)
    with pytest.raises(LabError):
        svc.lab_analysis(t)  # pas ouvert
    assert svc.lab_open(t)["cameras"] == ["cam0", "cam1", "cam2", "cam3"]
    assert svc.lab_open(t)["cameras"]  # idempotent pour le même utilisateur
    assert svc.lab_analysis(t, pose=False)["cameras"]["cam0"]["ok"]
    assert svc.lab_frame(t, "cam0")[:2] == b"\xff\xd8"
    with pytest.raises(RunConflict, match="atelier"):
        svc.start_run(t, simulate=False)  # session réelle refusée pendant l'atelier
    with pytest.raises(RunConflict, match="atelier"):
        svc.enrol_start(t, simulate=False)
    st = svc.lab_start(t, "intrinsics", "cam0", 10)
    assert st["active"] and st["kind"] == "intrinsics"
    assert _wait(lambda: svc.lab_state(t)["count"] >= 10)
    res = svc.lab_finish(t)
    assert res["camera"] == "cam0" and (tmp_path / "calibration_data" / "report.json").exists()
    cal = {c["id"]: c for c in svc.readiness(t)["checks"]}["calibration"]
    assert not cal["ok"] and "cam0" in cal["detail"]  # cam0 a ses intrinsèques mais pas encore sa pose
    svc.lab_close(t)
    with pytest.raises(LabError):
        svc.lab_frame(t, "cam0")
    svc.start_run(t, simulate=True)  # la simulation n'utilise pas les caméras, mais bloque l'ouverture de l'atelier
    with pytest.raises(RunConflict):
        svc.lab_open(t)
    svc.shutdown()


def test_logout_returns_the_cameras(tmp_path):
    svc, t = _service(tmp_path)
    svc.lab_open(t)
    svc.logout(t)
    assert svc._lab is None
    t2 = svc.login("admin", PW)["token"]
    svc.lab_open(t2)  # de nouveau possible
    svc.shutdown()


def test_lab_refused_for_non_admin_group_mode_and_password_change(tmp_path):
    svc, t = _service(tmp_path)
    svc.create_account(t, "dev", "Dev#2026pass", "développeur")
    d = svc.login("dev", "Dev#2026pass")
    with pytest.raises(PermissionError):
        svc.lab_open(d["token"])
    with pytest.raises(PermissionError):
        svc.set_cameras(d["token"], [{"id": "a", "source": 0}, {"id": "b", "source": 1}])
    with pytest.raises(AuthExpired):
        svc.lab_open("jeton-inconnu")
    svc.shutdown()


def test_lab_refused_in_group_mode(tmp_path):
    svc, t = _service(tmp_path)
    object.__setattr__(svc.cfg, "mode", "group")
    with pytest.raises(ValueError, match="Groupé"):
        svc.lab_open(t)
    object.__setattr__(svc.cfg, "mode", "individual")
    svc.shutdown()


def test_set_cameras_rewrites_config_and_reloads(tmp_path):
    svc, t = _service(tmp_path)
    cams = [{"id": "porte", "source": 0, "width": 1280, "height": 720}, {"id": "hall", "source": "rtsp://10.0.0.2/s"}, {"id": "mur", "source": "2"}]
    out = svc.set_cameras(t, cams)
    assert [c["id"] for c in out] == ["porte", "hall", "mur"] and out[2]["source"] == 2
    assert [c.id for c in load_config(tmp_path / "config.yaml").cameras] == ["porte", "hall", "mur"]
    assert [c["id"] for c in svc.get_cameras(t)] == ["porte", "hall", "mur"]
    assert "# Mire d'échiquier" in (tmp_path / "config.yaml").read_text(encoding="utf-8")  # le reste du fichier est conservé
    with pytest.raises(ValueError):
        svc.set_cameras(t, [{"id": "seule", "source": 0}])
    assert [c["id"] for c in svc.get_cameras(t)] == ["porte", "hall", "mur"]  # refus : rien n'a changé
    svc.lab_open(t)
    with pytest.raises(RunConflict):
        svc.set_cameras(t, cams)  # caméras occupées
    with pytest.raises(RunConflict):
        svc.detect_cameras(t)
    svc.shutdown()


def test_readiness_follows_the_installation(tmp_path):
    svc, t = _service(tmp_path)
    r = svc.readiness(t)
    by = {c["id"]: c for c in r["checks"]}
    assert r["ready"] is False
    assert by["password"]["ok"] and by["cameras"]["ok"] and by["mode"]["detail"] == "individual"
    assert not by["model"]["ok"] and not by["calibration"]["ok"] and by["calibration"]["page"] == "cameras"
    assert by["calibration"]["detail"] == "cam0, cam1, cam2, cam3" and not by["profiles"]["ok"] and by["profiles"]["page"] == "enrol"
    svc.shutdown()


def test_backup_create_list_restore_roundtrip(tmp_path):
    svc, t = _service(tmp_path)
    b = svc.backup_create(t)
    assert svc.backups(t)["items"][0]["name"] == b["name"] and b["size"] > 0
    svc.change_password(t, PW, "Autre#2026mdp")  # changement après la sauvegarde
    svc.logout(t)
    assert svc.login("admin", "Autre#2026mdp")["token"]
    t = list(svc._sessions)[0]
    res = svc.backup_restore(t, b["name"])
    assert res["relogin"] and res["safety"].startswith("NexusStep-avant-restauration")
    assert svc._sessions == {}  # toutes les sessions sont fermées
    with pytest.raises(AuthExpired):
        svc.session(t)
    assert svc.login("admin", PW)["token"]  # l'ancien mot de passe est revenu
    names = [i["name"] for i in svc.backups(list(svc._sessions)[0])["items"]]
    assert b["name"] in names and any("avant-restauration" in n for n in names)
    svc.shutdown()


def test_restore_rules(tmp_path):
    svc, t = _service(tmp_path)
    b = svc.backup_create(t)
    svc.create_account(t, "co", "Cofond#2026a", "co-fondateur")
    c = svc.login("co", "Cofond#2026a")["token"]
    assert svc.backup_create(c)["name"]  # un co-fondateur sauvegarde...
    with pytest.raises(PermissionError, match="Fondateur"):
        svc.backup_restore(c, b["name"])  # ...mais ne restaure ni ne supprime
    with pytest.raises(PermissionError):
        svc.backup_delete(c, b["name"])
    for bad in ("../config.yaml", "inconnue.zip", "NexusStep-absente.zip"):
        with pytest.raises(ValueError):
            svc.backup_restore(t, bad)
    svc.backup_delete(t, b["name"])
    assert all(i["name"] != b["name"] for i in svc.backups(t)["items"])
    svc.shutdown()
