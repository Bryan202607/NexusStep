import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Languages, SlidersHorizontal } from "lucide-react";
import { getRules, setRules } from "../../lib/client.ts";

/** Paramètres : langue de l'interface (locale) et coefficient de tolérance (serveur ; réservé aux rôles autorisés). */
export function Settings() {
  const { t, i18n } = useTranslation();
  const [k, setK] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { getRules().then((r) => setK(r.k)).catch(() => setK(null)); }, []);
  const save = async () => { try { await setRules(k ?? 3); setMsg(t("admin.done")); } catch (e) { setMsg((e as Error).message); } };
  const lang = i18n.language.startsWith("en") ? "en" : "fr";
  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-4 p-5">
      <h1 className="sr-only">{t("nav.settings")}</h1>
      <div className="ns-card p-6">
        <h2 className="mb-4 flex items-center gap-2 font-semibold"><Languages size={18} className="text-accent2" aria-hidden />{t("settings.language")}</h2>
        <div className="flex gap-3" role="group" aria-label={t("settings.language")}>
          {([["fr", "Français"], ["en", "English"]] as const).map(([code, label]) => (
            <button key={code} aria-pressed={lang === code} onClick={() => { void i18n.changeLanguage(code); }}
              className={`flex-1 rounded-2xl border px-4 py-3 font-semibold transition ${lang === code ? "border-accent bg-accent/10 text-accent" : "border-line bg-s2 text-mute hover:text-fg"}`}>{label}</button>
          ))}
        </div>
      </div>
      <div className="ns-card p-6">
        <h2 className="mb-4 flex items-center gap-2 font-semibold"><SlidersHorizontal size={18} className="text-accent" aria-hidden />{t("settings.tolerance")}</h2>
        <div className="flex items-center gap-4">
          <input type="range" aria-label={t("settings.tolerance")} min={1} max={10} step={0.5} className="flex-1 accent-[var(--ns-accent)]" value={k ?? 3} disabled={k === null} onChange={(e) => setK(Number(e.target.value))} />
          <input type="number" aria-label={t("settings.tolerance")} min={1} max={10} step={0.5} className="ns-input !w-24 text-center" value={k ?? ""} onChange={(e) => setK(Number(e.target.value))} />
        </div>
        <p className="mt-3 text-sm text-mute">{t("settings.toleranceHelp")}</p>
        <div className="mt-4 flex items-center gap-3">
          <button className="ns-btn ns-grad" disabled={k === null} onClick={save}>{t("settings.save")}</button>
          {msg && <p role="status" className="text-sm text-accent2">{msg}</p>}
        </div>
      </div>
    </section>
  );
}
