import type { ReactNode } from "react";
import { parse, type Inline } from "./markdown.ts";

const inl = (xs: Inline[]): ReactNode[] => xs.map((x, i) => x.t === "bold" ? <strong key={i}>{x.v}</strong> : x.t === "code" ? <code key={i} className="rounded bg-s2 px-1">{x.v}</code> : <span key={i}>{x.v}</span>);

/** Rend le guide (Markdown restreint) sans jamais injecter de HTML. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-3 leading-relaxed">
      {parse(text).map((b, i) => {
        switch (b.k) {
          case "p": return <p key={i}>{inl(b.inl)}</p>;
          case "ul": return <ul key={i} className="list-disc space-y-1 ps-5">{b.items.map((it, j) => <li key={j}>{inl(it)}</li>)}</ul>;
          case "ol": return <ol key={i} className="list-decimal space-y-1 ps-5">{b.items.map((it, j) => <li key={j}>{inl(it)}</li>)}</ol>;
          case "code": return <pre key={i} className="overflow-x-auto rounded-ctl bg-s2 p-3 text-sm">{b.text}</pre>;
          case "table": return (
            <div key={i} className="overflow-x-auto rounded-panel border border-line">
              <table className="w-full text-left text-sm">
                <thead className="bg-s2"><tr>{b.head.map((h, j) => <th key={j} className="px-3 py-2">{inl(h)}</th>)}</tr></thead>
                <tbody>{b.rows.map((r, j) => <tr key={j} className="border-t border-line">{r.map((c, k) => <td key={k} className="px-3 py-2 align-top">{inl(c)}</td>)}</tr>)}</tbody>
              </table>
            </div>);
        }
      })}
    </div>
  );
}
