import { useTranslation } from "react-i18next";
import { groupRows, formatValue, rowStatus, type MeasureRow } from "./group.ts";

const STATUS_CLASS = { ok: "text-ok", near: "text-warn", out: "text-bad", unknown: "text-mute" } as const;
const BAR_CLASS = { ok: "bg-ok", near: "bg-warn", out: "bg-bad", unknown: "bg-mute" } as const;
const STATUS_MARK = { ok: "✓", near: "!", out: "✕", unknown: "–" } as const; // forme + couleur : lisible sans voir les couleurs

/** Zone 3 : 14 mesures groupées par catégorie, avec brut / corrigé / profil / écart (barre + valeur) et unités. */
export function MeasuresPanel({ rows }: { rows: MeasureRow[] }) {
  const { t } = useTranslation();
  const groups = groupRows(rows);
  return (
    <table className="w-full border-collapse text-xs tabular-nums">
      <caption className="sr-only">{t("measures.title")}</caption>
      <thead>
        <tr className="text-[11px] uppercase tracking-wide text-mute">
          <th scope="col" className="py-1 text-start font-semibold">{t("measures.name")}</th>
          <th scope="col" className="text-end font-semibold">{t("measures.raw")}</th>
          <th scope="col" className="text-end font-semibold">{t("measures.corrected")}</th>
          <th scope="col" className="text-end font-semibold">{t("measures.profile")}</th>
          <th scope="col" className="ps-3 text-start font-semibold">{t("measures.deviation")}</th>
          <th scope="col" className="ps-2 text-start" />
        </tr>
      </thead>
      {groups.map((g) => (
        <tbody key={g.category}>
          <tr><th colSpan={6} scope="colgroup" className="pb-1 pt-4 text-start"><span className="rounded-full bg-accent2/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-accent2">{g.category}</span></th></tr>
          {g.rows.map((r) => {
            const st = rowStatus(r.deviation);
            const width = r.deviation === null ? 0 : Math.min(r.deviation / 1.4, 1) * 100;
            return (
              <tr key={r.name} className="border-b border-line/60">
                <th scope="row" className="py-1.5 text-start font-medium">{r.name}</th>
                <td className="text-end">{formatValue(r.raw, r.unit)}</td>
                <td className="text-end">{formatValue(r.corrected, r.unit)}</td>
                <td className="text-end text-mute">{r.profile === null ? "–" : formatValue(r.profile, r.unit)}</td>
                <td className={`ps-3 ${STATUS_CLASS[st]}`}>
                  <span className="flex items-center gap-2">
                    <span aria-hidden className="h-1.5 w-12 overflow-hidden rounded-full bg-s2"><span className={`block h-full rounded-full ${BAR_CLASS[st]}`} style={{ width: `${width}%` }} /></span>
                    <span className="w-9 text-end">{r.deviation === null ? "–" : r.deviation.toFixed(2)}</span><span>{STATUS_MARK[st]}</span>
                  </span>
                </td>
                <td className="ps-2 text-mute">{r.unit}</td>
              </tr>
            );
          })}
        </tbody>
      ))}
    </table>
  );
}
