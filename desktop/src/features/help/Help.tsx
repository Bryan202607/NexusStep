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
    <button role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`rounded-ctl px-3 py-1.5 ${tab === id ? "bg-s2 text-accent" : "hover:bg-s2"}`}>{label}</button>
  );
  return (
    <section className="flex flex-col gap-4 p-4">
      <h1 className="text-lg font-semibold">{t("nav.help")}</h1>
      <div role="tablist" className="flex gap-2">{tabBtn("guide", t("help.guide"))}{tabBtn("assistant", t("help.assistant"))}</div>
      {tab === "assistant" ? <Assistant /> : (
        <div className="flex max-w-3xl flex-col gap-3">
          {i18n.language !== "fr" && <p className="text-sm text-mute">{t("help.frOnly")}</p>}
          <label className="flex items-center gap-2 rounded-ctl border border-line bg-s1 px-2 py-1"><Search size={16} aria-hidden />
            <input aria-label={t("history.search")} placeholder={t("history.search")} className="flex-1 bg-transparent outline-none" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          {found.length === 0 && <p className="text-mute">{t("help.noResult")}</p>}
          {found.map((s) => {
            const expanded = q.trim() !== "" || open === s.id;
            return (
              <article key={s.id} className="rounded-panel border border-line">
                <h2><button className="w-full px-3 py-2 text-start font-semibold" aria-expanded={expanded} onClick={() => setOpen(open === s.id ? null : s.id)}>{s.title}</button></h2>
                {expanded && <div className="border-t border-line p-3"><Markdown text={s.body} /></div>}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
