import { useEffect, useState, type FormEvent, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { LogIn, KeyRound, Cpu, Network, Wifi, WifiOff, ShieldCheck, Lock } from "lucide-react";
import { login, changePassword, getSetup, putSetup, testGroup, type SetupState } from "../../lib/client.ts";
import { passwordIssue } from "./passwordPolicy.ts";
import { Logo } from "../../design/ui.tsx";
import { GroupCerts } from "./GroupCerts.tsx";
import { certsMissing, isMissingCertsMessage } from "./certs.ts";

export interface Session { role: string; official: boolean; admin: boolean; username: string; mode: string }
type Mode = "individual" | "group";

/** Connexion (avec choix du mode Individuel / Groupé), puis changement de mot de passe obligatoire tant que le compte porte les identifiants initiaux. */
export function Login({ onReady }: { onReady: (s: Session) => void }) {
  const { t } = useTranslation();
  const [user, setUser] = useState("");
  const [pw, setPw] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [mustChange, setMust] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState<SetupState | null>(null);
  const [mode, setMode] = useState<Mode>("individual");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("7001");
  const [certs, setCerts] = useState("pki/orchestrator");
  const [probe, setProbe] = useState<{ ok: boolean; text: string; missing: string[] } | null>(null);
  const [applyMissing, setApplyMissing] = useState(false);
  const [setupMsg, setSetupMsg] = useState<string | null>(null);

  const adopt = (s: SetupState) => {
    setSetup(s); setMode(s.mode);
    if (s.group) { setHost(s.group.db_host); setPort(String(s.group.db_port)); setCerts(s.group.certs); }
  };
  useEffect(() => { getSetup().then(adopt).catch(() => undefined); }, []);

  const group = { certs: certs.trim(), db_host: host.trim(), db_port: Number(port) };
  const dirty = setup !== null && (mode !== setup.mode || (mode === "group" && (group.db_host !== (setup.group?.db_host ?? "") || group.db_port !== (setup.group?.db_port ?? 0) || group.certs !== (setup.group?.certs ?? ""))));

  const apply = async () => {
    setSetupMsg(null); setApplyMissing(false); setBusy(true);
    try { adopt(await putSetup(mode, mode === "group" ? group : null)); setSetupMsg(t("setup.applied")); setProbe(null); }
    catch (e) { const m = (e as Error).message; setApplyMissing(isMissingCertsMessage(m)); setSetupMsg(m); } finally { setBusy(false); }
  };
  const test = async () => {
    setProbe(null); setBusy(true);
    try {
      const r = await testGroup(group);
      setProbe(r.up ? { ok: true, text: t("setup.reachable", { ms: r.ms ?? 0 }), missing: [] } : { ok: false, text: (r.missing?.length ?? 0) > 0 ? t("setup.pki.missingFiles", { files: r.missing.join(", ") }) : t("setup.unreachable", { msg: r.error ?? "" }), missing: r.missing ?? [] });
    } catch (e) { setProbe({ ok: false, text: (e as Error).message, missing: [] }); } finally { setBusy(false); }
  };

  const missing = mode === "group" && certsMissing({
    certs, applyFailedMissing: applyMissing, probeMissing: probe?.missing, savedCerts: setup?.group?.certs, savedMissing: setup?.group?.certs_missing,
    pki: setup?.pki,
  });
  const afterCreated = (r: { certs: string }) => {
    setCerts(r.certs); setProbe(null); setApplyMissing(false); setSetupMsg(null);
    getSetup().then(setSetup).catch(() => undefined);  // rafraîchit l'état des certificats sans toucher au formulaire
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(null); setBusy(true);
    try {
      if (!mustChange) {
        const r = await login(user, pw);
        const s: Session = { role: r.role, official: r.official, admin: r.admin, username: user, mode: r.mode };
        if (r.must_change) setMust(s); else onReady(s);
      } else {
        const issue = passwordIssue(pw, next, confirm);
        if (issue) { setError(t(`auth.issue.${issue}`)); return; }
        await changePassword(pw, next);
        onReady(mustChange);
      }
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  const modeBtn = (m: Mode, icon: ReactElement, title: string, hint: string) => (
    <button type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
      className={`flex flex-1 flex-col items-start gap-1 rounded-2xl border p-3 text-start transition ${mode === m ? "border-accent bg-accent/10" : "border-line bg-s2 hover:border-mute"}`}>
      <span className="flex items-center gap-2 font-semibold">{icon}{title}</span><span className="text-xs text-mute">{hint}</span>
    </button>
  );

  return (
    <main className="grid h-full overflow-auto lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden p-12 lg:flex" aria-hidden>
        <div className="absolute -start-24 top-1/3 h-96 w-96 rounded-full opacity-30 blur-3xl" style={{ backgroundImage: "var(--ns-grad)" }} />
        <div className="absolute -bottom-24 end-0 h-80 w-80 rounded-full opacity-25 blur-3xl" style={{ backgroundImage: "var(--ns-grad-violet)" }} />
        <div className="relative flex items-center gap-3"><Logo size={44} /><span className="text-2xl font-extrabold tracking-tight">NexusStep</span></div>
        <div className="relative max-w-md">
          <h2 className="text-5xl font-extrabold leading-tight">{t("setup.tagline1")} <span className="ns-grad-text">{t("setup.tagline2")}</span></h2>
          <p className="mt-4 text-lg text-mute">{t("setup.sub")}</p>
          <ul className="mt-8 space-y-3 text-sm">
            <li className="flex items-center gap-3"><ShieldCheck className="text-ok" size={18} />{t("setup.point1")}</li>
            <li className="flex items-center gap-3"><Lock className="text-accent2" size={18} />{t("setup.point2")}</li>
            <li className="flex items-center gap-3"><Network className="text-accent3" size={18} />{t("setup.point3")}</li>
          </ul>
        </div>
        <p className="relative text-xs text-mute">© NexusStep</p>
      </section>

      <section className="grid place-items-center p-6">
        <form onSubmit={submit} className="ns-card w-full max-w-[460px] space-y-4 p-8" aria-labelledby="login-title">
          <div className="flex items-center gap-3 lg:hidden"><Logo size={36} /><span className="text-xl font-extrabold">NexusStep</span></div>
          <h1 id="login-title" className="flex items-center gap-2 text-2xl font-bold">{mustChange ? <KeyRound size={22} aria-hidden /> : <LogIn size={22} aria-hidden />}{mustChange ? t("auth.changeTitle") : t("auth.title")}</h1>

          {!mustChange && setup && (
            <fieldset className="space-y-3">
              <legend className="mb-2 text-sm font-semibold text-mute">{t("setup.title")}</legend>
              <div className="flex gap-3">
                {modeBtn("individual", <Cpu size={16} aria-hidden />, t("setup.individual"), t("setup.individualHint"))}
                {modeBtn("group", <Network size={16} aria-hidden />, t("setup.group"), t("setup.groupHint"))}
              </div>
              {mode === "group" && (
                <div className="space-y-3 rounded-2xl bg-s2/60 p-4">
                  <div className="grid grid-cols-[1fr_96px] gap-3">
                    <label className="block text-sm">{t("setup.host")}<input className="ns-input mt-1" value={host} onChange={(e) => setHost(e.target.value)} placeholder="192.168.1.11" /></label>
                    <label className="block text-sm">{t("setup.port")}<input className="ns-input mt-1" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value)} /></label>
                  </div>
                  <label className="block text-sm">{t("setup.certs")}<input className="ns-input mt-1" value={certs} onChange={(e) => { setCerts(e.target.value); setApplyMissing(false); setProbe(null); }} /></label>
                  <GroupCerts host={host} missing={missing} pki={setup.pki} onCreated={afterCreated} onUse={(dir) => { setCerts(dir); setApplyMissing(false); setProbe(null); }} />
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" className="ns-btn ns-btn-ghost" disabled={busy || !host.trim()} onClick={test}>{probe?.ok ? <Wifi size={16} aria-hidden /> : <WifiOff size={16} aria-hidden />}{t("setup.test")}</button>
                    {probe && <span role="status" className={`text-sm ${probe.ok ? "text-ok" : "text-bad"}`}>{probe.text}</span>}
                  </div>
                </div>
              )}
              {dirty && (
                <div className="flex items-center gap-3">
                  <button type="button" className="ns-btn ns-grad-violet" disabled={busy || !setup.editable} onClick={apply}>{t("setup.apply")}</button>
                  <span className="text-xs text-warn">{t("setup.needApply")}</span>
                </div>
              )}
              {setupMsg && <p role="status" className={`rounded-xl px-3 py-2 text-sm ${applyMissing ? "bg-bad/10 text-bad" : "bg-s2 text-fg"}`}>{setupMsg}</p>}
            </fieldset>
          )}

          {mustChange ? (<>
            <p className="rounded-xl bg-warn/10 px-3 py-2 text-sm text-warn">{t("auth.mustChange")}</p>
            <label className="block text-sm">{t("auth.newPassword")}<input className="ns-input mt-1" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required /></label>
            <label className="block text-sm">{t("auth.confirm")}<input className="ns-input mt-1" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></label>
          </>) : (<>
            <label className="block text-sm">{t("auth.user")}<input className="ns-input mt-1" autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} required autoFocus /></label>
            <label className="block text-sm">{t("auth.password")}<input className="ns-input mt-1" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
          </>)}
          {error && <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
          <button disabled={busy || dirty} className="ns-btn ns-grad w-full">{mustChange ? t("auth.change") : t("auth.signIn")}</button>
        </form>
      </section>
    </main>
  );
}
