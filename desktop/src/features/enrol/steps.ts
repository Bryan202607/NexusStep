/** Logique pure de l'assistant d'enrôlement (miroir de nexusstep/api/enrol.py ; l'ordre réel est imposé par le serveur). */
export const STEPS = ["consent", "identity", "prerequisites", "instructions", "walk1", "walk2", "walk3", "review"] as const;
export type StepId = (typeof STEPS)[number];
export const MIN_WALKS = 3;

export interface EnrolState {
  step: StepId; index: number; steps: string[]; user_id: string | null; walks: number; min_walks: number; max_walks: number;
  simulated: boolean; saved: boolean; notice_version: string;
}
export interface ReviewRow { name: string; unit: string; mean: number; std: number; tolerance: number }

export type IdIssue = "empty" | "tooLong" | "control";
/** Identifiant de profil : 1 à 64 caractères, sans caractère de contrôle (même règle que le serveur). */
export function idIssue(raw: string): IdIssue | null {
  const v = raw.trim();
  if (!v) return "empty";
  if (v.length > 64) return "tooLong";
  for (const ch of v) if (ch.charCodeAt(0) < 32) return "control";
  return null;
}

/** Marches à faire pour atteindre le minimum. */
export const walksLeft = (walks: number, min = MIN_WALKS) => Math.max(0, min - walks);

/** Une étape est « faite » si l'index courant est au-delà ; l'étape courante est active ; les autres sont à venir. */
export function stepStatus(i: number, current: number): "done" | "current" | "todo" {
  return i < current ? "done" : i === current ? "current" : "todo";
}

/** Mesures dont l'écart-type dépasse deux fois le plancher du serveur : à signaler comme marche irrégulière. */
export const isUnstable = (name: string, unstable: string[]) => unstable.includes(name);

export const formatValue = (v: number, unit: string) => `${unit === "mm" ? v.toFixed(0) : v.toFixed(unit === "deg" ? 1 : 2)} ${unit}`;
