"""Contrat backend <-> frontend : le JSON Schema versionné et le miroir TypeScript doivent suivre les modèles Pydantic."""
import json
import re
import subprocess
import sys
from pathlib import Path

from nexusstep.api.schemas import AccessState
from nexusstep.api.schemas.export import build

ROOT = Path(__file__).resolve().parent.parent
TS = ROOT / "desktop" / "src"


def test_versioned_schema_is_up_to_date():
    stored = json.loads((TS / "lib" / "protocol.schema.json").read_text(encoding="utf-8"))
    assert stored == json.loads(json.dumps(build(), ensure_ascii=False)), \
        "Régénérer : python -m nexusstep.api.schemas.export > desktop/src/lib/protocol.schema.json"


def test_zod_mirror_covers_every_message_type_and_field():
    zod = (TS / "lib" / "protocol.ts").read_text(encoding="utf-8")
    spec = build()
    types = set(re.findall(r'type: z\.literal\("(\w+)"\)', zod))
    assert types == set(spec["payloads"]), "types de messages différents entre Pydantic et Zod"
    assert f"PROTOCOL_VERSION = {spec['version']}" in zod
    for name, schema in spec["payloads"].items():  # chaque champ Python doit apparaître dans le miroir Zod
        for field in schema["properties"]:
            assert re.search(rf"\b{field}:", zod), f"champ {name}.{field} absent du miroir Zod"


def test_typescript_access_states_match_backend():
    ts = (TS / "features" / "access" / "state.ts").read_text(encoding="utf-8")
    zod = (TS / "lib" / "protocol.ts").read_text(encoding="utf-8")
    for s in AccessState:
        assert f'"{s.value}"' in ts and f'"{s.value}"' in zod, s.value


def test_frontend_logic_tests_pass_when_node_is_available():
    import shutil
    node = shutil.which("node")
    import pytest
    if not node:
        pytest.skip("node absent")
    ver = subprocess.run([node, "--version"], capture_output=True, text=True).stdout.strip().lstrip("v").split(".")
    if (int(ver[0]), int(ver[1])) < (22, 6):  # --experimental-strip-types arrive avec Node 22.6
        pytest.skip(f"Node {'.'.join(ver)} trop ancien pour exécuter les tests TypeScript")
    r = subprocess.run([node, "--experimental-strip-types", "--test", "tests/zones.test.ts", "tests/enrol.test.ts", "tests/help.test.ts", "tests/overview.test.ts", "tests/simulation.test.ts", "tests/certs.test.ts", "tests/prefs.test.ts", "tests/videotest.test.ts"], cwd=ROOT / "desktop",
                       capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stdout[-2000:] + r.stderr[-1000:]


def test_desktop_versions_follow_application_version():
    from nexusstep import __version__
    desk = ROOT / "desktop"
    assert json.loads((desk / "package.json").read_text())["version"] == __version__
    assert json.loads((desk / "src-tauri" / "tauri.conf.json").read_text())["version"] == __version__
    assert re.search(rf'^version = "{re.escape(__version__)}"', (desk / "src-tauri" / "Cargo.toml").read_text(), re.M)


def test_tauri_shell_keeps_minimal_rights_and_no_hardcoded_secret():
    caps = json.loads((ROOT / "desktop" / "src-tauri" / "capabilities" / "default.json").read_text())["permissions"]
    assert not any(p.startswith(("shell:", "fs:")) for p in caps), "la page ne doit pouvoir ni lancer de processus ni lire des fichiers"
    rust = (ROOT / "desktop" / "src-tauri" / "src" / "main.rs").read_text()
    assert "getrandom" in rust and "NEXUSSTEP_TOKEN" in rust and "127.0.0.1" in rust
    conf = json.loads((ROOT / "desktop" / "src-tauri" / "tauri.conf.json").read_text())
    assert "REMPLACER" in conf["plugins"]["updater"]["pubkey"], "clé de mise à jour : à fournir par le propriétaire du projet, jamais inventée"


def test_embedded_guide_matches_docs():
    """Le guide embarqué dans l'application est généré depuis docs/GUIDE_UTILISATEUR.md (python tools/gen_guide.py)."""
    import sys
    sys.path.insert(0, str(ROOT / "tools"))
    from gen_guide import build
    built = build((ROOT / "docs" / "GUIDE_UTILISATEUR.md").read_text(encoding="utf-8"))
    emb = json.loads((ROOT / "desktop" / "src" / "features" / "help" / "guide.fr.json").read_text(encoding="utf-8"))
    assert built == emb, "Régénérer : python tools/gen_guide.py > desktop/src/features/help/guide.fr.json"
    assert len(built) >= 9


def test_i18n_languages_have_identical_keys():
    def flat(d, p=""):
        out = set()
        for k, v in d.items():
            out |= flat(v, p + k + ".") if isinstance(v, dict) else {p + k}
        return out
    i18n = ROOT / "desktop" / "src" / "i18n"
    assert flat(json.loads((i18n / "fr.json").read_text(encoding="utf-8"))) == flat(json.loads((i18n / "en.json").read_text(encoding="utf-8")))


def test_certs_assistant_matches_backend_roles_and_message():
    """L'assistant de certificats (TypeScript) doit suivre les rôles de la PKI et le message de refus du service."""
    from nexusstep.net import pki
    ts = (TS / "features" / "auth" / "certs.ts").read_text(encoding="utf-8")
    roles = re.search(r"export const ROLES = \[([^\]]*)\]", ts).group(1)
    assert tuple(re.findall(r'"(\w+)"', roles)) == pki.ROLES
    prefix = re.search(r'MISSING_PREFIX = "([^"]+)"', ts).group(1)
    assert f'"{prefix} : "' in (ROOT / "nexusstep" / "api" / "service.py").read_text(encoding="utf-8")


def test_layout_controls_have_labels_in_both_languages():
    """Retour à l'accueil, panneau reculable et barre de vue repliable : libellés présents en FR et EN."""
    for lang in ("fr", "en"):
        d = json.loads((TS / "i18n" / f"{lang}.json").read_text(encoding="utf-8"))
        assert d["nav"]["back"] and d["session"]["panelHide"] and d["session"]["panelShow"]
        assert d["viewport"]["barHide"] and d["viewport"]["barShow"] and d["viewport"]["barShort"]
