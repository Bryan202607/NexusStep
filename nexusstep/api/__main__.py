"""python -m nexusstep.api : backend local de l'application de bureau. Le jeton arrive par NEXUSSTEP_TOKEN (obligatoire)."""
from __future__ import annotations

import os
import sys
from pathlib import Path

from .. import __version__
from ..app import prepare_user_dir, user_data_dir
from ..config import load_config
from ..updater.boot import post_update
from .hub import Hub
from .serve import announce_ready, bind_local_socket, watch_stdin
from .service import AppService
from .settings import ApiSettings


def main() -> int:
    settings = ApiSettings()
    if len(settings.token) < 16:
        sys.stderr.write("NEXUSSTEP_TOKEN absent ou trop court : démarrage refusé.\n")
        return 2
    import uvicorn
    from .main import create_app

    data = Path(os.environ.get("NEXUSSTEP_DATA", user_data_dir()))
    config_path = prepare_user_dir(data)
    cfg = load_config(config_path)  # prepare_user_dir renvoie le chemin de config.yaml (copié de l'exemple au premier lancement)
    report = post_update(data, __version__, verify=lambda: _verify(cfg))
    service = AppService(cfg, Hub(), config_path=config_path)
    app = create_app(settings, service)
    app.state.update_report = report
    sock = bind_local_socket()
    server = uvicorn.Server(uvicorn.Config(app, log_level="warning"))
    watch_stdin(sys.stdin, lambda: setattr(server, "should_exit", True))
    announce_ready(sys.stdout, sock.getsockname()[1], __version__)
    server.run(sockets=[sock])  # à la sortie, le « lifespan » ferme les boucles puis SQLite
    return 0


def _verify(cfg) -> list[str]:
    from ..app import open_database
    if cfg.mode != "individual" or not cfg.database.exists():
        return []
    with open_database(cfg) as db:
        return list(db.verify_integrity(True))


if __name__ == "__main__":
    raise SystemExit(main())
