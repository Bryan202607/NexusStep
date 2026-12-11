import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Trash2, Power } from "lucide-react";
import { deleteProfile, getProfiles, setProfileActive, type ProfileRow } from "../../lib/client.ts";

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
    <section className="p-4">
      <h1 className="mb-3 text-lg font-semibold">{t("profiles.title")}</h1>
      {msg && <p role="status" className="mb-3 text-sm text-accent2">{msg}</p>}
      {rows.length === 0 ? <p className="text-mute">{t("profiles.empty")}</p> : (
        <ul className="divide-y divide-line rounded-panel border border-line">
          {rows.map((p) => (
            <li key={p.user_id} className="flex items-center gap-3 px-3 py-2">
              <span className="flex-1 font-medium">{p.user_id}</span>
              <span className={p.active ? "text-ok" : "text-mute"}>{p.active ? t("profiles.active") : t("profiles.inactive")}</span>
              <button className="flex items-center gap-1 rounded-ctl border border-line px-2 py-1" onClick={() => act(() => setProfileActive(p.user_id, !p.active))}>
                <Power size={14} aria-hidden />{p.active ? t("profiles.deactivate") : t("profiles.activate")}
              </button>
              <button className="flex items-center gap-1 rounded-ctl border border-bad px-2 py-1 text-bad"
                onClick={() => { if (window.confirm(t("profiles.confirmDelete", { id: p.user_id }))) void act(() => deleteProfile(p.user_id), t("profiles.deleted")); }}>
                <Trash2 size={14} aria-hidden />{t("profiles.delete")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
