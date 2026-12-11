"""Jeton de session local : généré au lancement par l'application de bureau, transmis au backend, jamais stocké côté frontend."""
from __future__ import annotations

import hmac
import secrets


def new_token() -> str:
    return secrets.token_urlsafe(32)


def check_token(expected: str, header: str | None, query: str | None = None) -> bool:
    """`Authorization: Bearer <jeton>` (REST) ou `?token=` (WebSocket, le navigateur ne pouvant poser d'en-tête)."""
    candidate = None
    if header and header.lower().startswith("bearer "):
        candidate = header[7:].strip()
    elif query:
        candidate = query
    return bool(expected) and candidate is not None and hmac.compare_digest(candidate.encode(), expected.encode())
