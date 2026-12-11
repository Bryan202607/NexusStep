import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Activity, Users, UserPlus, History as HistoryIcon, Camera, ShieldCheck, Settings as SettingsIcon, Lock, HelpCircle, Info as InfoIcon, Bell } from "lucide-react";
import { Profiles } from "../features/profiles/Profiles.tsx";
import { EnrolWizard } from "../features/enrol/EnrolWizard.tsx";
import { History } from "../features/history/History.tsx";
import { Admin } from "../features/admin/Admin.tsx";
import { Settings } from "../features/settings/Settings.tsx";
import { Cameras } from "../features/cameras/Cameras.tsx";
import { Notifications } from "../features/notifications/Notifications.tsx";
import { unreadCount } from "../features/notifications/log.ts";
import { useApp } from "../lib/store.ts";
import { Help } from "../features/help/Help.tsx";
import { Info } from "../features/info/Info.tsx";
import type { Session } from "../features/auth/Login.tsx";

export type PageId = "live" | "profiles" | "enrol" | "history" | "cameras" | "settings" | "notifications" | "admin" | "security" | "help" | "about";
const NAV: { id: PageId; icon: ReactNode; admin: boolean }[] = [
  { id: "live", icon: <Activity size={18} aria-hidden />, admin: false },
  { id: "profiles", icon: <Users size={18} aria-hidden />, admin: true },
  { id: "enrol", icon: <UserPlus size={18} aria-hidden />, admin: true },
  { id: "history", icon: <HistoryIcon size={18} aria-hidden />, admin: true },
  { id: "cameras", icon: <Camera size={18} aria-hidden />, admin: false },
  { id: "notifications", icon: <Bell size={18} aria-hidden />, admin: false },
  { id: "settings", icon: <SettingsIcon size={18} aria-hidden />, admin: true },
  { id: "admin", icon: <ShieldCheck size={18} aria-hidden />, admin: true },
  { id: "security", icon: <Lock size={18} aria-hidden />, admin: false },
  { id: "help", icon: <HelpCircle size={18} aria-hidden />, admin: false },
  { id: "about", icon: <InfoIcon size={18} aria-hidden />, admin: false },
];

/** Navigation latérale. Masquer une page selon le rôle n'est qu'un confort : le serveur refuse de toute façon (403). */
export function Shell({ session, live }: { session: Session; live: ReactNode }) {
  const { t } = useTranslation();
  const [page, setPage] = useState<PageId>("live");
  const unread = unreadCount(useApp((s) => s.notices));
  // La vue 3D reste montée (masquée) pour ne pas perdre le flux ni la caméra en changeant de page.
  return (
    <div className="grid h-full grid-cols-[210px_minmax(0,1fr)] bg-bg text-fg">
      <nav aria-label="Navigation" className="flex flex-col gap-1 border-e border-line bg-s1 p-2">
        {NAV.filter((n) => !n.admin || session.admin).map((n) => (
          <button key={n.id} aria-current={page === n.id ? "page" : undefined} onClick={() => setPage(n.id)}
            className={`flex items-center gap-2 rounded-ctl px-3 py-2 text-start ${page === n.id ? "bg-s2 text-accent" : "hover:bg-s2"}`}>
            {n.icon}{t(`nav.${n.id}`)}{n.id === "notifications" && unread > 0 && <span className="ms-auto rounded-full bg-bad px-2 text-xs text-bg">{unread}</span>}
          </button>
        ))}
      </nav>
      <div className="min-h-0 min-w-0 overflow-auto">
        <div className={page === "live" ? "h-full" : "hidden"}>{live}</div>
        {page === "profiles" && <Profiles />}
        {page === "enrol" && <EnrolWizard />}
        {page === "history" && <History />}
        {page === "cameras" && <Cameras />}
        {page === "notifications" && <Notifications />}
        {page === "settings" && <Settings />}
        {page === "admin" && <Admin />}
        {page === "help" && <Help />}
        {(page === "security" || page === "about") && <Info kind={page} />}
      </div>
    </div>
  );
}
