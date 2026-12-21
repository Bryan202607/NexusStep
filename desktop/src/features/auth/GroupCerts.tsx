import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { KeyRound, Copy, Check, AlertTriangle, ShieldCheck } from "lucide-react";
import { generatePki, type PkiResult, type PkiStatus } from "../../lib/client.ts";
import { ROLES, suggestIps, badRoles, duplicateIps, copyPlan, type Ips } from "./certs.ts";

/** Certificats du mode Groupé : constat clair quand ils manquent, création en un clic, consigne de copie vers les autres machines. */
export function GroupCerts({ host, missing, pki, onCreated, onUse }: {
  host: string; missing: boolean; pki: PkiStatus | undefined; onCreated: (r: PkiResult) => void; onUse: (certsDir: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [ips, setIps] = useState<Ips>(() => suggestIps(host));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<PkiResult | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  // Tant que l'utilisateur n'a rien modifié, les adresses suivent celle de la machine 1.
  useEffect(() => { if (!touched) setIps(suggestIps(host)); }, [host, touched]);

  const bad = badRoles(ips);
  const create = async () => {
    setError(null); setBusy(true);
    try { const r = await generatePki(ips); setDone(r); setOpen(false); onCreated(r); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(text); setTimeout(() => setCopied(null), 1800); } catch { /* presse-papiers indisponible : le chemin reste affiché */ }
  };

  const guide = (r: { dir: string; folders: Record<string, string> }) => (
    <div className="space-y-2 rounded-xl border border-line bg-s1/60 p-3 text-sm">
      <p className="flex items-center gap-2 font-semibold"><ShieldCheck size={16} className="text-ok" aria-hidden />{t("setup.pki.copyTitle")}</p>
      <ul className="space-y-1">
        {copyPlan().map((p) => (
          <li key={p.role} className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{t("setup.pki.copyTo", { machine: p.machine })}</span>
            <code className="break-all rounded bg-s2 px-1.5 py-0.5 text-xs">{r.folders[p.role] ?? `${r.dir}\\${p.role}`}</code>
            <button type="button" className="ns-btn ns-btn-ghost !px-2 !py-1 text-xs" aria-label={t("setup.pki.copyPath")} onClick={() => copy(r.folders[p.role] ?? "")}>
              {copied === r.folders[p.role] ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
            </button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-mute">{t("setup.pki.copyRule")}</p>
      <p className="flex items-start gap-2 text-xs text-warn"><AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />{t("setup.pki.caWarning")}</p>
    </div>
  );

  if (done) return (
    <div className="space-y-3" role="status">
      <p className="rounded-xl bg-ok/10 px-3 py-2 text-sm text-ok">{t("setup.pki.created", { dir: done.dir })}</p>
      {guide(done)}
    </div>
  );

  if (!missing) return pki?.any ? <details className="text-sm"><summary className="cursor-pointer text-mute">{t("setup.pki.existing")}</summary><div className="mt-2">{guide(pki)}</div></details> : null;

  return (
    <div className="space-y-3">
      <div role="alert" className="flex items-start gap-3 rounded-xl border border-warn/50 bg-warn/10 px-3 py-3 text-sm">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warn" aria-hidden />
        <div className="space-y-1">
          <p className="font-semibold text-warn">{t("setup.pki.missingTitle")}</p>
          <p>{pki?.any ? t("setup.pki.missingPartial") : t("setup.pki.missingBody")}</p>
        </div>
      </div>
      {!pki?.any && !open && (
        <button type="button" className="ns-btn ns-grad" onClick={() => setOpen(true)}><KeyRound size={16} aria-hidden />{t("setup.pki.generate")}</button>
      )}
      {pki?.any && (
        <div className="space-y-2">
          <p className="text-sm text-mute">{t("setup.pki.noOverwrite", { dir: pki.dir })}</p>
          {pki.roles.orchestrator && <button type="button" className="ns-btn ns-btn-ghost" onClick={() => onUse(pki.folders.orchestrator ?? "")}>{t("setup.pki.use")}</button>}
        </div>
      )}
      {open && (
        <fieldset className="space-y-3 rounded-xl border border-line p-3">
          <legend className="px-1 text-sm font-semibold">{t("setup.pki.formTitle")}</legend>
          <p className="text-xs text-mute">{t("setup.pki.formHint")}</p>
          {ROLES.map((r) => (
            <label key={r} className="block text-sm">{t(`setup.pki.role.${r}`)}
              <input className="ns-input mt-1" inputMode="decimal" value={ips[r]} aria-invalid={bad.includes(r)}
                onChange={(e) => { setTouched(true); setIps({ ...ips, [r]: e.target.value }); }} placeholder="192.168.1.1x" />
            </label>
          ))}
          {bad.length > 0 && <p className="text-xs text-bad">{t("setup.pki.badIp")}</p>}
          {bad.length === 0 && duplicateIps(ips) && <p className="text-xs text-warn">{t("setup.pki.duplicate")}</p>}
          {error && <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
          <div className="flex gap-3">
            <button type="button" className="ns-btn ns-grad" disabled={busy || bad.length > 0} onClick={create}><KeyRound size={16} aria-hidden />{t("setup.pki.create")}</button>
            <button type="button" className="ns-btn ns-btn-ghost" disabled={busy} onClick={() => setOpen(false)}>{t("setup.pki.cancel")}</button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
