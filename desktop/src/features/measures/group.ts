export interface MeasureRow {
  name: string; category: string; raw: number; corrected: number; profile: number | null; deviation: number | null;
  unit: "mm" | "steps/s" | "deg";
}
export type RowStatus = "ok" | "near" | "out" | "unknown";

/** Écart normalisé à la tolérance : <= 1 dans la tolérance ; > 0,8 signalé « proche de la limite ». */
export const rowStatus = (dev: number | null): RowStatus =>
  dev === null || !Number.isFinite(dev) ? "unknown" : dev > 1 ? "out" : dev > 0.8 ? "near" : "ok";

export const CATEGORY_ORDER = ["Segments", "Appuis", "Rythme", "Articulations"];

export function groupRows(rows: MeasureRow[]): { category: string; rows: MeasureRow[]; worst: RowStatus }[] {
  const rank: Record<RowStatus, number> = { ok: 0, near: 1, unknown: 1, out: 2 };
  const by = new Map<string, MeasureRow[]>();
  for (const r of rows) by.set(r.category, [...(by.get(r.category) ?? []), r]);
  const cats = [...by.keys()].sort((a, b) => (CATEGORY_ORDER.indexOf(a) + 99) % 99 - (CATEGORY_ORDER.indexOf(b) + 99) % 99);
  return cats.map((category) => {
    const rs = by.get(category)!;
    const worst = rs.map((r) => rowStatus(r.deviation)).reduce((a, b) => (rank[b] > rank[a] ? b : a), "ok" as RowStatus);
    return { category, rows: rs, worst };
  });
}

export const formatValue = (v: number, unit: MeasureRow["unit"]): string => (unit === "steps/s" ? v.toFixed(2) : v.toFixed(1));
