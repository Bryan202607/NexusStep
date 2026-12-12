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
from ..ui.context import AppContext
from .enrol import EnrolError, EnrolSession
from . import group as grp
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
                          "certs_missing": grp.certs_missing(g.certs)} if g else None}

    def test_group(self, certs: str, host: str, port: int) -> dict:
        grp.validate_group(certs, host, port)
        path = grp.resolve_certs(certs, self._config_dir())
        missing = grp.certs_missing(path)
        if missing:
            return {"up": False, "ms": None, "error": "fichiers absents du dossier des certificats : " + ", ".join(missing)}
        return grp.probe(host.strip(), int(port), path, "M1 base de données")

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
    def start_run(self, token: str, simulate: bool = False) -> str:
        """Une seule boucle par session. La simulation n'ouvre jamais de session officielle et n'écrit jamais en base."""
        s = self.session(token)
        if s.run is not None:
            raise RunConflict("Une boucle de passages est déjà active.")
        if not simulate and (s.ctx.make_official is None or s.ctx.role not in OFFICIAL_ROLES):
            raise PermissionError("Ce rôle ne peut pas lancer de session officielle.")
        if s.ctx.must_change:
            raise PermissionError("Changement de mot de passe obligatoire.")
        factory = s.ctx.make_test if simulate else s.ctx.make_official
        kind = "simulation" if simulate else "official"
        run = Run(kind, None, None)  # type: ignore[arg-type]
        run.thread = threading.Thread(target=self._loop, args=(s, run, factory), daemon=True, name=f"run-{kind}")
        s.run = run
        run.thread.start()
        return kind

    def stop_run(self, token: str) -> None:
        self._stop_run(self.session(token))

    def _stop_run(self, s: ApiSession) -> None:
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
        try:
            self._emit("notification", NotificationPayload(level="info", code=f"run.{run.kind}", message=f"Session {run.kind} démarrée"), s)
            self._emit("decision", DecisionPayload(state=AccessState.ANALYSING, reason="initialisation"), s)
            orch = factory()
            run.orch = orch
            orch.prepare()
            if run.kind == "official":
                orch.store.start_session()  # ancre le passage au journal : pas de passage validé sans session officielle
            while not run.halt.is_set():
                self._emit("decision", DecisionPayload(state=AccessState.PENDING), s)
                res = orch.run_once()
                if res is None:
                    continue
                if res.points is not None:
                    t0 = time.monotonic_ns()
                    for i, pp in enumerate(pose_payloads(res.points, res.fps or 24.0, t0)):
                        self._emit("pose3d", pp, s)
                        if self.pace and run.halt.wait(1.0 / (res.fps or 24.0)):
                            break
                if res.raw and res.corrected:
                    mean = next((p.mean for p in orch.profiles if p.user_id == (res.decision.nearest if res.decision else None)), None)
                    self._emit("measures", measures_payload(res.raw, res.corrected, res.decision, mean), s)
                self._emit("decision", decision_payload(res), s)
                run.halt.wait(1.5 if self.pace else 0.0)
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
            if not run.halt.is_set():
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
        if self._db is not None:
            self._db.close()
            self._db = None
