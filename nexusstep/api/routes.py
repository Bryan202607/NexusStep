"""Routes REST /api/v1 : couche mince au-dessus de AppService. Le jeton local (Authorization: Bearer) protège toute l'API ;
la session de l'utilisateur voyage dans l'en-tête X-Session."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel

from ..calibration.geometry import CalibrationError
from ..net.wire import NetError
from ..security.crypto import AuthError, SecurityError, TamperError
from ..security.rbac import PermissionDenied
from .enrol import EnrolError
from .lab import LabError
from .service import AppService, AuthExpired, RunConflict


class LoginBody(BaseModel):
    username: str
    password: str


class PasswordBody(BaseModel):
    old: str
    new: str


class UpdateBody(BaseModel):
    to_version: str


class RunBody(BaseModel):
    simulate: bool = False
    videos: dict[str, str] | None = None  # test vidéo : {caméra -> chemin du fichier}
    auto: bool = True  # simulation seulement : False = banc d'essai piloté scénario par scénario


class SimPassBody(BaseModel):
    scenario: str


class SimSettingsBody(BaseModel):
    auto: bool | None = None
    noise_px: float | None = None
    speed: float | None = None


class AccountBody(BaseModel):
    username: str
    password: str
    role: str


class CredentialsBody(BaseModel):
    new_username: str | None = None
    new_password: str | None = None


class RulesBody(BaseModel):
    k: float


class ActiveBody(BaseModel):
    active: bool


class ConsentBody(BaseModel):
    accepted: bool
    user_id: str
    notice_version: str


class GroupBody(BaseModel):
    certs: str
    db_host: str
    db_port: int


class PkiBody(BaseModel):
    ips: dict[str, str]


class SetupBody(BaseModel):
    mode: str
    group: GroupBody | None = None


class CameraBody(BaseModel):
    id: str
    source: int | str
    width: int | None = None
    height: int | None = None
    fps: int | None = None


class CamerasBody(BaseModel):
    cameras: list[CameraBody]


class LabCalibBody(BaseModel):
    kind: str  # intrinsics | extrinsics
    camera: str | None = None
    count: int | None = None


class VideoProbeBody(BaseModel):
    path: str


class MachineBody(BaseModel):
    host: str
    port: int


class ClusterBody(BaseModel):
    machines: dict[str, MachineBody]


class IdentityBody(BaseModel):
    user_id: str


def build_router(service: AppService, require_token) -> APIRouter:
    r = APIRouter(prefix="/api/v1", dependencies=[Depends(require_token)])

    def guard(fn, *a, **kw):
        try:
            return fn(*a, **kw)
        except AuthExpired as e:
            raise HTTPException(401, str(e))
        except (AuthError,) as e:
            raise HTTPException(401, str(e))
        except (PermissionDenied, PermissionError) as e:
            raise HTTPException(403, str(e))
        except NetError as e:
            raise HTTPException(502, str(e))
        except TamperError as e:
            raise HTTPException(423, str(e))
        except EnrolError as e:
            raise HTTPException(409, str(e))
        except (RunConflict, LabError) as e:
            raise HTTPException(409, str(e))
        except CalibrationError as e:
            raise HTTPException(422, str(e))
        except (SecurityError, ValueError, KeyError) as e:
            raise HTTPException(400, str(e))

    def sess(x_session: str | None = Header(default=None)) -> str:
        return x_session or ""

    @r.post("/auth/login")
    def login(b: LoginBody) -> dict:
        return guard(service.login, b.username, b.password)

    @r.post("/auth/logout")
    def logout(t: str = Depends(sess)) -> dict:
        guard(service.logout, t)
        return {"ok": True}

    @r.post("/auth/password")
    def password(b: PasswordBody, t: str = Depends(sess)) -> dict:
        guard(service.change_password, t, b.old, b.new)
        return {"ok": True}

    @r.get("/profiles")
    def profiles(t: str = Depends(sess)) -> list:
        return guard(service.profiles, t)

    @r.patch("/profiles/{user_id}")
    def profile_active(user_id: str, b: ActiveBody, t: str = Depends(sess)) -> dict:
        guard(service.set_profile_active, t, user_id, b.active)
        return {"ok": True}

    @r.delete("/profiles/{user_id}")
    def profile_delete(user_id: str, t: str = Depends(sess)) -> dict:
        guard(service.delete_profile, t, user_id)
        return {"ok": True}

    @r.post("/enrol")
    def enrol_start(b: RunBody, t: str = Depends(sess)) -> dict:
        return guard(service.enrol_start, t, b.simulate)

    @r.post("/enrol/consent")
    def enrol_consent(b: ConsentBody, t: str = Depends(sess)) -> dict:
        return guard(service.enrol_action, t, "consent", accepted=b.accepted, user_id=b.user_id, notice_version=b.notice_version)

    @r.post("/enrol/identity")
    def enrol_identity(b: IdentityBody, t: str = Depends(sess)) -> dict:
        return guard(service.enrol_action, t, "identity", user_id=b.user_id)

    @r.post("/enrol/{action}")
    def enrol_step(action: str, t: str = Depends(sess)) -> dict:
        if action not in ("prerequisites", "instructions", "walk", "review", "commit"):
            raise HTTPException(404, "Action inconnue.")
        return guard(service.enrol_action, t, action)

    @r.delete("/enrol")
    def enrol_cancel(t: str = Depends(sess)) -> dict:
        guard(service.enrol_cancel, t)
        return {"ok": True}

    @r.get("/admin/accounts")
    def accounts(t: str = Depends(sess)) -> list:
        return guard(service.accounts, t)

    @r.post("/admin/accounts")
    def account_create(b: AccountBody, t: str = Depends(sess)) -> dict:
        guard(service.create_account, t, b.username, b.password, b.role)
        return {"ok": True}

    @r.delete("/admin/accounts/{username}")
    def account_revoke(username: str, t: str = Depends(sess)) -> dict:
        guard(service.revoke_account, t, username)
        return {"ok": True}

    @r.patch("/admin/accounts/{username}")
    def account_credentials(username: str, b: CredentialsBody, t: str = Depends(sess)) -> dict:
        guard(service.set_credentials, t, username, b.new_username, b.new_password)
        return {"ok": True}

    @r.get("/settings/rules")
    def rules_get(t: str = Depends(sess)) -> dict:
        return guard(service.get_rules, t)

    @r.put("/settings/rules")
    def rules_set(b: RulesBody, t: str = Depends(sess)) -> dict:
        guard(service.set_rules, t, b.k)
        return {"ok": True}

    @r.get("/setup")
    def setup_get() -> dict:
        return service.setup_state()

    @r.put("/setup")
    def setup_put(b: SetupBody) -> dict:
        return guard(service.set_setup, b.mode, b.group.model_dump() if b.group else None)

    @r.post("/setup/test")
    def setup_test(b: GroupBody) -> dict:
        return guard(service.test_group, b.certs, b.db_host, b.db_port)

    @r.post("/setup/pki")
    def setup_pki(b: PkiBody) -> dict:
        return guard(service.generate_pki, b.ips)

    @r.get("/cameras/config")
    def cameras_get(t: str = Depends(sess)) -> dict:
        return {"cameras": guard(service.get_cameras, t)}

    @r.put("/cameras/config")
    def cameras_put(b: CamerasBody, t: str = Depends(sess)) -> dict:
        return {"cameras": guard(service.set_cameras, t, [c.model_dump(exclude_none=True) for c in b.cameras])}

    @r.post("/cameras/detect")
    def cameras_detect(t: str = Depends(sess)) -> dict:
        return {"found": guard(service.detect_cameras, t)}

    @r.post("/lab/open")
    def lab_open(t: str = Depends(sess)) -> dict:
        return guard(service.lab_open, t)

    @r.post("/lab/close")
    def lab_close(t: str = Depends(sess)) -> dict:
        guard(service.lab_close, t)
        return {"ok": True}

    @r.get("/lab/analysis")
    def lab_analysis(pose: bool = True, t: str = Depends(sess)) -> dict:
        return guard(service.lab_analysis, t, pose)

    @r.get("/lab/frame/{cam_id}.jpg")
    def lab_frame(cam_id: str, t: str = Depends(sess)) -> Response:
        return Response(content=guard(service.lab_frame, t, cam_id), media_type="image/jpeg", headers={"Cache-Control": "no-store"})

    @r.post("/lab/calibration")
    def lab_calib_start(b: LabCalibBody, t: str = Depends(sess)) -> dict:
        return guard(service.lab_start, t, b.kind, b.camera, b.count)

    @r.get("/lab/calibration")
    def lab_calib_state(t: str = Depends(sess)) -> dict:
        return guard(service.lab_state, t)

    @r.post("/lab/calibration/finish")
    def lab_calib_finish(t: str = Depends(sess)) -> dict:
        return guard(service.lab_finish, t)

    @r.delete("/lab/calibration")
    def lab_calib_cancel(t: str = Depends(sess)) -> dict:
        return guard(service.lab_cancel, t)

    @r.get("/system/readiness")
    def readiness(t: str = Depends(sess)) -> dict:
        return guard(service.readiness, t)

    @r.get("/backups")
    def backups_list(t: str = Depends(sess)) -> dict:
        return guard(service.backups, t)

    @r.post("/backups")
    def backups_create(t: str = Depends(sess)) -> dict:
        return guard(service.backup_create, t)

    @r.post("/backups/{name}/restore")
    def backups_restore(name: str, t: str = Depends(sess)) -> dict:
        return guard(service.backup_restore, t, name)

    @r.delete("/backups/{name}")
    def backups_delete(name: str, t: str = Depends(sess)) -> dict:
        guard(service.backup_delete, t, name)
        return {"ok": True}

    @r.get("/admin/cluster")
    def cluster_get(t: str = Depends(sess)) -> dict:
        return {"machines": guard(service.get_cluster, t)}

    @r.put("/admin/cluster")
    def cluster_put(b: ClusterBody, t: str = Depends(sess)) -> dict:
        guard(service.set_cluster, t, {k: v.model_dump() for k, v in b.machines.items()})
        return {"ok": True}

    @r.get("/network")
    def network(t: str = Depends(sess)) -> dict:
        return guard(service.network, t)

    @r.get("/history")
    def history(limit: int = 200, t: str = Depends(sess)) -> list:
        return guard(service.history, t, min(max(limit, 1), 1000))

    @r.get("/admin/audit")
    def audit(limit: int = 200, t: str = Depends(sess)) -> list:
        return guard(service.audit, t, min(max(limit, 1), 1000))

    @r.get("/admin/integrity")
    def integrity(t: str = Depends(sess)) -> dict:
        problems = guard(service.integrity, t)
        return {"ok": not problems, "problems": problems}

    @r.get("/calibration")
    def calibration(t: str = Depends(sess)) -> dict:
        return guard(service.calibration_state, t)

    @r.post("/system/prepare-update")
    def prepare_update(b: UpdateBody, t: str = Depends(sess)) -> dict:
        return {"backup": guard(service.prepare_update, t, b.to_version)}

    @r.post("/sessions")
    def start(b: RunBody, t: str = Depends(sess)) -> dict:
        return {"kind": guard(service.start_run, t, b.simulate, b.auto, b.videos)}

    @r.post("/video/probe")
    def video_probe(b: VideoProbeBody, t: str = Depends(sess)) -> dict:
        return guard(service.probe_video, t, b.path)

    @r.get("/simulation")
    def simulation(t: str = Depends(sess)) -> dict:
        return guard(service.simulation_state, t)

    @r.post("/simulation/pass")
    def simulation_pass(b: SimPassBody, t: str = Depends(sess)) -> dict:
        return guard(service.simulation_pass, t, b.scenario)

    @r.put("/simulation/settings")
    def simulation_settings(b: SimSettingsBody, t: str = Depends(sess)) -> dict:
        return guard(service.simulation_settings, t, b.auto, b.noise_px, b.speed)

    @r.post("/sessions/stop")
    def stop(t: str = Depends(sess)) -> dict:
        guard(service.stop_run, t)
        return {"ok": True}

    return r
