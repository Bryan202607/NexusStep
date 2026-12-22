import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Film, X, CheckCircle2, AlertTriangle, Play } from "lucide-react";
import { probeVideo } from "../../lib/client.ts";
import { cleanPath, describeProbe, filled, formIssue } from "./model.ts";

type Check = { ok: true; text: string } | { ok: false; text: string };

/** Choix d'une vidéo enregistrée par caméra : le moteur réel (pose, calibration, profils) la traite, rien n'est écrit au journal. */
export function VideoTestDialog({ cameraIds, onStart, onClose }: { cameraIds: string[]; onStart: (files: Record<string, string>) => Promise<void>; onClose: () => void }) {
  const { t } = useTranslation();
  const [files, setFiles] = useState<Record<string, string>>({});
  const [checks, setChecks] = useState<Record<string, Check>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);

  const issue = formIssue(files);
  const verify = async (id: string) => {
    const path = cleanPath(files[id] ?? "");
    if (!path) { setChecks((c) => { const n = { ...c }; delete n[id]; return n; }); return; }
    try { const p = await probeVideo(path); setChecks((c) => ({ ...c, [id]: { ok: true, text: `${p.name} — ${describeProbe(p)}` } })); }
    catch (e) { setChecks((c) => ({ ...c, [id]: { ok: false, text: (e as Error).message } })); }
  };
  const go = async () => {
    setBusy(true); setError(null);
    try { await onStart(filled(files)); onClose(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="presentation" onMouseDown={(e: { target: unknown; currentTarget: unknown }) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="vt-title" className="ns-card max-h-full w-full max-w-2xl overflow-y-auto p-6">
        <div className="mb-1 flex items-center justify-between gap-3">
          <h2 id="vt-title" className="flex items-center gap-2 text-lg font-bold"><Film size={20} aria-hidden />{t("videotest.title")}</h2>
          <button type="button" className="rounded-xl p-2 text-mute hover:bg-s2 hover:text-fg" aria-label={t("videotest.close")} onClick={onClose}><X size={18} aria-hidden /></button>
        </div>
        <p className="mb-4 text-sm text-mute">{t("videotest.intro")}</p>
        <div className="space-y-3">
          {cameraIds.map((id, i) => (
            <div key={id}>
              <label htmlFor={`vt-${id}`} className="mb-1 block text-sm font-semibold">{id}</label>
              <input id={`vt-${id}`} ref={i === 0 ? first : undefined} className="ns-input w-full" spellCheck={false} placeholder={t("videotest.placeholder")}
                value={files[id] ?? ""} onChange={(e) => { setFiles({ ...files, [id]: e.target.value }); setChecks((c) => { const n = { ...c }; delete n[id]; return n; }); }} onBlur={() => verify(id)} />
              {checks[id] && (
                <p role="status" className={`mt-1 flex items-center gap-1.5 text-xs ${checks[id].ok ? "text-ok" : "text-bad"}`}>
                  {checks[id].ok ? <CheckCircle2 size={14} aria-hidden /> : <AlertTriangle size={14} aria-hidden />}{checks[id].text}
                </p>
              )}
            </div>
          ))}
        </div>
        <p className="mt-4 rounded-xl bg-s2 px-3 py-2 text-xs text-mute">{t("videotest.rules")}</p>
        {issue && <p className="mt-3 text-xs text-warn">{t(`videotest.issue.${issue}`)}</p>}
        {error && <p role="alert" className="mt-3 rounded-xl bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" className="ns-btn ns-btn-ghost" onClick={onClose}>{t("videotest.cancel")}</button>
          <button type="button" className="ns-btn ns-grad" disabled={busy || issue !== null} onClick={go}><Play size={18} aria-hidden />{busy ? t("videotest.loading") : t("videotest.start")}</button>
        </div>
      </div>
    </div>
  );
}
