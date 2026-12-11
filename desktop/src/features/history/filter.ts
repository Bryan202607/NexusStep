export interface HistoryRow { seq: number; ts: string; actor: string; result: string | null; profile: string | null; nearest: string | null; rms: number | null; note: string | null }
/** Le journal enregistre « vert » (accès autorisé) ou « rouge » (refusé). */
export const isGranted = (r: HistoryRow) => r.result === "vert";
export type ResultFilter = "all" | "granted" | "denied";

/** Filtre le tableau d'historique par résultat et texte libre (profil, plus proche, acteur, note). */
export function filterHistory(rows: HistoryRow[], result: ResultFilter, text: string): HistoryRow[] {
  const q = text.trim().toLowerCase();
  return rows.filter((r) => {
    const granted = isGranted(r);
    if (result === "granted" && !granted) return false;
    if (result === "denied" && granted) return false;
    if (!q) return true;
    return [r.profile, r.nearest, r.actor, r.note].some((v) => (v ?? "").toLowerCase().includes(q));
  });
}

export function summary(rows: HistoryRow[]) {
  const granted = rows.filter((r) => isGranted(r)).length;
  return { total: rows.length, granted, denied: rows.length - granted };
}
