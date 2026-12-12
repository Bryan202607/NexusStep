import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ShieldCheck, ShieldAlert, Network, RefreshCw, Save, UserPlus, KeyRound, ScrollText } from "lucide-react";
import { createAccount, getAccounts, getAudit, getCluster, getIntegrity, getNetwork, revokeAccount, setCluster, setCredentials, type Account, type Machines, type MachineState } from "../../lib/client.ts";
import { passwordIssue } from "../auth/passwordPolicy.ts";
import { Avatar, Chip, Dot } from "../../design/ui.tsx";

type Audit = Awaited<ReturnType<typeof getAudit>>;
type Role = "db" | "fusion" | "skeleton" | "orchestrator";
const ROLES: Role[] = ["db", "fusion", "skeleton", "orchestrator"];
type Draft = Record<Role, { host: string; port: string }>;
const EMPTY: Draft = { db: { host: "", port: "7001" }, fusion: { host: "", port: "7002" }, skeleton: { host: "", port: "7003" }, orchestrator: { host: "", port: "7004" } };

/** Architecture du groupe : adresse IP et port de chacune des 4 machines + état de joignabilité (mode Groupé uniquement). */
function Architecture() {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [state, setState] = useState<Record<string, MachineState>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    getNetwork().then((n) => { const m: Record<string, MachineState> = {}; for (const x of n.machines) m[x.role] = x; setState(m); }).catch(() => undefined);
  }, []);
  useEffect(() => {
    getCluster().then((c) => {
      if (!c.machines) return;
      const found = c.machines as Machines;
      setDraft((d) => {
        const n: Draft = { ...d };
        for (const r of ROLES) { const m = found[r]; if (m) n[r] = { host: m.host, port: String(m.port) }; }
        return n;
      });
    }).catch((e: Error) => setMsg({ ok: false, text: e.message }));
    refresh();
    const id = setInterval(refresh, 10000);
    return () => clearInterval(id);
  }, [refresh]);

  const edit = (r: Role, k: "host" | "port", v: string) => setDraft((d) => ({ ...d, [r]: { ...d[r], [k]: v } }));
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const machines: Machines = {};
      for (const r of ROLES) machines[r] = { host: draft[r].host.trim(), port: Number(draft[r].port) };
      await setCluster(machines);
      setMsg({ ok: true, text: t("admin.arch.saved") }); refresh();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };

  return (
    <div className="ns-card p-6">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold"><Network size={18} className="text-accent2" aria-hidden />{t("admin.arch.title")}</h2>
        <button className="ns-btn ns-btn-ghost py-1.5 text-sm" onClick={refresh}><RefreshCw size={14} aria-hidden />{t("admin.arch.refresh")}</button>
      </div>
      <p className="mb-4 text-sm text-mute">{t("admin.arch.hint")}</p>
      <ul className="flex flex-col gap-3">
        {ROLES.map((r) => {
          const s = state[r];
          return (
            <li key={r} className="grid items-center gap-3 rounded-2xl bg-s2 p-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_96px_110px]">
              <span className="flex items-center gap-2 font-medium"><Dot on={Boolean(s?.up)} />{t(`admin.arch.role.${r}`)}</span>
              <label className="block text-xs text-mute"><span className="sr-only">{t("admin.arch.host")} · {t(`admin.arch.role.${r}`)}</span>
                <input className="ns-input" placeholder={t("admin.arch.host")} value={draft[r].host} onChange={(e) => edit(r, "host", e.target.value)} /></label>
              <label className="block text-xs text-mute"><span className="sr-only">{t("admin.arch.port")} · {t(`admin.arch.role.${r}`)}</span>
                <input className="ns-input" inputMode="numeric" placeholder={t("admin.arch.port")} value={draft[r].port} onChange={(e) => edit(r, "port", e.target.value)} /></label>
              <Chip tone={s?.up ? "ok" : "bad"}>{s?.up ? `${t("admin.arch.up")}${r === "orchestrator" ? "" : ` · ${s.ms ?? "–"} ms`}` : t("admin.arch.down")}</Chip>
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex items-center gap-3">
        <button className="ns-btn ns-grad" disabled={busy} onClick={save}><Save size={16} aria-hidden />{t("admin.arch.save")}</button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-ok" : "text-bad"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}

/** Administration : architecture du groupe, comptes et rôles, identifiants, intégrité et journal d'audit. Les droits sont vérifiés par le serveur. */
export function Admin({ group }: { group: boolean }) {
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
    <section className="mx-auto grid max-w-[1400px] grid-cols-12 gap-4 p-5">
      <h1 className="sr-only">{t("admin.title")}</h1>
      {msg && <p role="status" className="col-span-12 rounded-xl bg-accent2/10 px-4 py-2 text-sm text-accent2">{msg}</p>}

      <div className="col-span-12">
        {group ? <Architecture /> : <div className="ns-card flex items-center gap-3 p-5 text-mute"><Network size={18} aria-hidden />{t("admin.arch.title")} — {t("admin.arch.note")}</div>}
      </div>

      <div className="ns-card col-span-12 p-6 lg:col-span-7">
        <h2 className="mb-4 font-semibold">{t("admin.accounts")}</h2>
        <ul className="flex flex-col gap-2">
          {accounts.map((a) => (
            <li key={a.username} className="flex items-center gap-3 rounded-2xl bg-s2 px-3 py-2.5">
              <Avatar name={a.username} size={38} />
              <div className="min-w-0 flex-1"><p className="truncate font-medium">{a.username}</p><p className="text-xs text-mute">{a.role}</p></div>
              <Chip tone={a.active ? "ok" : "neutral"}>{a.active ? t("profiles.active") : t("admin.revoked")}</Chip>
              {a.active && a.role !== "fondateur" && <button className="ns-btn ns-btn-ghost border-bad/60 py-1.5 text-sm text-bad" onClick={() => { if (window.confirm(t("admin.confirmRevoke", { u: a.username }))) void act(() => revokeAccount(a.username)); }}>{t("admin.revoke")}</button>}
            </li>
          ))}
        </ul>
      </div>

      <div className="col-span-12 flex flex-col gap-4 lg:col-span-5">
        <form onSubmit={create} className="ns-card flex flex-col gap-3 p-6">
          <h2 className="flex items-center gap-2 font-semibold"><UserPlus size={18} className="text-accent" aria-hidden />{t("admin.create")}</h2>
          <label className="block text-sm">{t("admin.username")}<input className="ns-input mt-1" value={nu} onChange={(e) => setNu(e.target.value)} /></label>
          <label className="block text-sm">{t("admin.password")}<input type="password" autoComplete="new-password" className="ns-input mt-1" value={np} onChange={(e) => setNp(e.target.value)} /></label>
          <label className="block text-sm">{t("admin.role")}
            <select className="ns-input mt-1" value={role} onChange={(e) => setRole(e.target.value)}><option value="développeur">développeur</option><option value="co-fondateur">co-fondateur</option></select></label>
          <button className="ns-btn ns-grad" disabled={!nu || !np}>{t("admin.create")}</button>
        </form>
        <form onSubmit={rename} className="ns-card flex flex-col gap-3 p-6">
          <h2 className="flex items-center gap-2 font-semibold"><KeyRound size={18} className="text-accent2" aria-hidden />{t("admin.changeCreds")}</h2>
          <label className="block text-sm">{t("admin.target")}
            <select className="ns-input mt-1" value={target} onChange={(e) => setTarget(e.target.value)}><option value="" />{accounts.map((a) => <option key={a.username}>{a.username}</option>)}</select></label>
          <label className="block text-sm">{t("admin.newName")}<input className="ns-input mt-1" value={newName} onChange={(e) => setNewName(e.target.value)} /></label>
          <label className="block text-sm">{t("admin.newPassword")}<input type="password" autoComplete="new-password" className="ns-input mt-1" value={newPw} onChange={(e) => setNewPw(e.target.value)} /></label>
          <button className="ns-btn ns-btn-ghost" disabled={!target || (!newName && !newPw)}>{t("admin.changeCreds")}</button>
        </form>
      </div>

      <div className="ns-card col-span-12 p-6 lg:col-span-5">
        <h2 className="mb-4 flex items-center gap-2 font-semibold"><ShieldCheck size={18} className="text-ok" aria-hidden />{t("admin.integrity")}</h2>
        <button className="ns-btn ns-btn-ghost" onClick={() => { getIntegrity().then(setIntegrity).catch((e: Error) => setMsg(e.message)); }}>{t("admin.verify")}</button>
        {integrity && (integrity.ok
          ? <p className="mt-4 flex items-center gap-2 text-ok"><ShieldCheck size={18} aria-hidden />{t("admin.intact")}</p>
          : <p className="mt-4 flex items-start gap-2 text-bad"><ShieldAlert size={18} className="mt-0.5 shrink-0" aria-hidden />{integrity.problems.join(" · ")}</p>)}
      </div>

      <div className="ns-card col-span-12 p-6 lg:col-span-7">
        <h2 className="mb-4 flex items-center gap-2 font-semibold"><ScrollText size={18} className="text-accent3" aria-hidden />{t("admin.audit")}</h2>
        <div className="max-h-72 overflow-auto rounded-2xl bg-s2/50">
          <table className="w-full text-left text-sm"><tbody>
            {audit.map((a) => <tr key={a.seq} className="border-t border-line/60 first:border-t-0"><td className="px-3 py-1.5 text-mute">{a.ts}</td><td className="px-3 py-1.5">{a.actor}</td><td className="px-3 py-1.5">{a.action}</td><td className="px-3 py-1.5 text-mute">{a.action === "passage" ? "" : a.detail}</td></tr>)}
          </tbody></table>
        </div>
      </div>
    </section>
  );
}
