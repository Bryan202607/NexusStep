"""Diffusion des messages aux clients WebSocket : file bornée par client, le plus ancien message est abandonné
si le client est lent (la dernière image gagne). `publish` peut être appelé depuis n'importe quel thread."""
from __future__ import annotations

import asyncio


class Hub:
    def __init__(self, maxsize: int = 64) -> None:
        self.maxsize = maxsize
        self._subs: dict[asyncio.Queue, asyncio.AbstractEventLoop | None] = {}
        self.dropped = 0

    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(self.maxsize)
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            loop = None
        self._subs[q] = loop
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        self._subs.pop(q, None)

    def _deliver(self, q: asyncio.Queue, message: str) -> int:
        dropped = 0
        if q.full():
            q.get_nowait()
            dropped = 1
            self.dropped += 1
        q.put_nowait(message)
        return dropped

    def publish(self, message: str) -> int:
        """Renvoie le nombre de messages abandonnés immédiatement (clients lents). Depuis un autre thread, la remise
        est planifiée dans la boucle du client (asyncio.Queue n'est pas thread-safe)."""
        dropped = 0
        try:
            here = asyncio.get_running_loop()
        except RuntimeError:
            here = None
        for q, loop in list(self._subs.items()):
            if loop is None or loop is here:
                dropped += self._deliver(q, message)
            elif not loop.is_closed():
                loop.call_soon_threadsafe(self._deliver, q, message)
        return dropped
