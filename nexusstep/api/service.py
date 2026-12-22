"""Couche de service de l'API : sessions d'authentification, lecture des profils / journal, et boucle de passages qui
publie les messages typés sur le hub. Pur Python (pas de FastAPI) : testable sans serveur. Les droits restent contrôlés
par le coffre (SecureDB) ; ce module ne décide d'aucun droit."""
from __future__ import annotations

import json
import math
import secrets
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import numpy as np

from .. import __version__
from ..app import OFFICIAL_ROLES, open_context, open_database
from ..calibration.store import CalibrationStore
from ..updater import create_backup
from ..updater.boot import mark_pending
from ..config import Config, load_config
from ..net.cluster import ClusterConfig
from ..gait import FEATURES, KIND
from ..orchestrator import AccessResult, Orchestrator
from ..security.crypto import SecurityError
from ..security.rbac import Role
from ..signature import Decision, Rules
from ..testmode import ScenarioCapture, SimControl
from ..ui.context import AppContext
from .enrol import EnrolError, EnrolSession
from . import group as grp
from . import system as sysm
from .. import videotest as vt
from .lab import CameraLab, LabError
from .hub import Hub
from .schemas import (AccessState, DecisionPayload, MeasureRow, NotificationPayload, MeasuresPayload, Pose3DPayload, make_envelope)

IDLE_TTL_S = 900.0  # expiration d'une session API après 15 min d'inactivité
CATEGORY = {"thigh": "Segments", "shank": "Segments", "leg": "Segments", "hip": "Segments", "foot": "Appuis",
            "step": "Appuis", "cadence": "Rythme", "knee": "Articulations"}
UNIT = {"length": "mm", "rate": "steps/s", "angle": "deg"}
ERROR_STATE = {"CaptureError": AccessState.CAMERAS_UNAVAILABLE, "CalibrationError": AccessState.CALIBRATION_REQUIRED,
               "GaitError": AccessState.INSUFFICIENT_DATA}


class AuthExpired(SecurityError):
    pass


class RunConflict(RuntimeError):
    pass


@dataclass
class ApiSession:
    token: str
    ctx: AppContext
    last_used: float
    run: "Run | None" = None
    enrol: "EnrolSession | None" = None
    enrol_orch: object | None = None


@dataclass
class Run:
    kind: str  # "official" | "simulation"
    orch: Orchestrator
    thread: threading.Thread
    halt: threading.Event = field(default_factory=threading.Event)
    sim: SimControl | None = None  # banc d'essai interactif : uniquement pour une simulation


def _scale(name: str, v: float) -> float:
    return v * 1000.0 if KIND[name] == "length" else v


def measures_payload(raw: dict, corrected: dict, decision: Decision | None, profile_mean: dict | None) -> MeasuresPayload:
    rows = []
    for n in FEATURES:
        rows.append(MeasureRow(
            name=n, category=CATEGORY[n.split("_")[0]], raw=_scale(n, raw[n]), corrected=_scale(n, corrected[n]),
            profile=_scale(n, profile_mean[n]) if profile_mean else None,
            deviation=float(decision.z[n]) if decision and decision.z else None, unit=UNIT[KIND[n]]))
    return MeasuresPayload(rows=rows)


def decision_payload(res: AccessResult) -> DecisionPayload:
    if res.error and res.decision is None:
        kind = res.error.split(":", 1)[0]
        return DecisionPayload(state=ERROR_STATE.get(kind, AccessState.ERROR), reason=res.error)
    d = res.decision
    if res.error:  # décision calculée mais passage non journalisable : jamais validé
        return DecisionPayload(state=AccessState.ERROR, reason=res.error, nearest_profile=d.nearest, signature_key=d.key)
    if d.green:
        return DecisionPayload(state=AccessState.GRANTED, nearest_profile=d.user_id, signature_key=d.key)
    return DecisionPayload(state=AccessState.DENIED, reason="signature hors tolérance" if d.nearest else "aucun profil",
                           nearest_profile=d.nearest, signature_key=d.key)


def pose_payloads(points: np.ndarray, fps: float, t0_ns: int) -> list[Pose3DPayload]:
    out = []
    for i, frame in enumerate(points):
        ok = np.isfinite(frame).all(axis=1)
        out.append(Pose3DPayload(points=[[float(c) for c in p] if k else [None] * 3 for p, k in zip(frame, ok)],
                                 confidence=[1.0 if k else 0.0 for k in ok], reproj_px=[None] * len(frame),
                                 frame_ns=t0_ns + int(i * 1e9 / fps)))
    return out


class AppService:
    def __init__(self, cfg: Config, hub: Hub, ttl: float = IDLE_TTL_S, clock: Callable[[], float] = time.monotonic,
                 pace: bool = True, config_path: Path | None = None) -> None:
        self.cfg, self.hub, self.ttl, self.clock, self.pace = cfg, hub, ttl, clock, pace
        self.config_path = config_path
        self._sessions: dict[str, ApiSession] = {}
        self._lock = threading.Lock()
        self._db = None
        self._lab: CameraLab | None = None   # atelier caméras (cadrage, calibration guidée) : un seul à la fois
        self._lab_owner: str | None = None
        self.lab_factory: Callable[[Config], CameraLab] = self._default_lab

    # ---------- authentification ----------
    def _database(self):
        if self.cfg.mode == "individual" and self._db is None:
            self._db = open_database(self.cfg)
        return self._db

    def login(self, username: str, password: str) -> dict:
        ctx = open_context(self.cfg, self._database(), username, password)  # lève SecurityError si refusé
        token = secrets.token_urlsafe(24)
        with self._lock:
            self._sessions[token] = ApiSession(token, ctx, self.clock())
        return {"token": token, "role": ctx.role.value, "must_change": ctx.must_change, "mode": ctx.mode_label,
                "official": ctx.make_official is not None, "admin": ctx.admin is not None}

    def session(self, token: str | None) -> ApiSession:
        with self._lock:
            s = self._sessions.get(token or "")
            if s is None:
                raise AuthExpired("Session inconnue ou expirée.")
            if self.clock() - s.last_used > self.ttl:
                self._sessions.pop(token)
                expired = s
            else:
                s.last_used, expired = self.clock(), None
        if expired:
            self._stop_run(expired)
            raise AuthExpired("Session expirée après inactivité.")
        return s

    def logout(self, token: str) -> None:
        with self._lock:
            s = self._sessions.pop(token, None)
        if s:
            self._stop_run(s)

    def change_password(self, token: str, old: str, new: str) -> None:
        s = self.session(token)
        s.ctx.change_password(old, new)
        s.ctx.must_change = False

    # ---------- lectures (droits contrôlés par la base) ----------
    def _admin(self, token: str):
        s = self.session(token)
        if s.ctx.admin is None:
            raise PermissionError("Ce rôle n'a pas accès à l'administration.")
        return s.ctx.admin

    def profiles(self, token: str) -> list[dict]:
        return [{"user_id": u, "active": a} for u, a in self._admin(token).list_profiles()]

    def audit(self, token: str, limit: int = 200) -> list[dict]:
        return self._admin(token).read_audit(limit)

    def history(self, token: str, limit: int = 200) -> list[dict]:
        out = []
        for e in reversed(self._admin(token).read_audit(max(limit * 4, 400))):
            if e["action"] != "passage":
                continue
            info = json.loads(e["detail"])
            out.append({"seq": e["seq"], "ts": e["ts"], "actor": e["actor"], "result": info.get("resultat"),
                        "profile": info.get("profil"), "nearest": info.get("plus_proche"), "rms": info.get("rms"),
                        "note": info.get("note")})
            if len(out) >= limit:
                break
        return out

    def set_profile_active(self, token: str, user_id: str, active: bool) -> None:
        self._admin(token).set_profile_active(user_id, active)

    def delete_profile(self, token: str, user_id: str) -> None:
        """Suppression effective (ligne supprimée, pages effacées) et tracée au journal signé."""
        self._admin(token).delete_profile(user_id)

    # ---------- enrôlement ----------
    def _enrol(self, token: str) -> EnrolSession:
        s = self.session(token)
        if s.enrol is None:
            raise EnrolError("Aucun enrôlement en cours.")
        return s.enrol

    def enrol_start(self, token: str, simulate: bool = False) -> dict:
        s = self.session(token)
        if s.run is not None:
            raise RunConflict("Arrêter la surveillance avant d'enrôler.")
        if not simulate:
            self._need_cameras_free()
        if s.ctx.must_change:
            raise PermissionError("Changement de mot de passe obligatoire.")
        admin = self._admin(token)
        if not simulate and (s.ctx.make_official is None or s.ctx.role not in OFFICIAL_ROLES):
            raise PermissionError("Ce rôle ne peut pas enrôler en session officielle.")
        self.enrol_cancel(token)
        orch = (s.ctx.make_test if simulate else s.ctx.make_official)()
        orch.prepare()
        s.enrol_orch = orch
        s.enrol = EnrolSession(orch, admin, simulated=simulate, balance=orch.balance)
        return s.enrol.state()

    def enrol_cancel(self, token: str) -> None:
        s = self.session(token)
        if s.enrol_orch is not None:
            s.enrol_orch.close()
        s.enrol = s.enrol_orch = None  # les marches en mémoire sont abandonnées

    def enrol_action(self, token: str, action: str, **kw) -> dict:
        e = self._enrol(token)
        if action == "consent":
            return e.consent(bool(kw.get("accepted")), kw.get("user_id", ""), kw.get("notice_version", ""))
        if action == "identity":
            return e.identity(kw.get("user_id", ""))
        if action == "prerequisites":
            cal = self.calibration_state(token)
            return e.prerequisites(bool(cal.get("remote")) or (all(c["calibrated"] for c in cal["cameras"]) and bool(cal["cameras"])), cal["balance"])
        if action == "instructions":
            return e.instructions()
        if action == "walk":
            return e.walk()
        if action == "review":
            return e.review()
        if action == "commit":
            out = e.commit()
            if e.orch is not None:
                e.orch.prepare()
            return out
        raise EnrolError("Action inconnue.")

    # ---------- administration : comptes et réglages (droits contrôlés par le coffre) ----------
    def accounts(self, token: str) -> list[dict]:
        return [{"username": u, "role": r, "active": a, "keys": w} for u, r, a, w in self._admin(token).list_accounts()]

    def create_account(self, token: str, username: str, password: str, role: str) -> None:
        self._admin(token).create_account(username, password, Role(role))

    def revoke_account(self, token: str, username: str) -> None:
        self._admin(token).revoke_account(username)

    def set_credentials(self, token: str, username: str, new_username: str | None, new_password: str | None) -> None:
        """Fondateur : change le nom et/ou le mot de passe d'un compte (y compris l'identifiant initial « admin »)."""
        s = self.session(token)
        self._admin(token).set_credentials(username, new_username, new_password)
        if username == s.ctx.username and new_username:
            s.ctx.username = new_username

    def get_rules(self, token: str) -> dict:
        return {"k": self._admin(token).get_rules().k}

    def set_rules(self, token: str, k: float) -> None:
        if not 1.0 <= k <= 10.0:
            raise ValueError("Le coefficient de tolérance doit être compris entre 1 et 10.")
        self._admin(token).set_rules(Rules(k=k))

    def integrity(self, token: str) -> list[str]:
        return list(self._admin(token).verify_integrity(True))


    # ---------- mode de fonctionnement : Individuel / Groupé (réglé avant la connexion) ----------
    def _prune(self) -> None:
        now = self.clock()
        with self._lock:
            for t in [t for t, x in self._sessions.items() if now - x.last_used > self.ttl]:
                self._sessions.pop(t)

    def _config_dir(self) -> Path:
        return self.config_path.parent if self.config_path else self.cfg.database.parent

    def setup_state(self) -> dict:
        self._prune()
        g = self.cfg.group
        return {"mode": self.cfg.mode, "editable": self.config_path is not None, "locked": bool(self._sessions),
                "group": {"certs": str(g.certs), "db_host": g.db_host, "db_port": g.db_port,
                          "certs_missing": grp.certs_missing(g.certs)} if g else None,
                "pki": grp.pki_status(self._config_dir() / grp.PKI_DIR)}

    def generate_pki(self, ips: dict) -> dict:
        """Crée les certificats des quatre machines dans <données>/pki, hors session ouverte, sans jamais écraser l'existant."""
        if self.config_path is None:
            raise ValueError("Configuration non modifiable depuis cette instance.")
        self._prune()
        if self._sessions:
            raise PermissionError("Déconnectez-vous avant de générer les certificats.")
        return grp.provision_pki(self._config_dir() / grp.PKI_DIR, ips)

    def test_group(self, certs: str, host: str, port: int) -> dict:
        grp.validate_group(certs, host, port)
        path = grp.resolve_certs(certs, self._config_dir())
        missing = grp.certs_missing(path)
        if missing:
            return {"up": False, "ms": None, "error": "fichiers absents du dossier des certificats : " + ", ".join(missing), "missing": missing}
        return {**grp.probe(host.strip(), int(port), path, "M1 base de données"), "missing": []}

    def set_setup(self, mode: str, group: dict | None) -> dict:
        """Écrit le mode dans config.yaml puis recharge. Refusé tant qu'une session est ouverte : on change de mode déconnecté."""
        if self.config_path is None:
            raise ValueError("Configuration non modifiable depuis cette instance.")
        self._prune()
        if self._sessions:
            raise PermissionError("Déconnectez-vous avant de changer de mode.")
        if mode not in ("individual", "group"):
            raise ValueError("Mode inconnu.")
        if group:
            grp.validate_group(group["certs"], group["db_host"], group["db_port"])
        elif mode == "group" and self.cfg.group is None:
            raise ValueError("Renseignez la machine 1 (adresse, port) et le dossier des certificats.")
        if mode == "group":
            certs = grp.resolve_certs(group["certs"] if group else self.cfg.group.certs, self._config_dir())
            missing = grp.certs_missing(certs)
            if missing:
                raise ValueError("Certificats manquants : " + ", ".join(missing))
        old = self.config_path.read_text(encoding="utf-8")
        tmp = self.config_path.with_suffix(".yaml.tmp")
        tmp.write_text(grp.rewrite_config(old, mode, group), encoding="utf-8")
        tmp.replace(self.config_path)
        try:
            cfg = load_config(self.config_path)
        except (OSError, KeyError, ValueError) as exc:
            self.config_path.write_text(old, encoding="utf-8")  # jamais de configuration illisible laissée derrière
            raise ValueError(f"Configuration refusée : {exc}") from None
        if self._db is not None:
            self._db.close()
            self._db = None
        self.cfg = cfg
        return self.setup_state()

    # ---------- architecture des machines et état du réseau (Groupé) ----------
    def get_cluster(self, token: str) -> dict | None:
        c = self._admin(token).get_cluster()
        return c.to_dict() if c else None

    def set_cluster(self, token: str, machines: dict) -> None:
        self._admin(token).set_cluster(ClusterConfig.from_dict(machines))

    def network(self, token: str) -> dict:
        s = self.session(token)
        if self.cfg.mode != "group" or self.cfg.group is None:
            return {"mode": self.cfg.mode, "machines": [], "declared": False}
        g = self.cfg.group
        try:
            cluster = s.ctx.admin.get_cluster() if s.ctx.admin else None
        except Exception:  # machine 1 injoignable : elle apparaîtra « hors ligne » ci-dessous
            cluster = None
        targets = [("db", g.db_host, g.db_port)]
        if cluster:
            targets += [(r, cluster.machines[r].host, cluster.machines[r].port) for r in ("fusion", "skeleton")]
        machines = [{"role": "orchestrator", "host": "local", "port": 0, "up": True, "ms": 0.0, "error": None}]
        machines += grp.probe_all(targets, grp.resolve_certs(g.certs, self._config_dir()))
        return {"mode": "group", "machines": machines, "declared": cluster is not None}

    # ---------- calibration (lecture seule) ----------
    def calibration_state(self, token: str) -> dict:
        """État de calibration par caméra, pour la vue 3D : une caméra n'est « calibrée » que si intrinsèques ET pose existent."""
        s = self.session(token)
        if self.cfg.mode == "group":  # la calibration vit sur la machine 3 : on ne lit que la balance, via la machine 1
            try:
                balance = s.ctx.admin is not None and s.ctx.admin.get_balance() is not None
            except Exception:
                balance = False
            return {"cameras": [], "balance": balance, "remote": True}
        store = CalibrationStore(self.cfg.calibration_dir)
        cams = []
        for c in self.cfg.cameras:
            try:
                intr, pose = store.load_intrinsics(c.id), store.load_pose(c.id)
            except (FileNotFoundError, ValueError, KeyError):
                cams.append({"id": c.id, "calibrated": False})
                continue
            w, h = intr.size
            cams.append({"id": c.id, "calibrated": True, "center": [float(v) for v in pose.center],
                         "forward": [float(v) for v in pose.R.T @ np.array([0.0, 0.0, 1.0])],
                         "fov_deg": math.degrees(2 * math.atan(h / 2 / float(intr.K[1, 1]))), "aspect": w / h,
                         "reproj_px": pose.reproj_px, "intrinsics_rms": intr.rms})
        try:
            store.load_balance()
            balance = True
        except (FileNotFoundError, ValueError, KeyError):
            balance = False
        return {"cameras": cams, "balance": balance}

    # ---------- installation : atelier caméras, réglage des caméras, bilan de mise en service ----------
    def _default_lab(self, cfg: Config) -> CameraLab:
        def detector():
            from ..pose2d import PoseDetector  # importé à la demande : onnxruntime est lourd
            return PoseDetector(cfg.pose_model, cfg.pose_conf)
        return CameraLab(cfg, detector_factory=detector)

    def _need_cameras_free(self) -> None:
        if self._lab is not None and self._lab.is_open:
            raise RunConflict("Fermez l'atelier caméras avant de lancer une session réelle.")

    def _no_one_using_cameras(self) -> None:
        if any(x.run is not None or x.enrol is not None for x in self._sessions.values()):
            raise RunConflict("Arrêtez la surveillance et l'enrôlement avant d'utiliser les caméras.")
        if self._lab is not None and self._lab.is_open:
            raise RunConflict("L'atelier caméras est ouvert : fermez-le d'abord.")

    def _install_admin(self, token: str) -> ApiSession:
        s = self.session(token)
        if self.cfg.mode == "group":
            raise ValueError("En mode Groupé, les caméras et la calibration se règlent sur les machines 2 et 3.")
        self._admin(token)
        if s.ctx.must_change:
            raise PermissionError("Changement de mot de passe obligatoire.")
        return s

    def _close_lab(self) -> None:
        lab, self._lab, self._lab_owner = self._lab, None, None
        if lab is not None:
            lab.close()

    def lab_open(self, token: str) -> dict:
        self._install_admin(token)
        if self._lab is not None and self._lab.is_open and self._lab_owner == token:
            return {"cameras": [c.id for c in self.cfg.cameras], "pose_available": self._lab._detector is not None}
        self._no_one_using_cameras()
        self._lab = self.lab_factory(self.cfg)
        self._lab_owner = token
        try:
            cams = self._lab.open()
        except Exception:
            self._close_lab()
            raise
        return {"cameras": cams, "pose_available": self._lab._detector is not None}

    def _the_lab(self, token: str) -> CameraLab:
        self._install_admin(token)
        if self._lab is None or not self._lab.is_open or self._lab_owner != token:
            raise LabError("Les caméras ne sont pas ouvertes.")
        return self._lab

    def lab_close(self, token: str) -> None:
        self._install_admin(token)
        if self._lab_owner == token:
            self._close_lab()

    def lab_analysis(self, token: str, pose: bool = True) -> dict:
        return self._the_lab(token).analysis(pose)

    def lab_frame(self, token: str, cam_id: str) -> bytes:
        return self._the_lab(token).jpeg(cam_id)

    def lab_start(self, token: str, kind: str, camera: str | None, count: int | None) -> dict:
        return self._the_lab(token).start(kind, camera, count)

    def lab_state(self, token: str) -> dict:
        return self._the_lab(token).state()

    def lab_finish(self, token: str) -> dict:
        return self._the_lab(token).finish()

    def lab_cancel(self, token: str) -> dict:
        lab = self._the_lab(token)
        lab.cancel()
        return lab.state()

    def get_cameras(self, token: str) -> list[dict]:
        self.session(token)
        out = []
        for c in self.cfg.cameras:
            e: dict = {"id": c.id, "source": c.source}
            e.update({k: v for k, v in (("width", c.width), ("height", c.height), ("fps", c.fps)) if v})
            out.append(e)
        return out

    def detect_cameras(self, token: str) -> list[dict]:
        self._install_admin(token)
        self._no_one_using_cameras()
        return sysm.detect_cameras()

    def set_cameras(self, token: str, cams: list[dict]) -> list[dict]:
        """Réécrit le bloc `cameras:` de config.yaml (le reste est conservé), recharge, et rend l'ancienne calibration à vérifier."""
        self._install_admin(token)
        if self.config_path is None:
            raise ValueError("Configuration non modifiable depuis cette instance.")
        self._no_one_using_cameras()
        old = self.config_path.read_text(encoding="utf-8")
        tmp = self.config_path.with_suffix(".yaml.tmp")
        tmp.write_text(sysm.rewrite_cameras(old, cams), encoding="utf-8")
        tmp.replace(self.config_path)
        try:
            cfg = load_config(self.config_path)
        except (OSError, KeyError, ValueError) as exc:
            self.config_path.write_text(old, encoding="utf-8")
            raise ValueError(f"Configuration refusée : {exc}") from None
        self._close_lab()
        self.cfg = cfg
        return self.get_cameras(token)

    def readiness(self, token: str) -> dict:
        """Bilan de mise en service : ce qui est prêt, ce qui reste à faire, et la page qui permet de le faire."""
        s = self.session(token)
        checks = [{"id": "password", "ok": not s.ctx.must_change, "page": None}]
        checks.append({"id": "mode", "ok": True, "detail": self.cfg.mode, "page": None})
        checks.append({"id": "cameras", "ok": len(self.cfg.cameras) >= 2, "detail": str(len(self.cfg.cameras)), "page": "cameras"})
        checks.append({"id": "model", "ok": self.cfg.pose_model.is_file(), "detail": str(self.cfg.pose_model), "page": None})
        if self.cfg.mode == "group":
            checks.append({"id": "calibration", "ok": True, "detail": "remote", "page": None})
        else:
            store = CalibrationStore(self.cfg.calibration_dir)
            todo = []
            for c in self.cfg.cameras:
                try:
                    store.load_intrinsics(c.id), store.load_pose(c.id)
                except (FileNotFoundError, ValueError, KeyError):
                    todo.append(c.id)
            checks.append({"id": "calibration", "ok": not todo, "detail": ", ".join(todo), "page": "cameras"})
        try:
            n = len(self._admin(token).list_profiles()) if s.ctx.admin is not None else 0
        except Exception:
            n = 0
        checks.append({"id": "profiles", "ok": n > 0, "detail": str(n), "page": "enrol"})
        return {"checks": checks, "ready": all(c["ok"] for c in checks)}

    # ---------- sauvegardes ----------
    def backups(self, token: str) -> dict:
        self._admin(token)
        data = self.cfg.database.parent
        return {"dir": str(data / sysm.BACKUP_DIR), "items": sysm.list_archives(data)}

    def backup_create(self, token: str) -> dict:
        self._admin(token)
        data = self.cfg.database.parent
        p = sysm.create_archive(data, self.cfg.database.name, __version__)
        return {"name": p.name, "size": p.stat().st_size, "dir": str(p.parent)}

    def backup_delete(self, token: str, name: str) -> None:
        s = self.session(token)
        self._admin(token)
        if s.ctx.role != Role.FOUNDER:
            raise PermissionError("Seul le Fondateur supprime une sauvegarde.")
        sysm.archive_path(self.cfg.database.parent, name).unlink()

    def backup_restore(self, token: str, name: str) -> dict:
        """Restaure une sauvegarde vérifiée (Fondateur seulement) : une sauvegarde de sécurité de l'état actuel est faite d'abord,
        toutes les sessions sont fermées et il faut se reconnecter."""
        s = self.session(token)
        self._admin(token)
        if s.ctx.role != Role.FOUNDER:
            raise PermissionError("Seul le Fondateur restaure une sauvegarde.")
        data, db_name = self.cfg.database.parent, self.cfg.database.name
        archive = sysm.archive_path(data, name)
        sysm.verify_archive(archive, db_name)  # refuse une archive altérée avant de toucher à quoi que ce soit
        safety = sysm.create_archive(data, db_name, __version__, label="avant-restauration")
        with self._lock:
            sessions = list(self._sessions.values())
            self._sessions.clear()
        for x in sessions:
            self._stop_run(x)
        self._close_lab()
        if self._db is not None:
            self._db.close()
            self._db = None
        sysm.restore_archive(archive, data, db_name)
        if self.config_path is not None:
            try:
                self.cfg = load_config(self.config_path)
            except (OSError, KeyError, ValueError) as exc:
                raise ValueError(f"Sauvegarde restaurée mais configuration illisible : {exc}") from None
        return {"restored": name, "safety": safety.name, "relogin": True}

    # ---------- mise à jour ----------
    def prepare_update(self, token: str, to_version: str) -> str:
        """Avant l'installation : arrêt des boucles, sauvegarde des données, marqueur de reprise, fermeture de SQLite.
        Réservé aux rôles ayant l'administration ; le démarrage suivant migre, vérifie et restaure si besoin."""
        self._admin(token)
        for s in list(self._sessions.values()):
            self._stop_run(s)
        if self._db is not None:
            self._db.close()
            self._db = None
        data = self.cfg.database.parent
        backup = create_backup(data, data / "backups", __version__, self.cfg.database.name)
        mark_pending(data, backup, __version__, to_version, self.cfg.database.name)
        return backup.name

    # ---------- passages ----------
    def start_run(self, token: str, simulate: bool = False, auto: bool = True, videos: dict[str, str] | None = None) -> str:
        """Une seule boucle par session. La simulation n'ouvre jamais de session officielle et n'écrit jamais en base.
        `auto` (simulation seulement) : True = défilement automatique, False = banc d'essai piloté scénario par scénario."""
        s = self.session(token)
        if s.run is not None and not s.run.thread.is_alive():
            s.run = None  # une vidéo arrivée à sa fin laisse une boucle terminée : la place est libre
        if s.run is not None:
            raise RunConflict("Une boucle de passages est déjà active.")
        if videos:
            return self._start_video(s, videos)
        if not simulate and (s.ctx.make_official is None or s.ctx.role not in OFFICIAL_ROLES):
            raise PermissionError("Ce rôle ne peut pas lancer de session officielle.")
        if s.ctx.must_change:
            raise PermissionError("Changement de mot de passe obligatoire.")
        if not simulate:
            self._need_cameras_free()
        factory = s.ctx.make_test if simulate else s.ctx.make_official
        kind = "simulation" if simulate else "official"
        run = Run(kind, None, None, sim=SimControl(auto=auto) if simulate else None)  # type: ignore[arg-type]
        run.thread = threading.Thread(target=self._loop, args=(s, run, factory), daemon=True, name=f"run-{kind}")
        s.run = run
        run.thread.start()
        return kind

    def _video_ok(self, s: ApiSession) -> None:
        if s.ctx.make_video is None:
            raise PermissionError("Le test vidéo est réservé au Fondateur et au Co-fondateur, en mode Individuel.")
        if s.ctx.must_change:
            raise PermissionError("Changement de mot de passe obligatoire.")

    def probe_video(self, token: str, path: str) -> dict:
        self._video_ok(self.session(token))
        return vt.probe_video(path)

    def _start_video(self, s: ApiSession, videos: dict[str, str]) -> str:
        """Test vidéo : le vrai moteur sur des fichiers, magasin en lecture seule, aucun passage officiel."""
        self._video_ok(s)
        for raw in videos.values():
            vt.probe_video(raw)  # refuse tout de suite un fichier absent ou illisible
        run = Run("video", None, None)  # type: ignore[arg-type]
        run.thread = threading.Thread(target=self._loop, args=(s, run, lambda: s.ctx.make_video(dict(videos))), daemon=True, name="run-video")
        s.run = run
        run.thread.start()
        return "video"

    def stop_run(self, token: str) -> None:
        self._stop_run(self.session(token))

    # ---------- banc d'essai de simulation ----------
    def _sim(self, token: str) -> SimControl:
        run = self.session(token).run
        if run is None or run.kind != "simulation" or run.sim is None:
            raise RunConflict("Aucune simulation en cours : lancez le mode test.")
        return run.sim

    def simulation_state(self, token: str) -> dict:
        run = self.session(token).run
        if run is None or run.kind != "simulation" or run.sim is None:
            return {"active": False}
        return {"active": True, **run.sim.snapshot()}

    def simulation_pass(self, token: str, scenario: str) -> dict:
        return {"queued": self._sim(token).push(scenario)}

    def simulation_settings(self, token: str, auto: bool | None, noise_px: float | None, speed: float | None) -> dict:
        sim = self._sim(token)
        sim.configure(auto, noise_px, speed)
        return {"active": True, **sim.snapshot()}

    def _stop_run(self, s: ApiSession) -> None:
        if self._lab_owner == s.token:
            self._close_lab()  # déconnexion ou expiration : les caméras sont rendues
        if s.enrol_orch is not None:
            s.enrol_orch.close()
            s.enrol = s.enrol_orch = None
        run = s.run
        if run is not None:
            run.halt.set()
            run.thread.join(timeout=10.0)
            s.run = None

    def _emit(self, kind: str, payload, s: ApiSession) -> None:
        self.hub.publish(make_envelope(kind, payload, s.token[:8]).model_dump_json())

    def _loop(self, s: ApiSession, run: Run, factory) -> None:
        orch = None
        finished = False
        try:
            self._emit("notification", NotificationPayload(level="info", code=f"run.{run.kind}", message=f"Session {run.kind} démarrée"), s)
            self._emit("decision", DecisionPayload(state=AccessState.ANALYSING, reason="initialisation"), s)
            orch = factory()
            run.orch = orch
            if run.sim is not None:
                if isinstance(orch.capture, ScenarioCapture):
                    orch.capture.control = run.sim  # le banc d'essai pilote la capture simulée
                else:
                    run.sim = None
            orch.prepare()
            if run.kind == "official":
                orch.store.start_session()  # ancre le passage au journal : pas de passage validé sans session officielle
            while not run.halt.is_set():
                if run.sim is not None and not run.sim.wait_for_work(run.halt):
                    break  # banc d'essai en attente d'un scénario : arrêt demandé
                self._emit("decision", DecisionPayload(state=AccessState.PENDING), s)
                res = orch.run_once()
                if run.kind == "video" and res is None and getattr(orch.capture, "ended", False):
                    finished = True
                    self._emit("notification", NotificationPayload(level="info", code="run.video_done", message="Vidéo terminée."), s)
                    break
                if res is None:
                    if run.sim is not None and run.sim.current is not None:
                        run.sim.finish(None)
                        self._emit("notification", NotificationPayload(level="info", code="sim.nobody", message="Simulation : personne n'est passé."), s)
                    continue
                if res.points is not None:
                    t0 = time.monotonic_ns()
                    play = res.fps or 24.0
                    for i, pp in enumerate(pose_payloads(res.points, play, t0)):
                        self._emit("pose3d", pp, s)
                        if self.pace and run.halt.wait(1.0 / (play * (run.sim.speed if run.sim else 1.0))):
                            break
                if res.raw and res.corrected:
                    mean = next((p.mean for p in orch.profiles if p.user_id == (res.decision.nearest if res.decision else None)), None)
                    self._emit("measures", measures_payload(res.raw, res.corrected, res.decision, mean), s)
                dp = decision_payload(res)
                self._emit("decision", dp, s)
                if run.sim is not None:
                    run.sim.finish(res.green, dp.state.value, res.decision.rms if res.decision else None, dp.nearest_profile, dp.reason)
                if run.kind == "video" and getattr(orch.capture, "ended", False):
                    finished = True
                    self._emit("notification", NotificationPayload(level="info", code="run.video_done", message="Vidéo terminée."), s)
                    break
                run.halt.wait((1.5 if run.sim is None or run.sim.auto else 0.3) if self.pace else 0.0)
        except Exception as exc:
            self._emit("decision", DecisionPayload(state=AccessState.ERROR, reason=f"{type(exc).__name__}: {exc}"), s)
        finally:
            if orch is not None:
                if run.kind == "official":
                    try:
                        orch.store.stop_session()
                    except Exception:
                        pass
                orch.close()
            if finished:
                self._emit("decision", DecisionPayload(state=AccessState.PENDING, reason="vidéo terminée"), s)
            elif not run.halt.is_set():
                self._emit("decision", DecisionPayload(state=AccessState.SESSION_INTERRUPTED), s)
            else:
                self._emit("decision", DecisionPayload(state=AccessState.PENDING, reason="session arrêtée"), s)

    def shutdown(self) -> None:
        """Arrêt ordonné : boucles, puis fermeture de SQLite."""
        with self._lock:
            sessions = list(self._sessions.values())
            self._sessions.clear()
        for s in sessions:
            self._stop_run(s)
        self._close_lab()
        if self._db is not None:
            self._db.close()
            self._db = None
