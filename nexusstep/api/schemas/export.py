"""Exporte le contrat WebSocket en JSON Schema : python -m nexusstep.api.schemas.export > desktop/src/lib/protocol.schema.json
Le test tests/test_contract.py vérifie que le fichier versionné est à jour et que le miroir Zod / TypeScript n'a pas dérivé."""
from __future__ import annotations

import json
import sys

from .messages import SCHEMA_VERSION, AccessState, Envelope, _PAYLOADS


def build() -> dict:
    return {"version": SCHEMA_VERSION, "envelope": Envelope.model_json_schema(),
            "payloads": {k: m.model_json_schema() for k, m in sorted(_PAYLOADS.items())},
            "access_states": [s.value for s in AccessState]}


if __name__ == "__main__":
    sys.stdout.write(json.dumps(build(), indent=1, ensure_ascii=False, sort_keys=True) + "\n")
