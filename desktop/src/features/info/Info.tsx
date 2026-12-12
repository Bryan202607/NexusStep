import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ShieldCheck, Sparkles, AlertTriangle } from "lucide-react";
import { getVersion } from "../../lib/client.ts";
import { Logo } from "../../design/ui.tsx";

/** Pages d'information : Sécurité et confidentialité, À propos. Les textes juridiques sont des modèles à faire valider. */
export function Info({ kind }: { kind: "security" | "about" }) {
  const { t } = useTranslation();
  const [v, setV] = useState<string | null>(null);
  useEffect(() => { if (kind === "about") getVersion().then((r) => setV(r.app)).catch(() => setV(null)); }, [kind]);
  const items = t(`info.${kind}.items`, { returnObjects: true }) as unknown;
  const list = Array.isArray(items) ? items.map(String) : [];
  const Icon = kind === "security" ? ShieldCheck : Sparkles;
  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-4 p-5">
      <h1 className="sr-only">{t(`nav.${kind}`)}</h1>
      {kind === "about" && (
        <div className="ns-card flex items-center gap-5 p-6"><Logo size={64} /><div><p className="text-2xl font-extrabold">NexusStep</p><p className="text-mute">{v ? `v${v}` : ""}</p></div></div>
      )}
      {kind === "security" && (
        <p className="flex items-start gap-3 rounded-2xl border border-warn/40 bg-warn/10 px-4 py-3 text-warn"><AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />{t("info.legalNotice")}</p>
      )}
      <ul className="flex flex-col gap-3">
        {list.map((x, i) => (
          <li key={i} className="ns-card flex items-start gap-4 p-5">
            <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white" style={{ backgroundImage: "var(--ns-grad-violet)" }}><Icon size={18} /></span>
            <span className="pt-1">{x}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
