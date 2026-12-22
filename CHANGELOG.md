# Journal des versions

## 0.14.0 — 2026-12-21
- Test vidéo : traiter des vidéos enregistrées avec le vrai moteur (deuxième mode test)

## 0.13.2 — 2026-12-20
- Menu seulement sur l'accueil avec bouton Retour, panneau de session et barre de vue reculables, barres de défilement discrètes

## 0.13.1 — 2026-12-13
- Mode Groupé : génération des certificats depuis l'application (autorité + 4 machines), messages d'erreur clairs, jamais d'écrasement

## 0.13.0 — 2026-12-13
- Simulation interactive : banc d'essai à scénarios (personnes, allures, pannes), bruit et vitesse réglables, attendu/obtenu, bandeau SIMULATION

## 0.12.0 — 2026-12-12
- Refonte visuelle : palette chaude, accueil à widgets, menu et en-tête, choix Individuel/Groupé à la connexion, architecture des machines, écrans restylés

## 0.11.10 — 2026-12-12
- Test CORS sans httpx (appel ASGI direct)

## 0.11.9 — 2026-12-11
- Backend : CORS pour la fenêtre Tauri (corrige « Failed to fetch » à la connexion)

## 0.11.8 — 2026-12-11
- CI : chemins absolus pour les données du sidecar

## 0.11.7 — 2026-12-11
- Backend empaqueté : config.example.yaml embarqué, chemin de configuration corrigé, test de démarrage du processus

## 0.11.6 — 2026-12-11
- Rediffusion terminée = fin de passage (plus de faux CaptureError) ; relance automatique des tests temporels en CI

## 0.11.5 — 2026-12-11
- Diagnostic Windows (base fermée avant nettoyage) ; test de fumée du backend plus bavard ; paquets FastAPI/Starlette collectés dans le sidecar

## 0.11.4 — 2026-12-11
- Correctifs CI : types TypeScript (vue 3D, store), tests dépendant de Windows (délai réseau, cadence de capture)

## 0.11.3 — 2026-12-11
- CI : retour à actions/checkout (dépôt SHA-1)

## 0.11.2 — 2026-12-11
- CI : dépôt SHA-256, clonage manuel à la place d'actions/checkout ; .gitignore garde l'icône Tauri

## 0.11.1 — 2026-12-10
- Vue 3D : bascule Direct/Figé, masquage, vues Gauche/Dessous, orthographique, vue depuis caméra, raccourcis Blender

## 0.11.0 — 2026-12-10
- Guide intégré à l'application (recherche) et assistant de diagnostic

## 0.10.2 — 2026-12-10
- Notifications, guide d'utilisation (docs/GUIDE_UTILISATEUR.md), navigation 3D façon Blender

## 0.10.1 — 2026-12-10
- Pages Administration, Paramètres, Caméras, Sécurité, Aide, À propos ; API comptes et tolérance

## 0.10.0 — 2026-12-10
- Enrôlement en 8 étapes avec consentement tracé, profils (activation, suppression effective), historique, navigation ; CI GitHub (tests, front, sidecar PyInstaller, installeur Tauri)

## 0.9.4 — 2026-12-10
- Coque Tauri (sidecar Python, jeton éphémère, arrêt propre), connexion + changement de mot de passe obligatoire, calibration exposée à la vue 3D, reprise après mise à jour (migrations, vérification, restauration des données), backend lancé par python -m nexusstep.api, sauvegarde suivant le nom de base configuré.

## 0.9.3 — 2026-12-10
- Frontend desktop (Tauri/React/Three.js, source non compilée ici) : zones du tableau de bord (viewport 3D plein cadre, fenêtre vidéo flottante qui ne masque jamais la brindille, décision et mesures groupées), logique pure testée (fenêtre, vues Blender, lissage, brindille, mesures, overlay 2D, en-tête vidéo), miroir Zod du protocole + JSON Schema vérifié par pytest.

## 0.9.2 — 2026-12-09
- API : couche de service (sessions avec expiration, profils, historique, intégrité, boucle de passages typée), routes REST /api/v1, hub WebSocket thread-safe. La simulation n'écrit jamais au journal officiel.

## 0.9.1 — 2026-12-09
- Capture : instant pris juste après grab(), tampon de trames par caméra, appariement par proximité temporelle sans réutilisation de trame, SyncMonitor branché (MultiCapture.sync_stats) ; transport vidéo binaire (VideoBus, VideoPump, /ws/video/{cam}).

## 0.9.0 — 2026-12-09
- API locale (schémas WebSocket typés, jeton, hub), synchronisation des caméras (SyncMonitor, FrameAligner), migrations de schéma, mise à jour avec sauvegarde et retour arrière, SecureDB.close().

## 0.8.0 — 2026-12-06
- Vue 4 caméras et 3D : collage 2x2 des caméras avec la brindille, mode Image (3D orbitable) et mode Vidéo, export PNG et AVI ; miniatures en mémoire seulement (option preview).

## 0.7.1 — 2026-12-06
- Application Windows : exécutable, installeur et zip nommés avec la version ; données dans %APPDATA%\NexusStep ; diagnostic intégré (--selftest) ; journal de bogues.

## 0.7.0 — 2026-12-05
- Administration : profils, calibration balance, comptes, architecture Groupée, journal d'audit, renouvellement des clés.

## 0.6.0 — 2026-12-05
- Capture live des caméras, détection de marche, interface PySide6 (connexion, écran de contrôle, mode test).

## 0.5.0 — 2026-12-05
- Mode Groupé : TLS mutuel entre les 4 machines, maître d'orchestre, refus par défaut, sessions officielles.

## 0.4.0 — 2026-12-05
- Base sécurisée : chiffrement AES-256-GCM, signatures Ed25519, journal chaîné, comptes et rôles.

## 0.3.0 — 2026-12-05
- Mesures biométriques des jambes, calibration « balance », clé de signature.

## 0.2.0 — 2026-12-05
- Détection 2D des poses (ONNX, Nvidia et AMD), triangulation 3D, brindille.

## 0.1.0 — 2026-12-05
- Capture multi-caméras synchronisée et calibration (intrinsèque et extrinsèque).
