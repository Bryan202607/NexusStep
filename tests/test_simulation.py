"""Banc d'essai de simulation interactif : scénarios, attendu / obtenu, réglages, isolation du journal officiel."""
import json
import re
import shutil
import threading
import time
from pathlib import Path

import numpy as np
import pytest

from nexusstep.api.hub import Hub
from nexusstep.api.service import AppService, RunConflict
from nexusstep.config import load_config
from nexusstep.testmode import (CYCLE, GRANTED, NONE, REFUSED, SCENARIOS, ScenarioCapture, SimControl,
                                build_test_orchestrator)

ROOT = Path(__file__).resolve().parent.parent


def _run_scenarios(ids, seed=3, **cfg):
    """Orchestrateur de test piloté en direct, sans passer par l'API : un passage par scénario."""
    control = SimControl(auto=False, **cfg)
    orch = build_test_orchestrator(seed, control)
    orch.prepare()
    out = {}
    for sid in ids:
        control.push(sid)
        res = orch.run_once()
        if res is None:
            control.finish(None)
        else:
            d = res.decision
            control.finish(res.green, None, d.rms if d else None, d.nearest if d else None, res.error)
        out[sid] = res
    return control, out


def test_every_scenario_gives_its_expected_outcome():
    control, res = _run_scenarios(list(SCENARIOS))
    hist = {h["scenario"]: h for h in control.snapshot()["history"]}
    assert set(hist) == set(SCENARIOS)
    for sid, h in hist.items():
        assert h["ok"], (sid, h)
    assert res["alice"].green and res["alice"].decision.user_id == "Alice"
    assert res["bruno"].green and res["bruno"].decision.user_id == "Bruno"
    assert not res["stranger"].green and not res["fast"].green and not res["slow"].green
    assert res["nobody"] is None
    assert "CaptureError" in res["cameras"].error and "CalibrationError" in res["calibration"].error
    assert "GaitError" in res["short"].error


def test_noise_slider_changes_the_outcome():
    control, _ = _run_scenarios(["alice"], noise_px=10.0)
    h = control.snapshot()["history"][0]
    assert h["expected"] == GRANTED and h["outcome"] == REFUSED and not h["ok"] and h["noise_px"] == 10.0


def test_control_validation_queue_and_settings():
    c = SimControl(auto=False)
    with pytest.raises(ValueError):
        c.push("inconnu")
    for _ in range(10):
        c.push("alice")
    with pytest.raises(ValueError):
        c.push("alice")  # file pleine
    with pytest.raises(ValueError):
        c.configure(noise_px=99)
    with pytest.raises(ValueError):
        c.configure(speed=0)
    c.configure(auto=True, noise_px=2.5, speed=2.0)
    s = c.snapshot()
    assert (s["auto"], s["noise_px"], s["speed"], s["queued"]) == (True, 2.5, 2.0, 10)
    assert [x["id"] for x in s["scenarios"]] == list(SCENARIOS)
    assert {x["expected"] for x in s["scenarios"]} == {GRANTED, REFUSED, NONE}


def test_manual_mode_waits_and_auto_mode_cycles():
    c = SimControl(auto=False)
    halt = threading.Event()
    threading.Timer(0.3, halt.set).start()
    assert c.wait_for_work(halt, step=0.05) is False  # personne n'a rien demandé : on attend, puis arrêt propre
    c.push("stranger")
    assert c.wait_for_work(threading.Event(), step=0.05) is True
    assert c.next().id == "stranger" and c.next() is None
    c.configure(auto=True)
    assert [c.next().id for _ in range(4)] == [*CYCLE, CYCLE[0]]


def test_default_build_keeps_the_historic_automatic_cycle():
    orch = build_test_orchestrator(1)
    orch.prepare()
    got = [orch.run_once() for _ in range(3)]
    assert [r.green for r in got] == [True, False, True]
    assert [r.decision.user_id for r in (got[0], got[2])] == ["Alice", "Bruno"]
    assert isinstance(orch.capture, ScenarioCapture)


def test_history_is_bounded():
    c = SimControl(auto=False)
    for _ in range(50):
        c.current = SCENARIOS["alice"]
        c.finish(True)
    assert len(c.snapshot()["history"]) == 30 and c.snapshot()["history"][-1]["n"] == 50


# ---------- via le service (même chemin que l'API) ----------
def _service(tmp_path):
    cfgp = tmp_path / "config.yaml"
    shutil.copy(ROOT / "config.example.yaml", cfgp)
    return AppService(load_config(cfgp), Hub(), pace=False, config_path=cfgp)


def _wait(cond, timeout=60.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        if cond():
            return
        time.sleep(0.05)
    raise AssertionError("délai dépassé")


def test_service_interactive_simulation_end_to_end(tmp_path):
    svc = _service(tmp_path)
    t = svc.login("admin", "admin")["token"]
    svc.change_password(t, "admin", "Fondateur#2026")
    assert svc.simulation_state(t) == {"active": False}
    with pytest.raises(RunConflict):
        svc.simulation_pass(t, "alice")  # pas de simulation lancée
    assert svc.start_run(t, simulate=True, auto=False) == "simulation"
    try:
        st = svc.simulation_state(t)
        assert st["active"] and st["auto"] is False and st["history"] == []
        time.sleep(0.6)
        assert svc.simulation_state(t)["history"] == []  # mode manuel : rien ne passe tout seul
        with pytest.raises(ValueError):
            svc.simulation_pass(t, "n_importe_quoi")
        for sid in ("alice", "stranger", "cameras", "nobody"):
            svc.simulation_pass(t, sid)
        _wait(lambda: len(svc.simulation_state(t)["history"]) == 4)
        hist = svc.simulation_state(t)["history"]
        assert [h["scenario"] for h in hist] == ["alice", "stranger", "cameras", "nobody"]
        assert [h["outcome"] for h in hist] == [GRANTED, REFUSED, REFUSED, NONE] and all(h["ok"] for h in hist)
        assert hist[0]["state"] == "ACCESS_GRANTED" and hist[0]["nearest"] == "Alice"
        assert hist[2]["state"] == "CAMERAS_UNAVAILABLE"
        svc.simulation_settings(t, auto=True, noise_px=2.0, speed=2.0)
        _wait(lambda: len(svc.simulation_state(t)["history"]) >= 6)  # le mode automatique reprend le défilement
        assert svc.simulation_state(t)["speed"] == 2.0
    finally:
        svc.stop_run(t)
    assert svc.simulation_state(t) == {"active": False}
    # une simulation n'écrit jamais au journal officiel
    assert [r for r in svc.history(t, 50) if r.get("user_id") in ("Alice", "Bruno")] == []
    svc.shutdown()


def test_frontend_scenario_list_and_texts_follow_the_engine():
    """Le client regroupe et libelle les scénarios par identifiant : aucun ne doit manquer d'un côté ou de l'autre."""
    model = (ROOT / "desktop/src/features/simulation/model.ts").read_text(encoding="utf-8")
    ids = [i for block in re.findall(r"ids: \[([^\]]*)\]", model) for i in re.findall(r'"(\w+)"', block)]
    assert sorted(ids) == sorted(SCENARIOS), "model.ts (GROUPS) et testmode.SCENARIOS ont divergé"
    for lang in ("fr", "en"):
        sim = json.loads((ROOT / f"desktop/src/i18n/{lang}.json").read_text(encoding="utf-8"))["sim"]
        for sid in SCENARIOS:
            assert sim["scenario"][sid]["title"] and sim["scenario"][sid]["hint"], (lang, sid)
        assert {"granted", "refused", "none"} <= set(sim["expect"]) and {"granted", "refused", "none"} <= set(sim["outcome"])
