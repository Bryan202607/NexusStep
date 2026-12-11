import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getRules, setRules } from "../../lib/client.ts";

/** Paramètres : langue de l'interface (locale) et coefficient de tolérance (serveur ; réservé aux rôles autorisés). */
export function Settings() {
  const { t, i18n } = useTranslation();
  const [k, setK] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { getRules().then((r) => setK(r.k)).catch(() => setK(null)); }, []);
  const save = async () => { try { await setRules(k ?? 3); setMsg(t("admin.done")); } catch (e) { setMsg((e as Error).message); } };
  return (
    <section className="flex max-w-xl flex-col gap-4 p-4">
      <h1 className="text-lg font-semibold">{t("nav.settings")}</h1>
      <label className="flex flex-col gap-1">{t("settings.language")}
        <select className="rounded-ctl border border-line bg-s1 px-2 py-1" value={i18n.language} onChange={(e) => { void i18n.changeLanguage(e.target.value); }}>
          <option value="fr">Français</option><option value="en">English</option></select></label>
      <label className="flex flex-col gap-1">{t("settings.tolerance")}
        <input type="number" min={1} max={10} step={0.5} className="rounded-ctl border border-line bg-s1 px-2 py-1" value={k ?? ""} onChange={(e) => setK(Number(e.target.value))} /></label>
      <p className="text-sm text-mute">{t("settings.toleranceHelp")}</p>
      <div><button className="rounded-ctl bg-accent px-3 py-1.5 font-semibold text-bg" disabled={k === null} onClick={save}>{t("settings.save")}</button></div>
      {msg && <p role="status" className="text-accent2">{msg}</p>}
    </section>
  );
}
