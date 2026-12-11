import { useTranslation } from "react-i18next";
import { groupRows, formatValue, rowStatus, type MeasureRow } from "./group.ts";

const STATUS_CLASS = { ok: "text-ok", near: "text-warn", out: "text-bad", unknown: "text-mute" } as const;
const STATUS_MARK = { ok: "✓", near: "!", out: "✕", unknown: "–" } as const; // forme + couleur : lisible sans voir les couleurs

/** Zone 3 : 14 mesures groupées par catégorie, avec brut / corrigé / profil / écart et unités. */
export function MeasuresPanel({ rows }: { rows: MeasureRow[] }) {
  const { t } = useTranslation();
  const groups = groupRows(rows);
  return (
    <table className="w-full border-collapse font-mono text-xs">
      <caption className="sr-only">{t("measures.title")}</caption>
      <thead>
        <tr className="text-mute">
          <th scope="col" className="py-1 text-start">{t("measures.name")}</th>
          <th scope="col" className="text-end">{t("measures.raw")}</th>
          <th scope="col" className="text-end">{t("measures.corrected")}</th>
          <th scope="col" className="text-end">{t("measures.profile")}</th>
          <th scope="col" className="text-end">{t("measures.deviation")}</th>
          <th scope="col" className="ps-2 text-start" />
        </tr>
      </thead>
      {groups.map((g) => (
        <tbody key={g.category}>
          <tr><th colSpan={6} scope="colgroup" className="pt-3 text-start text-accent2">{g.category}</th></tr>
          {g.rows.map((r) => {
            const st = rowStatus(r.deviation);
            return (
              <tr key={r.name} className="border-b border-s2">
                <th scope="row" className="py-0.5 text-start font-normal">{r.name}</th>
                <td className="text-end">{formatValue(r.raw, r.unit)}</td>
                <td className="text-end">{formatValue(r.corrected, r.unit)}</td>
                <td className="text-end text-mute">{r.profile === null ? "–" : formatValue(r.profile, r.unit)}</td>
                <td className={`text-end ${STATUS_CLASS[st]}`}>{r.deviation === null ? "–" : r.deviation.toFixed(2)} {STATUS_MARK[st]}</td>
                <td className="ps-2 text-mute">{r.unit}</td>
              </tr>
            );
          })}
        </tbody>
      ))}
    </table>
  );
}
