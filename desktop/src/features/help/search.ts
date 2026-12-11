export interface Section { id: string; title: string; body: string }

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Recherche plein texte insensible à la casse et aux accents ; titre pondéré. Tous les mots doivent être présents. */
export function searchGuide(sections: Section[], query: string): Section[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return sections;
  return sections
    .map((s) => { const t = norm(s.title), b = norm(s.body); return { s, score: words.every((w) => t.includes(w) || b.includes(w)) ? words.reduce((n, w) => n + (t.includes(w) ? 3 : 0) + (b.includes(w) ? 1 : 0), 0) : 0 }; })
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).map((x) => x.s);
}
