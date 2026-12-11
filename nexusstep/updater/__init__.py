"""Mise à jour imbriquée : arrêt ordonné -> sauvegarde -> migrations -> remplacement -> vérification -> redémarrage,
avec retour arrière complet en cas d'échec. Les étapes dépendant de l'extérieur (arrêt, remplacement, vérification)
sont injectées : l'orchestration est testable sans Tauri."""
from .backup import PRESERVED, create_backup, restore_backup
from .runner import UpdateError, UpdateResult, run_update

__all__ = ["PRESERVED", "create_backup", "restore_backup", "UpdateError", "UpdateResult", "run_update"]
