"""Application FastAPI locale. Lancement : python -m nexusstep.api  (le jeton arrive par NEXUSSTEP_TOKEN)."""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager

from fastapi.middleware.cors import CORSMiddleware
from fastapi import Depends, FastAPI, Header, HTTPException, Query, WebSocket, WebSocketDisconnect

from .. import __version__
from ..migrations import target_version
from .auth import check_token
from .hub import Hub
from .routes import build_router
from .service import AppService
from .video import VideoBus
from .schemas import SCHEMA_VERSION
from .settings import ApiSettings


ALLOWED_ORIGINS = ["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost", "http://localhost:1420"]


def create_app(settings: ApiSettings | None = None, service: AppService | None = None,
               hub: Hub | None = None) -> FastAPI:
    cfg = settings or ApiSettings()
    hub = hub or (service.hub if service else Hub())
    bus = VideoBus()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.cfg, app.state.hub, app.state.video = cfg, hub, bus
        yield
        if service is not None:
            service.shutdown()  # boucles de passages, puis fermeture de SQLite

    app = FastAPI(title="NexusStep API", version=__version__, lifespan=lifespan, docs_url=None, redoc_url=None)

    # La fenêtre Tauri a sa propre origine (Windows : http://tauri.localhost) : sans cette liste le navigateur embarqué bloque les appels
    # (« Failed to fetch »). Liste fermée, jamais « * » ; le jeton reste exigé sur chaque appel.
    app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
                       allow_headers=["Authorization", "Content-Type", "X-Session"], max_age=600)

    def require_token(authorization: str | None = Header(default=None)) -> None:
        if not check_token(cfg.token, authorization):
            raise HTTPException(401, "Jeton invalide.")

    @app.get("/health")
    def health() -> dict:
        return {"ok": True}

    @app.get("/api/v1/system/version", dependencies=[Depends(require_token)])
    def version() -> dict:
        return {"app": __version__, "schema_protocol": SCHEMA_VERSION, "db_schema": target_version()}

    if service is not None:
        app.include_router(build_router(service, require_token))

    @app.websocket("/ws/events")
    async def events(ws: WebSocket, token: str | None = Query(default=None)) -> None:
        if not check_token(cfg.token, ws.headers.get("authorization"), token):
            await ws.close(code=4401)
            return
        await ws.accept()
        q = hub.subscribe()
        try:
            while True:
                await ws.send_text(await q.get())
        except (WebSocketDisconnect, asyncio.CancelledError):
            pass
        finally:
            hub.unsubscribe(q)

    @app.websocket("/ws/video/{cam_id}")
    async def video(ws: WebSocket, cam_id: str, token: str | None = Query(default=None)) -> None:
        if not check_token(cfg.token, ws.headers.get("authorization"), token):
            await ws.close(code=4401)
            return
        await ws.accept()
        last = 0
        try:
            while True:
                item = bus.latest(cam_id, last)
                if item is None:
                    await asyncio.sleep(0.01)
                    continue
                last = item[0]
                await ws.send_bytes(item[1])  # JPEG brut + en-tête de 24 octets : aucun base64
        except (WebSocketDisconnect, asyncio.CancelledError):
            pass

    return app
