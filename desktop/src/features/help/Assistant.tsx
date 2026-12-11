import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, CheckCircle2, Copy, RefreshCw, XCircle } from "lucide-react";
import { getCalibration, getIntegrity, getVersion } from "../../lib/client.ts";
import { useApp } from "../../lib/store.ts";
import { diagnose, report, type Observed } from "./diagnose.ts";

/** Assistant de diagnostic : observe l'état réel (liaison moteur, caméras, calibration, synchronisation, intégrité) et propose les gestes à faire. */
export function Assistant() {
  const { t } = useTranslation();
  const connected = useApp((s) => s.connected);
  const decision = useApp((s) => s.decision.state);
  const sync = useApp((s) => s.sync);
  const cams = useApp((s) => s.cameras);
  const [cal, setCal] = useState<Observed["calibration"]>(null);
  const [integrity, setIntegrity] = useState<string[] | null>(null);
  const [version, setVersion] = useState("?");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(async () => {
    setBusy(true);
    const [c, i, v] = await Promise.allSettled([getCalibration(), getIntegrity(), getVersion()]);
    setCal(c.status === "fulfilled" ? c.value : null);
    setIntegrity(i.status === "fulfilled" ? i.value.problems : null); // null : droits insuffisants ou indisponible
    setVersion(v.status === "fulfilled" ? v.value.app : "?");
    setBusy(false);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const obs: Observed = { connected, decision, calibration: cal, sync: sync ? { ok: sync.ok, reason: sync.reason } : null, integrityProblems: integrity,
    cameraErrors: Object.fromEntries(Object.entries(cams).map(([id, c]) => [id, c.error])) };
  const findings = diagnose(obs);
  const copy = async () => { try { await navigator.clipboard.writeText(report(version, obs, findings)); setCopied(true); } catch { setCopied(false); } };

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div className="flex items-center gap-2">
        <button className="flex items-center gap-2 rounded-ctl border border-line px-3 py-1.5" onClick={() => { void refresh(); }} disabled={busy}><RefreshCw size={14} aria-hidden />{t("assistant.recheck")}</button>
        <button className="flex items-center gap-2 rounded-ctl border border-line px-3 py-1.5" onClick={() => { void copy(); }}><Copy size={14} aria-hidden />{copied ? t("assistant.copied") : t("assistant.copy")}</button>
      </div>
      {findings.length === 0 ? (
        <p className="flex items-center gap-2 text-ok"><CheckCircle2 size={18} aria-hidden />{t("assistant.allGood")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {findings.map((f) => (
            <li key={f.fix} className="rounded-panel border border-line p-3">
              <p className={`flex items-center gap-2 font-semibold ${f.severity === "error" ? "text-bad" : "text-warn"}`}>
                {f.severity === "error" ? <XCircle size={16} aria-hidden /> : <AlertTriangle size={16} aria-hidden />}{t(`assistant.fix.${f.fix}.title`)}
              </p>
              {f.detail && <p className="text-sm text-mute">{f.detail}</p>}
              <ol className="mt-2 list-decimal space-y-1 ps-5">{(t(`assistant.fix.${f.fix}.steps`, { returnObjects: true }) as string[]).map((s, i) => <li key={i}>{s}</li>)}</ol>
            </li>
          ))}
        </ul>
      )}
      {integrity === null && <p className="text-sm text-mute">{t("assistant.noIntegrity")}</p>}
    </div>
  );
}
