"""Mode Groupé côté API : réglage du mode, test de connexion, architecture, état du réseau (réseau réel en boucle locale)."""
import shutil
from pathlib import Path

import pytest

from nexusstep.api import group as grp
from nexusstep.api.service import AppService
from nexusstep.api.hub import Hub
from nexusstep.config import load_config
from nexusstep.net import pki
from nexusstep.net.cluster import ClusterConfig, Machine
from nexusstep.net.services import DbService
from nexusstep.net.wire import Server
from nexusstep.security.vault import SecureDB

ROOT = Path(__file__).resolve().parent.parent
LOCAL = "127.0.0.1"


def _service(tmp_path):
    cfgp = tmp_path / "config.yaml"
    shutil.copy(ROOT / "config.example.yaml", cfgp)
    return AppService(load_config(cfgp), Hub(), pace=False, config_path=cfgp), cfgp


@pytest.fixture(scope="module")
def certs(tmp_path_factory):
    root = tmp_path_factory.mktemp("pki")
    pki.create_ca(root / "ca")
    for role in pki.ROLES:
        pki.issue_node(root / "ca", root / role, role, LOCAL)
    return root


def test_rewrite_config_keeps_comments_and_is_idempotent():
    text = (ROOT / "config.example.yaml").read_text(encoding="utf-8")
    g = {"certs": "pki/orchestrator", "db_host": "10.0.0.5", "db_port": 7100}
    out = grp.rewrite_config(text, "group", g)
    assert "mode: group" in out and "db_host: \"10.0.0.5\"" in out and "db_port: 7100" in out
    assert "# Mode d'exécution" in out and out.count("group:") == text.count("group:")
    assert grp.rewrite_config(out, "group", g) == out
    back = grp.rewrite_config(out, "individual", None)
    assert "mode: individual" in back and "10.0.0.5" in back  # les réglages Groupé sont gardés


def test_rewrite_config_appends_missing_keys():
    out = grp.rewrite_config("a: 1\n", "group", {"certs": "c", "db_host": "h", "db_port": 1})
    assert out.splitlines()[:2] == ["a: 1", "mode: group"] and "group:" in out


def test_set_setup_validates_and_reloads(tmp_path, certs):
    svc, cfgp = _service(tmp_path)
    assert svc.setup_state()["mode"] == "individual"
    with pytest.raises(ValueError, match="Certificats manquants"):
        svc.set_setup("group", {"certs": str(tmp_path / "vide"), "db_host": LOCAL, "db_port": 7001})
    assert load_config(cfgp).mode == "individual"  # rien n'a été écrit
    with pytest.raises(ValueError, match="port"):
        svc.set_setup("group", {"certs": str(certs / "orchestrator"), "db_host": LOCAL, "db_port": 70000})
    with pytest.raises(ValueError):
        svc.set_setup("autre", None)
    st = svc.set_setup("group", {"certs": str(certs / "orchestrator"), "db_host": LOCAL, "db_port": 7001})
    assert st["mode"] == "group" and st["group"]["db_port"] == 7001 and st["group"]["certs_missing"] == []
    assert load_config(cfgp).mode == "group"
    assert svc.set_setup("individual", None)["mode"] == "individual"


def test_mode_cannot_change_while_logged_in(tmp_path):
    svc, _ = _service(tmp_path)
    svc.login("admin", "admin")
    assert svc.setup_state()["locked"]
    with pytest.raises(PermissionError):
        svc.set_setup("individual", None)
    svc.shutdown()


def test_probe_reports_up_and_down(tmp_path, certs):
    db = SecureDB.initialize(tmp_path / "m1.db")
    server = Server(LOCAL, 0, pki.server_context(certs / "db"), DbService(db).handlers(), {"orchestrator"}).start()
    try:
        ok = grp.probe(LOCAL, server.port, certs / "orchestrator", "M1")
        assert ok["up"] and ok["ms"] is not None
        svc, _ = _service(tmp_path)
        assert svc.test_group(str(certs / "orchestrator"), LOCAL, server.port)["up"]
        assert not svc.test_group(str(tmp_path / "vide"), LOCAL, server.port)["up"]  # certificats absents : message clair
    finally:
        server.stop()
        db.close()
    down = grp.probe(LOCAL, server.port, certs / "orchestrator", "M1")
    assert not down["up"] and down["error"]


def test_group_login_architecture_and_network(tmp_path, certs):
    db = SecureDB.initialize(tmp_path / "m1.db")
    server = Server(LOCAL, 0, pki.server_context(certs / "db"), DbService(db).handlers(), {"orchestrator"}).start()
    try:
        svc, _ = _service(tmp_path)
        svc.set_setup("group", {"certs": str(certs / "orchestrator"), "db_host": LOCAL, "db_port": server.port})
        t = svc.login("admin", "admin")["token"]  # authentifié par la machine 1
        svc.change_password(t, "admin", "Fondateur#2026")
        assert svc.get_cluster(t) is None
        svc.set_cluster(t, {"db": {"host": LOCAL, "port": server.port}, "fusion": {"host": LOCAL, "port": 7002},
                            "skeleton": {"host": LOCAL, "port": 7003}, "orchestrator": {"host": LOCAL, "port": 7004}})
        assert svc.get_cluster(t)["fusion"]["port"] == 7002
        with pytest.raises(ValueError):
            svc.set_cluster(t, {"db": {"host": "pas-une-ip", "port": 1}})
        net = svc.network(t)
        by = {m["role"]: m for m in net["machines"]}
        assert net["mode"] == "group" and net["declared"]
        assert by["db"]["up"] and by["orchestrator"]["up"] and not by["fusion"]["up"] and not by["skeleton"]["up"]
        assert svc.calibration_state(t)["remote"]
        svc.shutdown()
    finally:
        server.stop()
        db.close()


# ---------- génération des certificats depuis l'application ----------
IPS = {"db": LOCAL, "fusion": LOCAL, "skeleton": LOCAL, "orchestrator": LOCAL}


def test_provision_pki_builds_the_four_folders_without_leaking_the_authority_key(tmp_path):
    base = tmp_path / "pki"
    assert not grp.pki_status(base)["any"]
    res = grp.provision_pki(base, {**IPS, "db": "192.168.1.11"})
    assert res["certs"] == str(base / "orchestrator") and res["ips"]["db"] == "192.168.1.11"
    assert (base / "ca" / "ca.key").is_file()  # la clé de l'autorité reste dans ca/
    for role in pki.ROLES:
        assert not grp.certs_missing(base / role)
        assert not (base / role / "ca.key").exists()  # jamais distribuée avec une machine
    st = grp.pki_status(base)
    assert st["complete"] and st["ca"] and all(st["roles"].values()) and st["folders"]["db"] == str(base / "db")
    assert not any(p.name.startswith(".staging") for p in base.iterdir())  # aucun résidu
    assert "BEGIN" not in json_dump(res)  # aucune clé ni certificat dans la réponse


def json_dump(obj) -> str:
    import json
    return json.dumps(obj)


def test_provision_pki_never_overwrites_and_validates_addresses(tmp_path):
    base = tmp_path / "pki"
    for bad in ({**IPS, "fusion": "pas-une-ip"}, {**IPS, "db": ""}, {**IPS, "skeleton": "0.0.0.0"}, {"db": LOCAL}):
        with pytest.raises(ValueError):
            grp.provision_pki(base, bad)
    assert not base.exists() or not any(base.iterdir())  # une validation refusée n'écrit rien
    (base / "db").mkdir(parents=True)  # dossier vide laissé par l'utilisateur : accepté
    grp.provision_pki(base, IPS)
    key = (base / "ca" / "ca.key").read_bytes()
    node = (base / "orchestrator" / "node.key").read_bytes()
    with pytest.raises(ValueError, match="rien n'est écrasé"):
        grp.provision_pki(base, IPS)
    assert (base / "ca" / "ca.key").read_bytes() == key and (base / "orchestrator" / "node.key").read_bytes() == node


def test_provision_pki_refuses_a_partial_existing_pki(tmp_path):
    base = tmp_path / "pki"
    (base / "fusion").mkdir(parents=True)
    (base / "fusion" / "node.crt").write_text("x")
    with pytest.raises(ValueError, match="fusion"):
        grp.provision_pki(base, IPS)
    assert (base / "fusion" / "node.crt").read_text() == "x" and not (base / "ca").exists()


def test_service_generates_certificates_then_group_mode_works_end_to_end(tmp_path):
    svc, cfgp = _service(tmp_path)
    st = svc.setup_state()
    assert st["pki"]["any"] is False and st["pki"]["dir"] == str(tmp_path / "pki")
    # Avant : exactement le cas de l'écran d'accueil, certificats absents du dossier par défaut.
    miss = svc.test_group("pki/orchestrator", LOCAL, 7001)
    assert not miss["up"] and set(miss["missing"]) == set(grp.CERT_FILES) and "fichiers absents" in miss["error"]
    with pytest.raises(ValueError, match="Certificats manquants : "):
        svc.set_setup("group", {"certs": "pki/orchestrator", "db_host": LOCAL, "db_port": 7001})
    res = svc.generate_pki(IPS)
    assert svc.setup_state()["pki"]["complete"]
    db = SecureDB.initialize(tmp_path / "m1.db")
    server = Server(LOCAL, 0, pki.server_context(Path(res["folders"]["db"])), DbService(db).handlers(), {"orchestrator"}).start()
    try:
        # Le chemin relatif par défaut du fichier de configuration pointe maintenant sur de vrais certificats.
        ok = svc.test_group("pki/orchestrator", LOCAL, server.port)
        assert ok["up"] and ok["missing"] == []
        assert svc.set_setup("group", {"certs": res["certs"], "db_host": LOCAL, "db_port": server.port})["mode"] == "group"
        assert load_config(cfgp).mode == "group"
        with pytest.raises(ValueError, match="rien n'est écrasé"):
            svc.generate_pki(IPS)
        # Un certificat d'une autre autorité est refusé par la machine 1 (TLS mutuel).
        other = tmp_path / "autre"
        pki.create_ca(other / "ca")
        pki.issue_node(other / "ca", other / "orchestrator", "orchestrator", LOCAL)
        assert not grp.probe(LOCAL, server.port, other / "orchestrator", "M1")["up"]
    finally:
        server.stop()
        db.close()
        svc.shutdown()


def test_generate_pki_refused_while_a_session_is_open_or_config_locked(tmp_path):
    svc, _ = _service(tmp_path)
    svc.login("admin", "admin")
    with pytest.raises(PermissionError):
        svc.generate_pki(IPS)
    assert not (tmp_path / "pki").exists()
    svc.shutdown()
    ro = AppService(load_config(_service(tmp_path)[1]), Hub(), pace=False)  # sans chemin de config : non modifiable
    with pytest.raises(ValueError, match="non modifiable"):
        ro.generate_pki(IPS)
