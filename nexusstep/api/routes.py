"""Routes REST /api/v1 : couche mince au-dessus de AppService. Le jeton local (Authorization: Bearer) protège toute l'API ;
la session de l'utilisateur voyage dans l'en-tête X-Session."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel

from ..net.wire import NetError
from ..security.crypto import AuthError, SecurityError, TamperError
from ..security.rbac import PermissionDenied
from .enrol import EnrolError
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


class SetupBody(BaseModel):
    mode: str
    group: GroupBody | None = None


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
        except RunConflict as e:
            raise HTTPException(409, str(e))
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
        return {"kind": guard(service.start_run, t, b.simulate)}

    @r.post("/sessions/stop")
    def stop(t: str = Depends(sess)) -> dict:
        guard(service.stop_run, t)
        return {"ok": True}

    return r
