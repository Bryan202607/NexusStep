/** Calculs de la page d'accueil (purs, testés) : bilan du jour, courbe horaire, comparaison à la veille, avatars, salutation. */
import { isGranted, type HistoryRow } from "../history/filter.ts";

export interface DayStats { total: number; granted: number; denied: number; ratio: number; hourly: number[]; hourlyGranted: number[] }

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Le journal est en UTC (ISO) : on compare dans le fuseau de l'utilisateur. Une date illisible est ignorée, jamais comptée. */
export function dayStats(rows: HistoryRow[], day: Date): DayStats {
  const hourly = new Array<number>(24).fill(0);
  const hourlyGranted = new Array<number>(24).fill(0);
  let granted = 0, total = 0;
  for (const r of rows) {
    const d = new Date(r.ts);
    if (Number.isNaN(d.getTime()) || !sameDay(d, day)) continue;
    total += 1; hourly[d.getHours()] += 1;
    if (isGranted(r)) { granted += 1; hourlyGranted[d.getHours()] += 1; }
  }
  return { total, granted, denied: total - granted, ratio: total === 0 ? 0 : granted / total, hourly, hourlyGranted };
}

export function compareDays(rows: HistoryRow[], now: Date): { today: DayStats; yesterday: DayStats; delta: number } {
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
  const today = dayStats(rows, now), yesterday = dayStats(rows, y);
  return { today, yesterday, delta: today.total - yesterday.total };
}

export type Greeting = "morning" | "afternoon" | "evening" | "night";
export const greetingKey = (hour: number): Greeting => (hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 18 ? "afternoon" : hour >= 18 && hour < 22 ? "evening" : "night");

/** Initiales d'un nom (2 lettres au plus) pour les avatars. */
export function initials(name: string): string {
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const letters = parts.length === 1 ? [...parts[0]].slice(0, 2) : [[...parts[0]][0], [...parts[1]][0]];
  return letters.join("").toUpperCase();
}

/** Indice stable de couleur d'avatar : la même personne garde toujours la même couleur. */
export function avatarIndex(name: string, n: number): number {
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return n <= 0 ? 0 : h % n;
}

/** Les n passages les plus récents, du plus récent au plus ancien. */
export function recent(rows: HistoryRow[], n: number): HistoryRow[] {
  return [...rows].sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : b.seq - a.seq)).slice(0, n);
}

/** Heure locale hh:mm d'un horodatage ISO ; "–" si illisible. */
export function clock(ts: string): string {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? "–" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Longueur du trait d'un anneau de progression (circonférence * ratio borné à [0, 1]). */
export function ringArc(ratio: number, radius: number): { dash: number; gap: number } {
  const c = 2 * Math.PI * radius;
  const r = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  return { dash: c * r, gap: c };
}

/** Hauteurs relatives (0..1) des barres d'un histogramme ; max nul -> tout à 0. */
export function barHeights(values: number[]): number[] {
  const m = Math.max(0, ...values);
  return values.map((v) => (m === 0 ? 0 : v / m));
}
