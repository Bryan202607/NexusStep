# NexusStep — Guide d'utilisation

NexusStep contrôle l'accès à un lieu par l'analyse 3D de la démarche : quatre caméras synchronisées reconstruisent le squelette (17 articulations), 14 mesures de marche sont comparées au profil enrôlé de chaque personne. **Seule la décision « ACCÈS AUTORISÉ » ouvre l'accès ; tout autre état (erreur, caméras indisponibles, données insuffisantes, etc.) refuse.**

## 1. Installation et premier lancement
1. Installer `NexusStep-Setup-<version>.exe` (Windows). Les données (configuration, base chiffrée, calibration, modèle, journal) sont dans `%APPDATA%\NexusStep` ; elles survivent aux mises à jour et à la désinstallation de l'application.
2. Au premier lancement, ouvrir `%APPDATA%\NexusStep\config.yaml` et y renseigner les quatre caméras, puis calibrer (section 6).
3. Connexion initiale : identifiant **admin**, mot de passe **admin**. L'application impose de le changer immédiatement ; changez aussi l'identifiant dans **Administration** (le Fondateur peut le renommer).
4. Mot de passe : 8 caractères minimum. Après plusieurs échecs, le compte est temporairement verrouillé.

## 2. Rôles
| Rôle | Peut |
|---|---|
| Fondateur | Tout : comptes, clés, profils, réglages, journal, surveillance officielle |
| Co-fondateur | Profils, réglages, journal, surveillance officielle |
| Développeur | Simulation et diagnostic uniquement ; aucune session officielle, aucun accès aux profils |

Les droits sont contrôlés par le serveur : un bouton masqué n'est qu'un confort, une action non autorisée est refusée (403).

## 3. Surveillance en direct
Trois zones :
- **Vue 3D en direct (zone principale)** : squelette (17 sphères, 16 os) et caméras calibrées, mis à jour en temps réel. Boutons de la barre du haut : **Direct / Figé** (fige l'affichage sur la dernière image, le flux continue), **œil barré** (masque la vue 3D pour libérer la carte graphique ; un bouton permet de la réafficher), puis les vues Face, Arrière, Droite, Gauche, Dessus, Dessous, la bascule **Perspective / Orthographique**, **Voir depuis une caméra** et **Réinitialiser**.
  - **Souris (comme Blender)** : clic milieu (ou gauche) pour tourner, Maj + clic ou clic droit pour déplacer, molette pour zoomer.
  - **Clavier** (pointeur au-dessus de la vue ; pavé numérique, ou chiffres de la rangée du haut) : `1` face, `3` droite, `7` dessus (avec `Ctrl` : vue opposée), `5` perspective/orthographique, `0` vue depuis chaque caméra calibrée tour à tour, `4` `6` `8` `2` tourner par pas de 15°, `.` cadrer la brindille, `+` `-` zoom, `Début` vue d'ensemble.
- **Fenêtre vidéo flottante** (en haut à gauche) : déplaçable, redimensionnable, réductible, épinglable, masquable ; Cam 0 à 3, mosaïque 2×2, plein écran ; FPS et latence ; squelette 2D synchronisé avec l'image.
- **Panneau de décision et mesures** (à droite) : état d'accès en grand, puis les 14 mesures groupées (segments, appuis, rythme, articulations) avec leur écart au profil.

Boutons :
- **Surveillance officielle** : sessions réelles, passages inscrits au journal signé. Exige des caméras calibrées et une balance validée ; réservé au Fondateur et au Co-fondateur.
- **Simulation** : données synthétiques pour essayer l'interface. **Rien n'est jamais écrit au journal officiel** et une simulation ne remplace jamais la biométrie réelle.

Si les caméras sont désynchronisées (écart au-delà de la tolérance), le passage est rejeté avant triangulation : l'état affiche « Données insuffisantes » ou « Calibration requise » plutôt qu'un résultat douteux.

## 4. Enrôler une personne
Menu **Enrôlement**, 8 étapes dans l'ordre :
1. **Consentement** : lire l'avis à la personne, saisir son identifiant, cocher le consentement explicite. Il est inscrit au journal signé (qui, pour qui, version de l'avis) avant toute mesure.
2. **Identité** : confirmer l'identifiant.
3. **Prérequis** : caméras calibrées et balance validée (session officielle).
4. **Consignes** : la personne marche normalement, d'un bout à l'autre, sans s'arrêter, seule dans le champ.
5. à 7. **Trois marches** minimum.
8. **Vérification** : moyenne, écart-type et tolérance par mesure ; les mesures instables sont signalées (refaire une marche). Vous pouvez ajouter des marches (10 maximum) puis **Enregistrer le profil**.

Les marches ne sont pas conservées après l'enregistrement. L'option **mode simulation** n'enregistre rien.

## 5. Profils, historique, administration
- **Profils biométriques** : activer, désactiver ou **supprimer**. La suppression est effective (données effacées de la base) et tracée au journal ; c'est ainsi que s'exerce le retrait du consentement.
- **Historique** : tous les passages (autorisé/refusé, profil le plus proche, écart), filtrables et triables.
- **Administration** : créer ou révoquer des comptes, changer identifiants et mots de passe, vérifier l'**intégrité** de la base (signatures, chaîne du journal) et consulter le **journal d'audit**.
- **Paramètres** : langue (français, anglais) ; coefficient de tolérance **k** (nombre d'écarts-types admis ; plus il est grand, plus l'accès est permissif — chaque changement est tracé).
- **Notifications** : alertes de la session (caméras, synchronisation, erreurs).

## 6. Caméras et calibration
La page **Caméras et calibration** montre l'état. La calibration se fait avec les outils du moteur :
```
python -m nexusstep.calibration intrinsics cam0     # une fois par caméra, à la résolution d'usage
python -m nexusstep.calibration extrinsics          # mire à plat au sol, vue des 4 caméras
```
La **balance** corrige les mesures à partir de valeurs réelles (en mm) et de marches mesurées. Une caméra n'est « calibrée » que si ses intrinsèques et sa pose existent ; changer la résolution impose de recalibrer.

## 7. Mises à jour et sauvegardes
Avant d'installer une mise à jour, l'application arrête les sessions, ferme les caméras et la base, puis sauvegarde base, configuration, ancre de confiance et calibration (avec empreintes). Au redémarrage suivant, elle migre le schéma, vérifie l'intégrité et **restaure automatiquement les données** si la vérification échoue. Conservez en plus une copie externe de `%APPDATA%\NexusStep`.

## 8. Dépannage
| Symptôme | Piste |
|---|---|
| « Caméras indisponibles » | Vérifier câbles et identifiants dans `config.yaml` ; fermer les autres applications qui utilisent les caméras |
| « Calibration requise » | Calibrer les caméras (section 6) ; vérifier la résolution |
| « Données insuffisantes » | Marche trop courte, personne partiellement visible ou caméras désynchronisées : refaire le passage |
| Connexion refusée | Mot de passe erroné ou compte verrouillé quelques minutes ; compte révoqué : voir le Fondateur |
| Intégrité en échec | Ne pas utiliser en officiel ; restaurer la dernière sauvegarde et contacter le support |
| Journal technique | `%APPDATA%\NexusStep\nexusstep.log` |

## 9. Sécurité et confidentialité
- Les images vidéo ne sont pas enregistrées ; seules les mesures du profil sont stockées, chiffrées (AES-256-GCM) et signées.
- Mots de passe : Argon2id. Journal d'audit signé (Ed25519) et chaîné.
- L'interface ne contient aucun secret ; le lien interface/moteur est local (127.0.0.1, jeton éphémère).
- Aucune donnée biométrique ne quitte la machine.
- **Avant tout usage commercial** : faire valider juridiquement l'avis de consentement, les CGU, la licence utilisateur final et la politique de confidentialité (RGPD, droit camerounais, droit américain). Les textes de l'application sont des modèles. Vérifier aussi la licence du modèle de pose (YOLOv8 est sous AGPL-3.0).

## 10. Accueil et mode Groupé (plusieurs machines)
**Accueil.** Après la connexion, l'écran d'accueil résume la journée : accès autorisés (anneau de progression), passages, refus et profils actifs avec la comparaison à la veille, activité heure par heure, derniers passages, état des caméras et de la balance, et accès direct à l'assistant. L'historique et les profils n'apparaissent que pour les rôles autorisés.

**Choisir le mode.** Sur l'écran de connexion, choisissez :
- **Individuel** : une seule machine, base chiffrée locale.
- **Groupé** : plusieurs machines reliées par un réseau sécurisé (TLS mutuel). Renseignez l'adresse et le port de la **machine 1** (base de données, 7001 par défaut) et le dossier des certificats (`node.crt`, `node.key` et `ca.crt`). **Tester la connexion** vérifie que la machine 1 répond ; **Enregistrer le mode** l'écrit dans `config.yaml`. La connexion reste bloquée tant que le mode modifié n'est pas enregistré.

Pour changer de mode, déconnectez-vous d'abord : le changement est refusé tant qu'une session est ouverte. En mode Groupé, les identifiants sont ceux de la base de la machine 1.

**Les quatre machines.** Machine 1 : base de données ; machine 2 : fusion 3D (caméras) ; machine 3 : squelette ; machine 4 : orchestration (le poste de l'interface). Dans **Administration → Architecture des machines** (mode Groupé), renseignez l'adresse IP et le port de chaque machine ; l'état en ligne ou hors ligne et le temps de réponse sont actualisés toutes les 10 secondes. Les modifications s'appliquent au démarrage de la session suivante. En mode Groupé, la calibration est gérée par les machines distantes : l'écran des caméras l'indique.
