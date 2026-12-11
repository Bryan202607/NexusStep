import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ShieldCheck, ShieldAlert } from "lucide-react";
import { createAccount, getAccounts, getAudit, getIntegrity, revokeAccount, setCredentials, type Account } from "../../lib/client.ts";
import { passwordIssue } from "../auth/passwordPolicy.ts";

type Audit = Awaited<ReturnType<typeof getAudit>>;
const field = "rounded-ctl border border-line bg-s1 px-2 py-1";

/** Administration : comptes et rôles, identifiants initiaux, intégrité et journal d'audit. Les droits sont vérifiés par le serveur. */
export function Admin() {
  const { t } = useTranslation();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [audit, setAudit] = useState<Audit>([]);
  const [integrity, setIntegrity] = useState<{ ok: boolean; problems: string[] } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [nu, setNu] = useState(""); const [np, setNp] = useState(""); const [role, setRole] = useState("développeur");
  const [target, setTarget] = useState(""); const [newName, setNewName] = useState(""); const [newPw, setNewPw] = useState("");
  const load = useCallback(() => {
    getAccounts().then(setAccounts).catch((e: Error) => setMsg(e.message));
    getAudit().then(setAudit).catch(() => setAudit([]));
  }, []);
  useEffect(load, [load]);
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); setMsg(t("admin.done")); load(); } catch (e) { setMsg((e as Error).message); } };
  const create = (e: FormEvent) => { e.preventDefault(); if (passwordIssue("", np, np)) { setMsg(t("admin.weak")); return; } void act(() => createAccount(nu, np, role)); };
  const rename = (e: FormEvent) => { e.preventDefault(); void act(() => setCredentials(target, newName.trim() || null, newPw || null)); };
  return (
    <section className="flex flex-col gap-5 p-4">
      <h1 className="text-lg font-semibold">{t("admin.title")}</h1>
      {msg && <p role="status" className="text-accent2">{msg}</p>}
      <div>
        <h2 className="mb-2 font-semibold">{t("admin.accounts")}</h2>
        <ul className="divide-y divide-line rounded-panel border border-line">
          {accounts.map((a) => (
            <li key={a.username} className="flex items-center gap-3 px-3 py-2">
              <span className="flex-1">{a.username}</span><span className="text-mute">{a.role}</span>
              <span className={a.active ? "text-ok" : "text-bad"}>{a.active ? t("profiles.active") : t("admin.revoked")}</span>
              {a.active && a.role !== "fondateur" && <button className="rounded-ctl border border-bad px-2 py-1 text-bad" onClick={() => { if (window.confirm(t("admin.confirmRevoke", { u: a.username }))) void act(() => revokeAccount(a.username)); }}>{t("admin.revoke")}</button>}
            </li>
          ))}
        </ul>
      </div>
      <form onSubmit={create} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">{t("admin.username")}<input className={field} value={nu} onChange={(e) => setNu(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm">{t("admin.password")}<input type="password" autoComplete="new-password" className={field} value={np} onChange={(e) => setNp(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm">{t("admin.role")}
          <select className={field} value={role} onChange={(e) => setRole(e.target.value)}><option value="développeur">développeur</option><option value="co-fondateur">co-fondateur</option></select></label>
        <button className="rounded-ctl bg-accent px-3 py-1.5 font-semibold text-bg" disabled={!nu || !np}>{t("admin.create")}</button>
      </form>
      <form onSubmit={rename} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">{t("admin.target")}
          <select className={field} value={target} onChange={(e) => setTarget(e.target.value)}><option value="" />{accounts.map((a) => <option key={a.username}>{a.username}</option>)}</select></label>
        <label className="flex flex-col gap-1 text-sm">{t("admin.newName")}<input className={field} value={newName} onChange={(e) => setNewName(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm">{t("admin.newPassword")}<input type="password" autoComplete="new-password" className={field} value={newPw} onChange={(e) => setNewPw(e.target.value)} /></label>
        <button className="rounded-ctl border border-line px-3 py-1.5" disabled={!target || (!newName && !newPw)}>{t("admin.changeCreds")}</button>
      </form>
      <div>
        <div className="mb-2 flex items-center gap-3">
          <h2 className="font-semibold">{t("admin.integrity")}</h2>
          <button className="rounded-ctl border border-line px-2 py-1" onClick={() => { getIntegrity().then(setIntegrity).catch((e: Error) => setMsg(e.message)); }}>{t("admin.verify")}</button>
          {integrity && (integrity.ok ? <span className="flex items-center gap-1 text-ok"><ShieldCheck size={16} aria-hidden />{t("admin.intact")}</span>
            : <span className="flex items-center gap-1 text-bad"><ShieldAlert size={16} aria-hidden />{integrity.problems.join(" · ")}</span>)}
        </div>
        <h2 className="mb-2 font-semibold">{t("admin.audit")}</h2>
        <div className="max-h-72 overflow-auto rounded-panel border border-line">
          <table className="w-full text-left text-sm"><tbody>
            {audit.map((a) => <tr key={a.seq} className="border-t border-line first:border-t-0"><td className="px-3 py-1 text-mute">{a.ts}</td><td className="px-3 py-1">{a.actor}</td><td className="px-3 py-1">{a.action}</td><td className="px-3 py-1 text-mute">{a.action === "passage" ? "" : a.detail}</td></tr>)}
          </tbody></table>
        </div>
      </div>
    </section>
  );
}
