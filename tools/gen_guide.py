"""Guide utilisateur -> JSON embarqué dans l'application : python tools/gen_guide.py > desktop/src/features/help/guide.fr.json
Une section par titre « ## ». Le test de contrat vérifie que le JSON suit toujours le guide."""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def build(text: str) -> list[dict]:
    sections, cur = [], None
    for line in text.splitlines():
        if line.startswith("## "):
            title = line[3:].strip()
            cur = {"id": re.sub(r"[^a-z0-9]+", "-", re.sub(r"^\d+\.\s*", "", title).lower().translate(str.maketrans("éèêàâîôûùç", "eeeaaiouuc"))).strip("-"), "title": title, "body": []}
            sections.append(cur)
        elif cur is not None:
            cur["body"].append(line)
    for s in sections:
        s["body"] = "\n".join(s["body"]).strip()
    return sections


if __name__ == "__main__":
    out = json.dumps(build((ROOT / "docs" / "GUIDE_UTILISATEUR.md").read_text(encoding="utf-8")), ensure_ascii=False, indent=1)
    sys.stdout.write(out + "\n")
