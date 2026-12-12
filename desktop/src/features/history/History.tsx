import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { createColumnHelper, flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type SortingState } from "@tanstack/react-table";
import { Check, X } from "lucide-react";
import { getHistory } from "../../lib/client.ts";
import { Chip } from "../../design/ui.tsx";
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
    col.accessor("result", { header: t("history.result"), cell: (c) => <Chip tone={isGranted(c.row.original) ? "ok" : "bad"}>{isGranted(c.row.original) ? <Check size={12} aria-hidden /> : <X size={12} aria-hidden />}{isGranted(c.row.original) ? t("history.green") : t("history.red")}</Chip> }),
    col.accessor("profile", { header: t("history.profile"), cell: (c) => c.getValue() ?? "—" }),
    col.accessor("nearest", { header: t("history.nearest"), cell: (c) => c.getValue() ?? "—" }),
    col.accessor("rms", { header: t("history.rms"), cell: (c) => (typeof c.getValue() === "number" ? (c.getValue() as number).toFixed(2) : "—") }),
    col.accessor("note", { header: t("history.note"), cell: (c) => c.getValue() ?? "" }),
    col.accessor("actor", { header: t("history.actor") }),
  ], [t]);
  const table = useReactTable({ data, columns, state: { sorting }, onSortingChange: setSorting, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel() });
  return (
    <section className="mx-auto flex h-full max-w-[1400px] flex-col gap-4 p-5">
      <h1 className="sr-only">{t("history.title")}</h1>
      <div className="grid grid-cols-3 gap-4">
        <div className="ns-card p-4"><p className="text-sm text-mute">{t("overview.tile.passes")}</p><p className="text-3xl font-bold tabular-nums">{sum.total}</p></div>
        <div className="ns-card p-4"><p className="text-sm text-ok">{t("history.granted")}</p><p className="text-3xl font-bold tabular-nums">{sum.granted}</p></div>
        <div className="ns-card p-4"><p className="text-sm text-bad">{t("history.denied")}</p><p className="text-3xl font-bold tabular-nums">{sum.denied}</p></div>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <select aria-label={t("history.result")} className="ns-input !w-auto" value={result} onChange={(e) => setResult(e.target.value as ResultFilter)}>
          <option value="all">{t("history.all")}</option><option value="granted">{t("history.granted")}</option><option value="denied">{t("history.denied")}</option>
        </select>
        <input aria-label={t("history.search")} placeholder={t("history.search")} className="ns-input !w-64" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      {error && <p role="alert" className="rounded-xl bg-bad/10 px-4 py-2 text-bad">{error}</p>}
      {!error && data.length === 0 ? <div className="ns-card p-10 text-center text-mute">{t("history.empty")}</div> : (
        <div className="ns-card min-h-0 flex-1 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-s1">
              {table.getHeaderGroups().map((g) => (
                <tr key={g.id}>{g.headers.map((h) => (
                  <th key={h.id} className="cursor-pointer select-none px-4 py-3 text-xs font-semibold uppercase tracking-wide text-mute" onClick={h.column.getToggleSortingHandler()}>{flexRender(h.column.columnDef.header, h.getContext())}</th>
                ))}</tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((r) => (
                <tr key={r.id} className="border-t border-line/70 hover:bg-s2/60">{r.getVisibleCells().map((c) => <td key={c.id} className="px-4 py-2.5">{flexRender(c.column.columnDef.cell, c.getContext())}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
