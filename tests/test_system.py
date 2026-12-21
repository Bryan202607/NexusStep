"""Outils d'installation : caméras dans config.yaml, sauvegardes zip vérifiées, restauration."""
import json
import zipfile
from pathlib import Path

import pytest
import yaml

from nexusstep.api import system as sysm
from nexusstep.config import load_config

ROOT = Path(__file__).resolve().parent.parent
CAMS = [{"id": "cam0", "source": 0, "width": 1280, "height": 720, "fps": 30}, {"id": "cam1", "source": "rtsp://192.168.1.102/stream"},
        {"id": "cam2", "source": "2"}, {"id": "cam3", "source": "essais/cam3.mp4"}]


class FakeCap:
    def __init__(self, ok, frame=None): self.ok, self.frame, self.released = ok, frame, False
    def isOpened(self): return self.ok
    def read(self): return (self.frame is not None), self.frame
    def release(self): self.released = True


def test_detect_cameras_lists_only_responding_indexes():
    import numpy as np
    caps = {1: FakeCap(True, np.zeros((720, 1280, 3), np.uint8)), 3: FakeCap(True, None), 4: FakeCap(True, np.zeros((480, 640, 3), np.uint8))}
    found = sysm.detect_cameras(6, opener=lambda i: caps.get(i, FakeCap(False)))
    assert found == [{"index": 1, "width": 1280, "height": 720}, {"index": 4, "width": 640, "height": 480}]
    assert all(c.released for c in caps.values())  # toutes les caméras sont relâchées


def test_clean_cameras_validates():
    out = sysm.clean_cameras(CAMS)
    assert out[2]["source"] == 2 and out[0]["fps"] == 30 and "width" not in out[1]
    for bad in ([CAMS[0]], [{"id": "a b", "source": 0}, CAMS[1]], [CAMS[0], {**CAMS[1], "id": "cam0"}], [CAMS[0], {"id": "x", "source": ""}],
                [CAMS[0], {"id": "x", "source": 99}], [CAMS[0], {"id": "x", "source": 1, "width": -5}], [CAMS[0], {"id": "x", "source": "a\nb"}]):
        with pytest.raises(ValueError):
            sysm.clean_cameras(bad)


def test_rewrite_cameras_keeps_the_rest_and_is_loadable(tmp_path):
    text = (ROOT / "config.example.yaml").read_text(encoding="utf-8")
    new = sysm.rewrite_cameras(text, CAMS)
    assert "# Mire d'échiquier" in new and "mode: individual" in new and new.count("cameras:") == 1
    assert sysm.rewrite_cameras(new, CAMS) == new  # idempotent
    p = tmp_path / "config.yaml"
    p.write_text(new, encoding="utf-8")
    cfg = load_config(p)
    assert [c.id for c in cfg.cameras] == ["cam0", "cam1", "cam2", "cam3"] and cfg.cameras[2].source == 2 and cfg.cameras[1].source.startswith("rtsp://")
    assert yaml.safe_load(new)["board"]["cols"] == 8
    assert sysm.rewrite_cameras("a: 1\n", CAMS).startswith("cameras:")  # clé absente : ajoutée en tête


def _data(tmp_path):
    from nexusstep.security.vault import SecureDB
    d = tmp_path / "data"
    d.mkdir()
    SecureDB.initialize(d / "nexusstep.db").close()
    (d / "config.yaml").write_text("mode: individual\n", encoding="utf-8")
    (d / "calibration_data").mkdir()
    (d / "calibration_data" / "cam0_pose.npz").write_bytes(b"pose-v1")
    (d / "pki" / "ca").mkdir(parents=True)
    (d / "pki" / "ca" / "ca.key").write_text("clé-secrète")
    return d


def test_archive_roundtrip_restores_exactly(tmp_path):
    d = _data(tmp_path)
    z = sysm.create_archive(d, "nexusstep.db", "0.14.0")
    assert z.parent == d / "sauvegardes" and z.suffix == ".zip" and not any(p.name.startswith(".tmp") for p in z.parent.iterdir())
    items = sysm.list_archives(d)
    assert [i["name"] for i in items] == [z.name] and items[0]["size"] > 0
    with zipfile.ZipFile(z) as zf:
        names = zf.namelist()
    assert {"nexusstep.db", "config.yaml", "manifest.json", "calibration_data/cam0_pose.npz", "pki/ca/ca.key"} <= set(names)
    (d / "config.yaml").write_text("mode: group\n", encoding="utf-8")
    (d / "calibration_data" / "cam0_pose.npz").write_bytes(b"pose-v2")
    (d / "nexusstep.db-wal").write_bytes(b"journal")
    restored = sysm.restore_archive(sysm.archive_path(d, z.name), d, "nexusstep.db")
    assert "config.yaml" in restored
    assert (d / "config.yaml").read_text(encoding="utf-8") == "mode: individual\n"
    assert (d / "calibration_data" / "cam0_pose.npz").read_bytes() == b"pose-v1"
    assert not (d / "nexusstep.db-wal").exists()  # journal de l'ancienne base supprimé
    assert not any(p.name.startswith(".restore") for p in d.iterdir())


def test_tampered_or_hostile_archives_are_refused(tmp_path):
    d = _data(tmp_path)
    z = sysm.create_archive(d, "nexusstep.db", "0.14.0")
    # fichier modifié après coup : l'empreinte ne correspond plus, rien n'est écrit
    bad = d / "sauvegardes" / "NexusStep-alteree-1.zip"
    with zipfile.ZipFile(z) as src, zipfile.ZipFile(bad, "w") as dst:
        for n in src.namelist():
            dst.writestr(n, b"corrompu" if n == "config.yaml" else src.read(n))
    (d / "config.yaml").write_text("mode: group\n", encoding="utf-8")
    with pytest.raises(ValueError, match="altérée"):
        sysm.restore_archive(bad, d, "nexusstep.db")
    assert (d / "config.yaml").read_text(encoding="utf-8") == "mode: group\n"
    # chemin dangereux, fichier inattendu, manifeste qui désigne l'extérieur, zip invalide
    def make(name, members, manifest=None):
        p = d / "sauvegardes" / name
        with zipfile.ZipFile(p, "w") as zf:
            for n, data in members.items():
                zf.writestr(n, data)
            zf.writestr("manifest.json", json.dumps({"files": manifest if manifest is not None else {}}))
        return p
    for p in (make("NexusStep-slip-1.zip", {"../evil.txt": b"x"}), make("NexusStep-extra-1.zip", {"autre.exe": b"x"}),
              make("NexusStep-man-1.zip", {}, {"../../evil": "0" * 64})):
        with pytest.raises(ValueError, match="refusée"):
            sysm.restore_archive(p, d, "nexusstep.db")
    junk = d / "sauvegardes" / "NexusStep-junk-1.zip"
    junk.write_bytes(b"pas un zip")
    with pytest.raises(ValueError, match="illisible"):
        sysm.verify_archive(junk, "nexusstep.db")
    assert not (d.parent / "evil.txt").exists() and not (d / "evil.txt").exists()


def test_archive_names_cannot_escape(tmp_path):
    d = _data(tmp_path)
    sysm.create_archive(d, "nexusstep.db", "0.14.0")
    for name in ("../config.yaml", "..\\x.zip", "config.yaml", "NexusStep-/etc/passwd.zip", "NexusStep-absent.zip"):
        with pytest.raises(ValueError):
            sysm.archive_path(d, name)
