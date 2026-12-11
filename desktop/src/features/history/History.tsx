import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { createColumnHelper, flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type SortingState } from "@tanstack/react-table";
import { getHistory } from "../../lib/client.ts";
import { filterHistory, isGranted, summary, type HistoryRow, type ResultFilter } from "./filter.ts";

const col = createColumnHelper<HistoryRow>();

/** Historique des passages issu du journal signé du coffre (lecture seule). */
export function History() {
  const { t } = useTranslation();
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [result, setResult] = useState<ResultFilter>("all");
  const [text, setText] = useState("");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { getHistory().then(setRows).catch((e: Error) => setError(e.message)); }, []);
  const data = useMemo(() => filterHistory(rows, result, text), [rows, result, text]);
  const sum = summary(rows);
  const columns = useMemo(() => [
    col.accessor("ts", { header: t("history.time") }),
    col.accessor("result", { header: t("history.result"), cell: (c) => <span className={isGranted(c.row.original) ? "text-ok" : "text-bad"}>{isGranted(c.row.original) ? t("history.green") : t("history.red")}</span> }),
    col.accessor("profile", { header: t("history.profile"), cell: (c) => c.getValue() ?? "—" }),
    col.accessor("nearest", { header: t("history.nearest"), cell: (c) => c.getValue() ?? "—" }),
    col.accessor("rms", { header: t("history.rms"), cell: (c) => (typeof c.getValue() === "number" ? (c.getValue() as number).toFixed(2) : "—") }),
    col.accessor("note", { header: t("history.note"), cell: (c) => c.getValue() ?? "" }),
    col.accessor("actor", { header: t("history.actor") }),
  ], [t]);
  const table = useReactTable({ data, columns, state: { sorting }, onSortingChange: setSorting, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel() });
  return (
    <section className="flex h-full flex-col gap-3 p-4">
      <h1 className="text-lg font-semibold">{t("history.title")}</h1>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <select aria-label={t("history.result")} className="rounded-ctl border border-line bg-s1 px-2 py-1" value={result} onChange={(e) => setResult(e.target.value as ResultFilter)}>
          <option value="all">{t("history.all")}</option><option value="granted">{t("history.granted")}</option><option value="denied">{t("history.denied")}</option>
        </select>
        <input aria-label={t("history.search")} placeholder={t("history.search")} className="rounded-ctl border border-line bg-s1 px-2 py-1" value={text} onChange={(e) => setText(e.target.value)} />
        <span className="text-mute">{t("history.total_n", { n: sum.total })} · {t("history.granted_n", { n: sum.granted })} · {t("history.denied_n", { n: sum.denied })}</span>
      </div>
      {error && <p role="alert" className="text-bad">{error}</p>}
      {!error && data.length === 0 ? <p className="text-mute">{t("history.empty")}</p> : (
        <div className="min-h-0 flex-1 overflow-auto rounded-panel border border-line">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-s1">
              {table.getHeaderGroups().map((g) => (
                <tr key={g.id}>{g.headers.map((h) => (
                  <th key={h.id} className="cursor-pointer select-none px-3 py-2" onClick={h.column.getToggleSortingHandler()}>{flexRender(h.column.columnDef.header, h.getContext())}</th>
                ))}</tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((r) => (
                <tr key={r.id} className="border-t border-line">{r.getVisibleCells().map((c) => <td key={c.id} className="px-3 py-1.5">{flexRender(c.column.columnDef.cell, c.getContext())}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
