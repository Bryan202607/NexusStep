import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import guide from "./guide.fr.json";
import { searchGuide, type Section } from "./search.ts";
import { Markdown } from "./Markdown.tsx";
import { Assistant } from "./Assistant.tsx";

const SECTIONS = guide as Section[];

/** Aide : guide d'utilisation intégré (recherche plein texte) et assistant de diagnostic. */
export function Help() {
  const { t, i18n } = useTranslation();
  const [tab, setTab] = useState<"guide" | "assistant">("guide");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const found = useMemo(() => searchGuide(SECTIONS, q), [q]);
  const tabBtn = (id: "guide" | "assistant", label: string) => (
    <button role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`rounded-full px-4 py-1.5 font-semibold ${tab === id ? "ns-grad" : "bg-s2 text-mute hover:text-fg"}`}>{label}</button>
  );
  return (
    <section className="mx-auto flex max-w-4xl flex-col gap-4 p-5">
      <h1 className="sr-only">{t("nav.help")}</h1>
      <div role="tablist" className="flex gap-2">{tabBtn("guide", t("help.guide"))}{tabBtn("assistant", t("help.assistant"))}</div>
      {tab === "assistant" ? <Assistant /> : (
        <div className="flex flex-col gap-3">
          {i18n.language !== "fr" && <p className="text-sm text-mute">{t("help.frOnly")}</p>}
          <label className="ns-input flex items-center gap-2"><Search size={16} aria-hidden />
            <input aria-label={t("history.search")} placeholder={t("history.search")} className="flex-1 bg-transparent outline-none" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          {found.length === 0 && <p className="text-mute">{t("help.noResult")}</p>}
          {found.map((s) => {
            const expanded = q.trim() !== "" || open === s.id;
            return (
              <article key={s.id} className="ns-card">
                <h2><button className="w-full px-5 py-3 text-start font-semibold" aria-expanded={expanded} onClick={() => setOpen(open === s.id ? null : s.id)}>{s.title}</button></h2>
                {expanded && <div className="border-t border-line p-5"><Markdown text={s.body} /></div>}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
