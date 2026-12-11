# NexusStep Desktop (Tauri v2 + React + Three.js)

Source écrite en Phase 3 ; **non compilée** dans l'environnement de développement initial (pas de réseau pour `npm install`).

    cd desktop && npm install
    npm run typecheck     # tsc : application + logique pure
    npm test              # tests de la logique pure (Node 22, sans dépendance)
    npm run dev           # interface seule (Vite) ; l'application Tauri injecte window.__NEXUSSTEP__ = {base, token}

Contrat avec le backend : `src/lib/protocol.schema.json` (généré par `python -m nexusstep.api.schemas.export`, vérifié par `tests/test_contract.py`).
Coque Tauri : `src-tauri/` (sidecar `nexusstep-backend`, jeton éphémère généré par le code Rust, capacités minimales). Pour construire :

1. Empaqueter le backend : `pyinstaller` sur `nexusstep/api/__main__.py`, nommé `src-tauri/binaries/nexusstep-backend-<triplet>.exe`
   (triplet : `rustc -vV`, par ex. `x86_64-pc-windows-msvc`). Non fait ici.
2. Mises à jour : `tauri signer generate`, puis remplacer `pubkey` et `endpoints` dans `src-tauri/tauri.conf.json` (valeurs marquées REMPLACER).
   Avant d'installer une mise à jour, l'interface appelle `POST /api/v1/system/prepare-update` (sauvegarde + marqueur) ; au démarrage suivant le
   backend migre, vérifie l'intégrité et restaure les DONNÉES si besoin. Le retour aux anciens binaires n'est pas géré par l'updater Tauri.
3. `npm run tauri build`.

Reste à faire : les autres pages (enrôlement, historique, statistiques, administration, sécurité, aide).
