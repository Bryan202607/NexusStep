"""Démarrage du backend en processus fils de l'application de bureau (Tauri) : socket local aléatoire, ligne d'état sur stdout,
arrêt propre sur ordre (stdin) ou si l'application disparaît (stdin fermé)."""
from __future__ import annotations

import json
import socket
import threading
from typing import Callable, TextIO

READY_PREFIX = "NEXUSSTEP_READY "
STOP_WORD = "shutdown"


def bind_local_socket() -> socket.socket:
    """Port libre sur la boucle locale uniquement : jamais accessible depuis le réseau."""
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.bind(("127.0.0.1", 0))
    s.listen(128)
    return s


def announce_ready(out: TextIO, port: int, version: str) -> None:
    out.write(READY_PREFIX + json.dumps({"port": port, "version": version}) + "\n")
    out.flush()


def parse_ready(line: str) -> dict | None:
    return json.loads(line[len(READY_PREFIX):]) if line.startswith(READY_PREFIX) else None


def watch_stdin(stream: TextIO, on_stop: Callable[[], None]) -> threading.Thread:
    """Appelle on_stop quand l'application demande l'arrêt (« shutdown ») ou ferme le tube (application fermée ou plantée)."""
    def run() -> None:
        for line in stream:
            if line.strip() == STOP_WORD:
                break
        on_stop()
    t = threading.Thread(target=run, daemon=True, name="stdin-watch")
    t.start()
    return t
