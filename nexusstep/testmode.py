"""Mode test / simulation isolée (tous rôles, dont Développeur) : personnes et caméras simulées, base en mémoire.
Aucune clé, aucune donnée de production, aucun passage réel validé.

Banc d'essai interactif : l'utilisateur choisit le scénario du prochain passage (personne enrôlée, inconnu, allure
modifiée, panne de caméra...), règle le bruit des capteurs et la vitesse de lecture ; chaque passage est comparé au
résultat attendu. Une simulation ne remplace jamais la biométrie réelle et n'écrit jamais au journal officiel."""
from __future__ import annotations

import threading
import time
from collections import deque
from dataclasses import dataclass

import numpy as np

from .backends import Detections, LocalSkeleton, NoWalker, SimulatedCapture
from .balance import Balance
from .calibration.geometry import CalibrationError
from .capture import CaptureError
from .orchestrator import Orchestrator
from .pipeline import walk_features
from .signature import Decision, Profile, Rules, enrol
from .simulation import Body, make_rig, simulate_walk

PEOPLE = {"Alice": Body(), "Bruno": Body(thigh=0.48, shank=0.46, hip_half=0.11)}
STRANGER = Body(thigh=0.42, shank=0.47)

GRANTED, REFUSED, NONE = "granted", "refused", "none"  # résultat attendu ou obtenu d'un passage simulé


@dataclass(frozen=True)
class Scenario:
    """Un passage simulé. `expected` : granted (autorisé), refused (tout refus, erreurs comprises), none (personne ne passe)."""
    id: str
    expected: str
    body: Body | None = None
    speed: float | None = None
    cadence_hz: float | None = None
    duration: float | None = None
    fault: str | None = None  # panne injectée à la place d'une marche : "cameras" | "calibration"


SCENARIOS: dict[str, Scenario] = {s.id: s for s in (
    Scenario("alice", GRANTED, PEOPLE["Alice"]),
    Scenario("bruno", GRANTED, PEOPLE["Bruno"]),
    Scenario("stranger", REFUSED, STRANGER),
    Scenario("fast", REFUSED, PEOPLE["Alice"], speed=2.0, cadence_hz=1.4),  # Alice qui court
    Scenario("slow", REFUSED, PEOPLE["Alice"], speed=0.6, cadence_hz=0.55),  # Alice qui traîne
    Scenario("short", REFUSED, PEOPLE["Alice"], duration=0.6),  # passage trop court pour mesurer
    Scenario("cameras", REFUSED, fault="cameras"),
    Scenario("calibration", REFUSED, fault="calibration"),
    Scenario("nobody", NONE),
)}
CYCLE = ("alice", "stranger", "bruno")  # mode automatique : le défilement historique du mode test
MAX_QUEUE, HISTORY = 10, 30
NOISE_RANGE, SPEED_RANGE = (0.0, 12.0), (0.25, 4.0)


class SimControl:
    """État partagé entre l'interface (commandes) et la boucle de simulation : file de passages, réglages, historique."""

    def __init__(self, auto: bool = True, noise_px: float = 1.0, speed: float = 1.0) -> None:
        self._lock = threading.Lock()
        self._queue: deque[str] = deque()
        self._history: deque[dict] = deque(maxlen=HISTORY)
        self._cycle_i = self._count = 0
        self.current: Scenario | None = None
        self.auto, self.noise_px, self.speed = auto, noise_px, speed

    # ---- commandes (thread de l'interface) ----
    def push(self, scenario_id: str) -> int:
        if scenario_id not in SCENARIOS:
            raise ValueError(f"Scénario inconnu : {scenario_id}")
        with self._lock:
            if len(self._queue) >= MAX_QUEUE:
                raise ValueError("Trop de passages en attente : patientez un instant.")
            self._queue.append(scenario_id)
            return len(self._queue)

    def configure(self, auto: bool | None = None, noise_px: float | None = None, speed: float | None = None) -> None:
        if noise_px is not None and not NOISE_RANGE[0] <= noise_px <= NOISE_RANGE[1]:
            raise ValueError(f"Bruit hors limites ({NOISE_RANGE[0]} à {NOISE_RANGE[1]} px).")
        if speed is not None and not SPEED_RANGE[0] <= speed <= SPEED_RANGE[1]:
            raise ValueError(f"Vitesse hors limites ({SPEED_RANGE[0]} à {SPEED_RANGE[1]}).")
        with self._lock:
            if auto is not None:
                self.auto = auto
            if noise_px is not None:
                self.noise_px = float(noise_px)
            if speed is not None:
                self.speed = float(speed)

    # ---- boucle de simulation ----
    def pending(self) -> bool:
        with self._lock:
            return bool(self._queue) or self.auto

    def wait_for_work(self, halt: threading.Event, step: float = 0.25) -> bool:
        """Bloque jusqu'à ce qu'un passage soit demandé (ou que le mode automatique soit actif). False si arrêt demandé."""
        while not self.pending():
            if halt.wait(step):
                return False
        return not halt.is_set()

    def next(self) -> Scenario | None:
        with self._lock:
            if self._queue:
                sid = self._queue.popleft()
            elif self.auto:
                sid = CYCLE[self._cycle_i % len(CYCLE)]
                self._cycle_i += 1
            else:
                return None
            self.current = SCENARIOS[sid]
            return self.current

    def finish(self, green: bool | None, state: str | None = None, rms: float | None = None,
               nearest: str | None = None, reason: str | None = None) -> None:
        """Clôt le passage en cours (green None : aucun résultat, personne n'est passé) et l'ajoute à l'historique."""
        with self._lock:
            sc, self.current = self.current, None
            if sc is None:
                return
            outcome = NONE if green is None else (GRANTED if green else REFUSED)
            self._count += 1
            self._history.append({
                "n": self._count, "scenario": sc.id, "expected": sc.expected, "outcome": outcome, "ok": outcome == sc.expected,
                "state": state, "rms": None if rms is None or not np.isfinite(rms) else round(float(rms), 3),
                "nearest": nearest, "reason": reason, "noise_px": self.noise_px, "at": time.strftime("%H:%M:%S")})

    def snapshot(self) -> dict:
        with self._lock:
            return {"auto": self.auto, "noise_px": self.noise_px, "speed": self.speed, "queued": len(self._queue),
                    "busy": self.current is not None, "history": list(self._history),
                    "scenarios": [{"id": s.id, "expected": s.expected} for s in SCENARIOS.values()]}


class SandboxStore:
    """Profils simulés calculés au premier usage ; les passages sont notés en mémoire, jamais en base."""

    def __init__(self, rig, rng: np.random.Generator) -> None:
        self.rig, self.rng, self.log, self._profiles = rig, rng, [], None

    def load_profiles(self) -> list[Profile]:
        if self._profiles is None:
            walks = lambda body: [walk_features(self.rig, simulate_walk(self.rig, body, self.rng)[1], 24).raw for _ in range(4)]
            self._profiles = [enrol(name, walks(body)) for name, body in PEOPLE.items()]
        return self._profiles

    def get_balance(self) -> Balance | None:
        return None

    def get_rules(self) -> Rules:
        return Rules()

    def log_passage(self, decision: Decision, note: str = "") -> None:
        self.log.append(f"{'VERT' if decision.green else 'ROUGE'} {decision.user_id or decision.nearest or '-'} {note}".strip())

    def start_session(self) -> None:
        pass

    def stop_session(self) -> None:
        pass


class ScenarioCapture(SimulatedCapture):
    """Fait passer le scénario demandé via `control` (par défaut : Alice, un inconnu, puis Bruno, en boucle)."""

    def __init__(self, rig, rng: np.random.Generator, control: SimControl | None = None) -> None:
        super().__init__(rig, STRANGER, rng)
        self.control = control or SimControl(auto=True)

    def detect_walk(self) -> tuple[Detections, float]:
        sc = self.control.next()
        if sc is None or sc.expected == NONE:
            raise NoWalker("Aucune personne détectée (simulé).")
        if sc.fault == "cameras":
            raise CaptureError("cam2 : flux perdu (panne simulée).")
        if sc.fault == "calibration":
            raise CalibrationError("cam1: image 640x480 différente de la calibration 1280x720 (panne simulée).")
        self.body, self.noise_px = sc.body, self.control.noise_px
        self.duration = sc.duration or 2.4
        return self._walk(sc.speed, sc.cadence_hz)


def build_test_orchestrator(seed: int | None = None, control: SimControl | None = None) -> Orchestrator:
    rig, rng = make_rig(), np.random.default_rng(seed)
    return Orchestrator(SandboxStore(rig, rng), ScenarioCapture(rig, rng, control), LocalSkeleton(rig))
