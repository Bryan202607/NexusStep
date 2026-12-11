import json

import pytest

from nexusstep.api.enrol import MIN_WALKS, NOTICE_VERSION, EnrolError, EnrolSession
from tests.test_phase2 import _founder, _service


def _official_like(svc, t):
    """Session d'enrôlement qui écrit vraiment dans la base, avec des marches simulées (pas de caméras ici)."""
    ctx = svc.session(t).ctx
    orch = ctx.make_test()
    orch.prepare()
    return EnrolSession(orch, ctx.admin, simulated=False, balance=None), ctx


def test_steps_are_enforced_and_consent_precedes_everything(tmp_path):
    svc = _service(tmp_path)
    t = _founder(svc)
    e, _ = _official_like(svc, t)
    with pytest.raises(EnrolError):
        e.walk()  # pas de marche avant le consentement
    with pytest.raises(EnrolError):
        e.consent(False, "alice", NOTICE_VERSION)
    with pytest.raises(EnrolError):
        e.consent(True, "alice", "ancienne-version")
    e.consent(True, "alice", NOTICE_VERSION)
    with pytest.raises(EnrolError):
        e.identity("bob")  # autre personne que celle qui a consenti
    e.identity("alice")
    with pytest.raises(EnrolError):
        e.prerequisites(False, True)  # session officielle : caméras non calibrées
    e.prerequisites(True, True)
    e.instructions()
    for _ in range(MIN_WALKS):
        e.walk()
    assert e.step == "review"
    with pytest.raises(EnrolError):
        e.consent(True, "alice", NOTICE_VERSION)
    svc.shutdown()


def test_commit_saves_profile_traces_consent_and_forgets_walks(tmp_path):
    svc = _service(tmp_path)
    t = _founder(svc)
    e, ctx = _official_like(svc, t)
    e.consent(True, "alice", NOTICE_VERSION); e.identity("alice"); e.prerequisites(True, True); e.instructions()
    for _ in range(MIN_WALKS):
        e.walk()
    rev = e.review()
    assert len(rev["rows"]) == 14 and {r["unit"] for r in rev["rows"]} == {"mm", "steps/s", "deg"}
    e.commit()
    assert e.walks == [] and e.saved
    with pytest.raises(EnrolError):
        e.commit()
    assert svc.profiles(t) == [{"user_id": "alice", "active": True}]
    actions = [(a["action"], a["detail"]) for a in svc.audit(t)]
    assert any(a == "consentement biométrique" and "alice" in d and NOTICE_VERSION in d for a, d in actions)
    assert svc.integrity(t) == []
    svc.shutdown()


def test_existing_identifier_is_refused_and_deletion_is_real_and_traced(tmp_path):
    svc = _service(tmp_path)
    t = _founder(svc)
    e, _ = _official_like(svc, t)
    e.consent(True, "alice", NOTICE_VERSION); e.identity("alice"); e.prerequisites(True, True); e.instructions()
    for _ in range(MIN_WALKS):
        e.walk()
    e.commit()
    e2, _ = _official_like(svc, t)
    with pytest.raises(EnrolError):
        e2.consent(True, "alice", NOTICE_VERSION)
    svc.set_profile_active(t, "alice", False)
    assert svc.profiles(t)[0]["active"] is False
    svc.delete_profile(t, "alice")
    assert svc.profiles(t) == []
    assert any(a["action"] == "suppression de profil" for a in svc.audit(t))
    assert svc.integrity(t) == []
    svc.shutdown()


def test_simulation_enrolment_never_touches_database(tmp_path):
    svc = _service(tmp_path)
    t = _founder(svc)
    svc.enrol_start(t, simulate=True)
    svc.enrol_action(t, "consent", accepted=True, user_id="demo", notice_version=NOTICE_VERSION)
    svc.enrol_action(t, "identity", user_id="demo")
    svc.enrol_action(t, "prerequisites")  # permis en simulation même sans calibration
    svc.enrol_action(t, "instructions")
    for _ in range(MIN_WALKS):
        svc.enrol_action(t, "walk")
    svc.enrol_action(t, "commit")
    assert svc.profiles(t) == []
    assert not any(a["action"] == "consentement biométrique" for a in svc.audit(t))
    svc.enrol_cancel(t)
    with pytest.raises(EnrolError):
        svc.enrol_action(t, "walk")
    svc.shutdown()


def test_enrol_refused_while_run_active_and_for_developer(tmp_path):
    from nexusstep.api.service import RunConflict
    from nexusstep.security.rbac import Role
    svc = _service(tmp_path)
    t = _founder(svc)
    svc.session(t).ctx.admin.create_account("dev", "Developpeur#1", Role.DEVELOPER)
    d = svc.login("dev", "Developpeur#1")["token"]
    with pytest.raises(PermissionError):
        svc.enrol_start(d, simulate=True)  # pas d'accès à l'administration
    svc.start_run(t, simulate=True)
    with pytest.raises(RunConflict):
        svc.enrol_start(t, simulate=True)
    svc.stop_run(t)
    svc.shutdown()


def test_admin_accounts_credentials_and_rules(tmp_path):
    from nexusstep.security.crypto import SecurityError
    from nexusstep.security.rbac import PermissionDenied
    svc = _service(tmp_path)
    r = svc.login("admin", "admin")
    t = r["token"]
    svc.change_password(t, "admin", "Fondateur#2026")
    svc.create_account(t, "dev", "Developpeur#1", "développeur")
    assert [a["username"] for a in svc.accounts(t)] == ["admin", "dev"]
    svc.set_credentials(t, "admin", "fondateur", None)  # l'identifiant initial peut être changé
    assert svc.session(t).ctx.username == "fondateur"
    assert svc.login("fondateur", "Fondateur#2026")["role"] == "fondateur"
    svc.set_rules(t, 4.0)
    assert svc.get_rules(t) == {"k": 4.0}
    with pytest.raises(ValueError):
        svc.set_rules(t, 50)
    svc.revoke_account(t, "dev")
    with pytest.raises((SecurityError, Exception)):
        svc.login("dev", "Developpeur#1")
    svc.shutdown()
