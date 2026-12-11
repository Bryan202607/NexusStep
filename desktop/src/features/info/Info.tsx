import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getVersion } from "../../lib/client.ts";

/** Pages d'information : Aide, Sécurité et confidentialité, À propos. Les textes juridiques sont des modèles à faire valider. */
export function Info({ kind }: { kind: "security" | "about" }) {
  const { t } = useTranslation();
  const [v, setV] = useState<string | null>(null);
  useEffect(() => { if (kind === "about") getVersion().then((r) => setV(r.app)).catch(() => setV(null)); }, [kind]);
  const items = t(`info.${kind}.items`, { returnObjects: true }) as unknown;
  return (
    <section className="flex max-w-3xl flex-col gap-3 p-4">
      <h1 className="text-lg font-semibold">{t(`nav.${kind}`)}</h1>
      {kind === "about" && <p>NexusStep {v ?? ""}</p>}
      {kind === "security" && <p className="rounded-ctl border border-warn px-3 py-2 text-warn">{t("info.legalNotice")}</p>}
      <ul className="list-disc space-y-2 ps-5">{Array.isArray(items) && items.map((x, i) => <li key={i}>{String(x)}</li>)}</ul>
    </section>
  );
}
