import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Activity, Users, UserPlus, History as HistoryIcon, Camera, ShieldCheck, Settings as SettingsIcon, Lock, HelpCircle, Info as InfoIcon, Bell, LayoutDashboard, LogOut, ArrowLeft } from "lucide-react";
import { Overview } from "../features/overview/Overview.tsx";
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
import { Avatar, Chip, Dot, Logo } from "../design/ui.tsx";
import type { Session } from "../features/auth/Login.tsx";

export type PageId = "overview" | "live" | "profiles" | "enrol" | "history" | "cameras" | "settings" | "notifications" | "admin" | "security" | "help" | "about";
interface NavItem { id: PageId; icon: ReactNode; admin: boolean }
const NAV: { group: "main" | "manage" | "system"; items: NavItem[] }[] = [
  { group: "main", items: [
    { id: "overview", icon: <LayoutDashboard size={18} aria-hidden />, admin: false },
    { id: "live", icon: <Activity size={18} aria-hidden />, admin: false },
    { id: "history", icon: <HistoryIcon size={18} aria-hidden />, admin: true },
  ] },
  { group: "manage", items: [
    { id: "profiles", icon: <Users size={18} aria-hidden />, admin: true },
    { id: "enrol", icon: <UserPlus size={18} aria-hidden />, admin: true },
    { id: "admin", icon: <ShieldCheck size={18} aria-hidden />, admin: true },
  ] },
  { group: "system", items: [
    { id: "cameras", icon: <Camera size={18} aria-hidden />, admin: false },
    { id: "settings", icon: <SettingsIcon size={18} aria-hidden />, admin: true },
    { id: "notifications", icon: <Bell size={18} aria-hidden />, admin: false },
    { id: "security", icon: <Lock size={18} aria-hidden />, admin: false },
    { id: "help", icon: <HelpCircle size={18} aria-hidden />, admin: false },
    { id: "about", icon: <InfoIcon size={18} aria-hidden />, admin: false },
  ] },
];

/** Accueil = menu complet ; toutes les autres pages occupent tout l'écran, avec un bouton « Retour à l'accueil » (ou Alt+←).
 *  Masquer une page selon le rôle n'est qu'un confort : le serveur refuse de toute façon (403). */
export function Shell({ session, live, onLogout }: { session: Session; live: ReactNode; onLogout: () => void }) {
  const { t } = useTranslation();
  const [page, setPage] = useState<PageId>("overview");
  const unread = unreadCount(useApp((s) => s.notices));
  const connected = useApp((s) => s.connected);
  const group = session.mode === "GROUPÉ";
  const home = page === "overview";
  useEffect(() => {
    if (home) return;
    const onKey = (e: KeyboardEvent) => { if (e.altKey && e.key === "ArrowLeft") { e.preventDefault(); setPage("overview"); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [home]);
  // La vue 3D reste montée (masquée) pour ne pas perdre le flux ni la caméra en changeant de page.
  return (
    <div className={`grid h-full text-fg ${home ? "grid-cols-[76px_minmax(0,1fr)] lg:grid-cols-[264px_minmax(0,1fr)]" : "grid-cols-[minmax(0,1fr)]"}`}>
      {home && <nav aria-label="Navigation" className="ns-quiet-scroll flex min-h-0 flex-col gap-1 overflow-y-auto border-e border-line bg-s1/80 p-3 backdrop-blur">
        <div className="mb-3 flex items-center gap-3 px-1 py-2"><Logo size={38} /><span className="hidden text-xl font-extrabold tracking-tight lg:inline">{t("app.name")}</span></div>
        {NAV.map((g) => {
          const items = g.items.filter((n) => !n.admin || session.admin);
          if (items.length === 0) return null;
          return (
            <div key={g.group} className="mb-2">
              <p className="mb-1 hidden px-3 text-[11px] font-semibold uppercase tracking-wider text-mute lg:block">{t(`nav.group.${g.group}`)}</p>
              <div className="flex flex-col gap-1">
                {items.map((n) => {
                  const on = page === n.id;
                  return (
                    <button key={n.id} aria-current={on ? "page" : undefined} aria-label={t(`nav.${n.id}`)} title={t(`nav.${n.id}`)} onClick={() => setPage(n.id)}
                      className={`relative flex items-center justify-center gap-3 rounded-2xl px-3 py-2.5 text-start transition lg:justify-start ${on ? "ns-grad shadow-lg" : "text-mute hover:bg-s2 hover:text-fg"}`}>
                      {n.icon}<span className="hidden lg:inline">{t(`nav.${n.id}`)}</span>
                      {n.id === "notifications" && unread > 0 && <span className={`absolute end-1.5 top-1.5 grid min-w-[18px] place-items-center rounded-full px-1 text-[10px] font-bold lg:static lg:ms-auto ${on ? "bg-white text-bad" : "bg-bad text-white"}`}>{unread}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        <div className="mt-auto flex items-center gap-3 rounded-2xl bg-s2 p-2.5">
          <Avatar name={session.username} size={38} />
          <div className="hidden min-w-0 flex-1 lg:block"><p className="truncate text-sm font-semibold">{session.username}</p><p className="truncate text-xs text-mute">{session.role}</p></div>
          <button className="rounded-xl p-2 text-mute hover:bg-bg hover:text-bad" aria-label={t("nav.logout")} title={t("nav.logout")} onClick={onLogout}><LogOut size={18} aria-hidden /></button>
        </div>
      </nav>}
      <div className="flex min-h-0 min-w-0 flex-col">
        <header className="flex items-center gap-3 border-b border-line bg-bg/60 px-6 py-3 backdrop-blur">
          {!home && (
            <button type="button" className="ns-btn ns-btn-ghost !px-3 !py-1.5" onClick={() => setPage("overview")} title="Alt+←">
              <ArrowLeft size={16} aria-hidden />{t("nav.back")}
            </button>
          )}
          <p className="text-xl font-bold">{t(`nav.${page}`)}</p>
          <div className="ms-auto flex items-center gap-2">
            <Chip tone={connected ? "ok" : "bad"}><Dot on={connected} pulse />{connected ? t("header.online") : t("header.offline")}</Chip>
            <Chip tone="info">{group ? t("mode.group") : t("mode.individual")}</Chip>
            <button className="relative rounded-xl p-2 text-mute hover:bg-s2 hover:text-fg" aria-label={t("nav.notifications")} onClick={() => setPage("notifications")}>
              <Bell size={18} aria-hidden />{unread > 0 && <span aria-hidden className="absolute end-1 top-1 h-2 w-2 rounded-full bg-accent" />}
            </button>
          </div>
        </header>
        <div className="min-h-0 min-w-0 flex-1 overflow-auto">
          <div className={page === "live" ? "h-full" : "hidden"}>{live}</div>
          {page === "overview" && <Overview session={session} onNavigate={setPage} />}
          {page === "profiles" && <Profiles />}
          {page === "enrol" && <EnrolWizard />}
          {page === "history" && <History />}
          {page === "cameras" && <Cameras />}
          {page === "notifications" && <Notifications />}
          {page === "settings" && <Settings />}
          {page === "admin" && <Admin group={group} />}
          {page === "help" && <Help />}
          {(page === "security" || page === "about") && <Info kind={page} />}
        </div>
      </div>
    </div>
  );
}
