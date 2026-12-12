import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Trash2, Power, UserX } from "lucide-react";
import { deleteProfile, getProfiles, setProfileActive, type ProfileRow } from "../../lib/client.ts";
import { Avatar, Chip, Dot } from "../../design/ui.tsx";

/** Liste, activation et suppression des profils. Les droits sont contrôlés par le serveur : un refus s'affiche tel quel. */
export function Profiles() {
  const { t } = useTranslation();
  const [rows, setRows] = useState<ProfileRow[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => { getProfiles().then(setRows).catch((e: Error) => setMsg(t("profiles.error", { msg: e.message }))); }, [t]);
  useEffect(load, [load]);
  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); setMsg(ok ?? null); load(); } catch (e) { setMsg(t("profiles.error", { msg: (e as Error).message })); }
  };
  return (
    <section className="mx-auto max-w-[1400px] p-5">
      <h1 className="sr-only">{t("profiles.title")}</h1>
      {msg && <p role="status" className="mb-4 rounded-xl bg-accent2/10 px-4 py-2 text-sm text-accent2">{msg}</p>}
      {rows.length === 0 ? (
        <div className="ns-card grid place-items-center gap-3 p-12 text-center text-mute"><UserX size={40} aria-hidden /><p>{t("profiles.empty")}</p></div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((p) => (
            <li key={p.user_id} className="ns-card flex flex-col gap-4 p-5">
              <div className="flex items-center gap-4">
                <Avatar name={p.user_id} size={56} />
                <div className="min-w-0 flex-1"><p className="truncate text-lg font-bold">{p.user_id}</p>
                  <Chip tone={p.active ? "ok" : "neutral"}><Dot on={p.active} />{p.active ? t("profiles.active") : t("profiles.inactive")}</Chip></div>
              </div>
              <div className="flex gap-2">
                <button className="ns-btn ns-btn-ghost flex-1 py-2" onClick={() => act(() => setProfileActive(p.user_id, !p.active))}>
                  <Power size={15} aria-hidden />{p.active ? t("profiles.deactivate") : t("profiles.activate")}
                </button>
                <button className="ns-btn ns-btn-ghost border-bad/60 py-2 text-bad" aria-label={`${t("profiles.delete")} ${p.user_id}`}
                  onClick={() => { if (window.confirm(t("profiles.confirmDelete", { id: p.user_id }))) void act(() => deleteProfile(p.user_id), t("profiles.deleted")); }}>
                  <Trash2 size={15} aria-hidden />{t("profiles.delete")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
