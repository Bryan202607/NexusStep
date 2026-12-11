"""Enrôlement en 8 étapes : consentement -> identité -> prérequis -> consignes -> 3 marches -> vérification et enregistrement.
Machine à états : une action n'est acceptée qu'à son étape. Rien n'est écrit dans la base avant l'étape 8, et seulement
si le consentement a été tracé. Les marches restent en mémoire et ne sont jamais conservées après l'enregistrement."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

from ..backends import NoWalker
from ..gait import FEATURES, KIND
from ..signature import FLOOR, Rules, enrol, tolerance

STEPS = ("consent", "identity", "prerequisites", "instructions", "walk1", "walk2", "walk3", "review")
MIN_WALKS, MAX_WALKS = 3, 10
NOTICE_VERSION = "2026-12-v1"  # version de l'avis de consentement affiché ; à changer à chaque modification du texte
UNIT = {"length": "mm", "rate": "steps/s", "angle": "deg"}


class EnrolError(RuntimeError):
    """Action refusée à cette étape ou donnée invalide (409 / 400 côté REST)."""


def _scale(name: str, v: float) -> float:
    return v * 1000.0 if KIND[name] == "length" else v


@dataclass
class EnrolSession:
    orch: object  # Orchestrator : measure_walk() -> (points, mesures brutes)
    admin: object  # LocalAdmin / RemoteAdmin : record_consent, list_profiles, enrol_profile
    simulated: bool
    balance: object | None = None
    index: int = 0
    user_id: str | None = None
    walks: list[dict[str, float]] = field(default_factory=list)
    notice: str = NOTICE_VERSION
    saved: bool = False

    @property
    def step(self) -> str:
        return STEPS[self.index]

    def state(self) -> dict:
        return {"step": self.step, "index": self.index, "steps": list(STEPS), "user_id": self.user_id, "walks": len(self.walks),
                "min_walks": MIN_WALKS, "max_walks": MAX_WALKS, "simulated": self.simulated, "saved": self.saved,
                "notice_version": self.notice}

    def _expect(self, *steps: str) -> None:
        if self.step not in steps:
            raise EnrolError(f"Action impossible à l'étape « {self.step} ».")

    # ---- étapes ----
    def consent(self, accepted: bool, user_id: str, notice_version: str) -> dict:
        """Étape 1 : le consentement est recueilli POUR une personne identifiée et tracé avant toute mesure."""
        self._expect("consent")
        if not accepted:
            raise EnrolError("Sans consentement explicite, l'enrôlement ne peut pas continuer.")
        if notice_version != self.notice:
            raise EnrolError("L'avis de consentement affiché n'est pas la version en vigueur.")
        uid = self._check_id(user_id)
        if not self.simulated:
            self.admin.record_consent(uid, notice_version)
        self.user_id, self.index = uid, 1
        return self.state()

    def identity(self, user_id: str) -> dict:
        self._expect("identity")
        uid = self._check_id(user_id)
        if uid != self.user_id:
            raise EnrolError("L'identifiant doit être celui pour lequel le consentement a été recueilli.")
        self.index = 2
        return self.state()

    def _check_id(self, user_id: str) -> str:
        uid = (user_id or "").strip()
        if not uid or len(uid) > 64 or any(ord(c) < 32 for c in uid):
            raise EnrolError("Identifiant invalide (1 à 64 caractères, sans caractère de contrôle).")
        if not self.simulated and uid in dict(self.admin.list_profiles()):
            raise EnrolError("Un profil existe déjà sous cet identifiant : le supprimer d'abord.")
        return uid

    def prerequisites(self, calibrated: bool, has_balance: bool) -> dict:
        """Étape 3 : en session officielle, caméras calibrées et balance validée sont exigées."""
        self._expect("prerequisites")
        if not self.simulated and not (calibrated and has_balance):
            raise EnrolError("Calibration des caméras et balance requises avant d'enrôler une personne.")
        self.index = 3
        return self.state()

    def instructions(self) -> dict:
        self._expect("instructions")
        self.index = 4
        return self.state()

    def walk(self) -> dict:
        """Étapes 5 à 7 (et marches supplémentaires à l'étape 8) : mesure une marche, corrigée par la balance."""
        self._expect("walk1", "walk2", "walk3", "review")
        if len(self.walks) >= MAX_WALKS:
            raise EnrolError(f"{MAX_WALKS} marches au maximum.")
        try:
            _, raw = self.orch.measure_walk()
        except NoWalker as exc:
            raise EnrolError("Aucune marche détectée : recommencer.") from exc
        measured = self.balance.apply(raw) if self.balance else raw
        self.walks.append(measured)
        if self.step != "review":
            self.index += 1
        return {**self.state(), "last_walk": {n: _scale(n, measured[n]) for n in FEATURES}}

    def review(self, rules: Rules = Rules()) -> dict:
        """Moyenne, écart-type et fenêtre de tolérance par mesure ; signale les mesures instables."""
        self._expect("review")
        if len(self.walks) < MIN_WALKS:
            raise EnrolError(f"Au moins {MIN_WALKS} marches sont nécessaires.")
        prof = enrol(self.user_id, self.walks)
        rows, unstable = [], []
        for n in FEATURES:
            tol = tolerance(prof, n, rules)
            if prof.std[n] > 2 * FLOOR[KIND[n]]:  # dispersion bien supérieure au plancher : marche irrégulière
                unstable.append(n)
            rows.append({"name": n, "unit": UNIT[KIND[n]], "mean": _scale(n, prof.mean[n]), "std": _scale(n, prof.std[n]),
                         "tolerance": _scale(n, tol)})
        return {**self.state(), "rows": rows, "unstable": unstable}

    def commit(self, rules: Rules = Rules()) -> dict:
        """Étape 8 : enregistre le profil (jamais en simulation) ; les marches sont effacées de la mémoire."""
        self._expect("review")
        if self.saved:
            raise EnrolError("Profil déjà enregistré.")
        if len(self.walks) < MIN_WALKS:
            raise EnrolError(f"Au moins {MIN_WALKS} marches sont nécessaires.")
        profile = enrol(self.user_id, self.walks)
        if not self.simulated:
            self.admin.enrol_profile(profile)
        self.walks.clear()
        self.saved = True
        return self.state()
