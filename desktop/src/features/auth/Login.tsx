import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { LogIn, KeyRound } from "lucide-react";
import { login, changePassword } from "../../lib/client.ts";
import { passwordIssue } from "./passwordPolicy.ts";

export interface Session { role: string; official: boolean; admin: boolean }

/** Connexion, puis changement de mot de passe obligatoire tant que le compte porte les identifiants initiaux. */
export function Login({ onReady }: { onReady: (s: Session) => void }) {
  const { t } = useTranslation();
  const [user, setUser] = useState("");
  const [pw, setPw] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [mustChange, setMust] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(null); setBusy(true);
    try {
      if (!mustChange) {
        const r = await login(user, pw);
        if (r.must_change) setMust(r); else onReady(r);
      } else {
        const issue = passwordIssue(pw, next, confirm);
        if (issue) { setError(t(`auth.issue.${issue}`)); return; }
        await changePassword(pw, next);
        onReady(mustChange);
      }
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  const field = "w-full rounded-ctl border border-line bg-s2 px-3 py-2 text-fg";
  return (
    <main className="grid h-full place-items-center bg-bg">
      <form onSubmit={submit} className="w-[380px] space-y-4 rounded-panel border border-line bg-s1 p-6" aria-labelledby="login-title">
        <h1 id="login-title" className="flex items-center gap-2 text-xl font-bold">{mustChange ? <KeyRound size={20} aria-hidden /> : <LogIn size={20} aria-hidden />}{mustChange ? t("auth.changeTitle") : t("auth.title")}</h1>
        {mustChange ? (<>
          <p className="text-sm text-warn">{t("auth.mustChange")}</p>
          <label className="block text-sm">{t("auth.newPassword")}<input className={field} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required /></label>
          <label className="block text-sm">{t("auth.confirm")}<input className={field} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></label>
        </>) : (<>
          <label className="block text-sm">{t("auth.user")}<input className={field} autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} required autoFocus /></label>
          <label className="block text-sm">{t("auth.password")}<input className={field} type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
        </>)}
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <button disabled={busy} className="w-full rounded-ctl bg-accent px-3 py-2 font-semibold text-bg disabled:opacity-50">{mustChange ? t("auth.change") : t("auth.signIn")}</button>
      </form>
    </main>
  );
}
