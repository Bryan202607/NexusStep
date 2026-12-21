/** Banc d'essai de simulation : classement des scénarios et bilan « attendu / obtenu ». Logique pure, sans React. */

export type Expected = "granted" | "refused" | "none";
export interface SimScenario { id: string; expected: Expected }
export interface SimEntry {
  n: number; scenario: string; expected: Expected; outcome: Expected; ok: boolean; state: string | null;
  rms: number | null; nearest: string | null; reason: string | null; noise_px: number; at: string;
}

/** Ordre et regroupement d'affichage. Un identifiant inconnu du client (scénario ajouté côté moteur) tombe dans « other ». */
export const GROUPS: { key: string; ids: string[] }[] = [
  { key: "people", ids: ["alice", "bruno", "stranger"] },
  { key: "gait", ids: ["fast", "slow", "short"] },
  { key: "faults", ids: ["cameras", "calibration", "nobody"] },
];

export function groupScenarios(list: SimScenario[]): { key: string; items: SimScenario[] }[] {
  const byId = new Map(list.map((s) => [s.id, s]));
  const known = new Set<string>();
  const out = GROUPS.map((g) => ({
    key: g.key,
    items: g.ids.flatMap((id) => { const s = byId.get(id); if (!s) return []; known.add(id); return [s]; }),
  })).filter((g) => g.items.length > 0);
  const rest = list.filter((s) => !known.has(s.id));
  return rest.length ? [...out, { key: "other", items: rest }] : out;
}

/** Bilan de l'historique : nombre de passages, conformes à l'attendu, écarts. */
export function tally(history: SimEntry[]): { total: number; ok: number; gaps: number } {
  const ok = history.filter((h) => h.ok).length;
  return { total: history.length, ok, gaps: history.length - ok };
}

/** Plus récent d'abord, borné : l'écran ne montre que les derniers passages. */
export function latest(history: SimEntry[], n = 8): SimEntry[] {
  return history.slice(-n).reverse();
}

/** Vitesses de lecture proposées (multiplicateur de la cadence d'animation). */
export const SPEEDS = [0.5, 1, 2] as const;
export const NOISE_MAX = 12;

/** Une explication courte d'un écart (obtenu ≠ attendu) quand elle est connue : bruit élevé sur une personne enrôlée. */
export function gapHint(e: SimEntry): "noise" | null {
  return !e.ok && e.expected === "granted" && e.noise_px >= 3 ? "noise" : null;
}
