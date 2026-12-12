import { useTranslation } from "react-i18next";
import { Bell, AlertTriangle, XCircle, BellOff } from "lucide-react";
import { clearNotices, markNoticesRead, useApp } from "../../lib/store.ts";

const ICON = { info: Bell, warning: AlertTriangle, error: XCircle } as const;
const COLOR = { info: "bg-accent2/15 text-accent2", warning: "bg-warn/15 text-warn", error: "bg-bad/15 text-bad" } as const;

/** Journal des alertes de la session (caméras, synchronisation, erreurs). Rien n'est conservé après fermeture. */
export function Notifications() {
  const { t } = useTranslation();
  const list = useApp((s) => s.notices);
  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-4 p-5">
      <h1 className="sr-only">{t("nav.notifications")}</h1>
      <div className="flex gap-2">
        <button className="ns-btn ns-btn-ghost py-2 text-sm" onClick={markNoticesRead}>{t("notifications.markRead")}</button>
        <button className="ns-btn ns-btn-ghost py-2 text-sm" onClick={clearNotices}>{t("notifications.clear")}</button>
      </div>
      {list.length === 0 ? <div className="ns-card grid place-items-center gap-3 p-12 text-center text-mute"><BellOff size={36} aria-hidden /><p>{t("notifications.empty")}</p></div> : (
        <ul className="flex flex-col gap-3">
          {list.map((n) => { const I = ICON[n.level]; return (
            <li key={n.id} className="ns-card flex items-start gap-4 p-4">
              <span aria-hidden className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${COLOR[n.level]}`}><I size={18} /></span>
              <span className="min-w-0 flex-1"><span className={n.read ? "" : "font-semibold"}>{n.message}</span> <span className="text-xs text-mute">{n.code}</span></span>
              <time className="text-xs text-mute">{n.at}</time>
            </li>); })}
        </ul>
      )}
    </section>
  );
}
