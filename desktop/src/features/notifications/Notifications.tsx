import { useTranslation } from "react-i18next";
import { Bell, AlertTriangle, XCircle } from "lucide-react";
import { clearNotices, markNoticesRead, useApp } from "../../lib/store.ts";

const ICON = { info: Bell, warning: AlertTriangle, error: XCircle } as const;
const COLOR = { info: "text-accent2", warning: "text-warn", error: "text-bad" } as const;

/** Journal des alertes de la session (caméras, synchronisation, erreurs). Rien n'est conservé après fermeture. */
export function Notifications() {
  const { t } = useTranslation();
  const list = useApp((s) => s.notices);
  return (
    <section className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-3">
        <h1 className="text-lg font-semibold">{t("nav.notifications")}</h1>
        <button className="rounded-ctl border border-line px-2 py-1 text-sm" onClick={markNoticesRead}>{t("notifications.markRead")}</button>
        <button className="rounded-ctl border border-line px-2 py-1 text-sm" onClick={clearNotices}>{t("notifications.clear")}</button>
      </div>
      {list.length === 0 ? <p className="text-mute">{t("notifications.empty")}</p> : (
        <ul className="divide-y divide-line rounded-panel border border-line">
          {list.map((n) => { const I = ICON[n.level]; return (
            <li key={n.id} className="flex items-start gap-3 px-3 py-2">
              <I size={16} aria-hidden className={COLOR[n.level]} />
              <span className="flex-1"><span className={n.read ? "" : "font-semibold"}>{n.message}</span> <span className="text-xs text-mute">{n.code}</span></span>
              <time className="text-xs text-mute">{n.at}</time>
            </li>); })}
        </ul>
      )}
    </section>
  );
}
