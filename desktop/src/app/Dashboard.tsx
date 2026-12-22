import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Play, Square, FlaskConical, Ruler, Film, ChevronLeft, ChevronRight } from "lucide-react";
import { SimPanel } from "../features/simulation/SimPanel.tsx";
import { Viewport3D } from "../features/viewport/Viewport3D.tsx";
import type { CameraPose } from "../features/viewport/cameraPose.ts";
import { FloatingVideo } from "../features/video/FloatingVideo.tsx";
import { MeasuresPanel } from "../features/measures/MeasuresPanel.tsx";
import { DecisionBanner, DecisionBadge } from "../features/access/DecisionBanner.tsx";
import { VideoTestDialog } from "../features/videotest/VideoTestDialog.tsx";
import { startRun, stopRun } from "../lib/client.ts";
import { useApp } from "../lib/store.ts";
import type { Rect } from "../features/layout/floatingWindow.ts";
import { PREF_PANEL, readFlag, writeFlag } from "../features/layout/prefs.ts";

const NO_CAMERAS: CameraPose[] = ["cam0", "cam1", "cam2", "cam3"].map((id) => ({ id, center: [0, 0, 0], forward: [0, 1, 0], fovDeg: 60, aspect: 16 / 9, calibrated: false }));

/** Surveillance : zone 1 (viewport 3D) + zone 2 (vidéo flottante, dans le viewport) + zone 3 (décision, commandes et mesures),
 *  cette dernière reculable : repliée, la vue 3D prend toute la largeur et il ne reste qu'un fin ruban (décision + démarrer/arrêter). */
export function Dashboard({ cameras = NO_CAMERAS }: { cameras?: CameraPose[] }) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const skeletonBox = useRef<Rect | null>(null);
  const [bounds, setBounds] = useState<Rect>({ x: 0, y: 0, w: 900, h: 600 });
  const decision = useApp((s) => s.decision);
  const measures = useApp((s) => s.measures);
  const connected = useApp((s) => s.connected);
  const [running, setRunning] = useState(false);
  const [kind, setKind] = useState<"official" | "simulation" | "video" | null>(null);
  const [videoDlg, setVideoDlg] = useState(false);
  const doneSeen = useRef(0);
  const notices = useApp((s) => s.notices);
  const [tab, setTab] = useState<"bench" | "measures">("bench");
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState(() => readFlag(PREF_PANEL, true));
  const togglePanel = () => setPanel((p) => { writeFlag(PREF_PANEL, !p); return !p; });

  useEffect(() => {
    const el = host.current; if (!el) return;
    const ro = new ResizeObserver(() => setBounds({ x: 0, y: 0, w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Le mode test démarre en banc d'essai piloté (auto = false) ; l'interrupteur « défilement automatique » reste disponible.
  const run = async (simulate: boolean) => {
    setError(null);
    try { const r = await startRun(simulate, !simulate); setKind(r.kind === "simulation" ? "simulation" : "official"); setTab("bench"); setRunning(true); }
    catch (e) { setError((e as Error).message); }
  };
  const startVideo = async (files: Record<string, string>) => {
    setError(null);
    doneSeen.current = notices.filter((n) => n.code === "run.video_done").length;
    await startRun(false, false, files);
    setKind("video"); setTab("measures"); setRunning(true);
  };
  // Le moteur prévient quand la vidéo est finie : la session de test s'arrête d'elle-même.
  useEffect(() => { if (kind === "video" && notices.filter((n) => n.code === "run.video_done").length > doneSeen.current) { setRunning(false); setKind(null); } }, [notices, kind]);
  const stop = async () => { try { await stopRun(); } finally { setRunning(false); setKind(null); } };
  const simulating = running && kind === "simulation";
  const videoTesting = running && kind === "video";
  const camIds = cameras.map((c) => c.id);

  return (
    <main className={`grid h-full gap-4 p-4 ${panel ? "grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_420px]" : "grid-cols-[minmax(0,1fr)_64px]"}`}>
      <h1 className="sr-only">{t("nav.live")}</h1>
      <div ref={host} className={`ns-card relative min-h-0 overflow-hidden ${simulating ? "ring-2 ring-accent2/70" : ""}`}>
        <Viewport3D cameras={cameras} boxRef={skeletonBox} />
        {simulating && (
          <span role="status" className="ns-grad-violet pointer-events-none absolute bottom-3 start-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-1.5 text-sm font-extrabold tracking-wide shadow-lg">
            <FlaskConical size={16} aria-hidden />{t("sim.badge")}
          </span>
        )}
        {videoTesting && (
          <span role="status" className="ns-grad-violet pointer-events-none absolute bottom-3 start-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-1.5 text-sm font-extrabold tracking-wide shadow-lg">
            <Film size={16} aria-hidden />{t("videotest.badge")}
          </span>
        )}
        <FloatingVideo bounds={bounds} skeletonBox={skeletonBox} />
      </div>
      {!panel ? (
        <aside aria-label={t("session.panel")} className="ns-card flex min-h-0 flex-col items-center gap-3 p-2">
          <button type="button" className="rounded-xl p-2 text-mute hover:bg-s2 hover:text-fg" aria-expanded={false} aria-label={t("session.panelShow")} title={t("session.panelShow")} onClick={togglePanel}><ChevronLeft size={18} aria-hidden /></button>
          <DecisionBadge state={decision.state} />
          {!running ? (<>
            <button type="button" className="ns-btn ns-grad !p-2.5" disabled={!connected} aria-label={t("session.start")} title={t("session.start")} onClick={() => run(false)}><Play size={18} aria-hidden /></button>
            <button type="button" className="ns-btn ns-btn-ghost !p-2.5 text-accent2" disabled={!connected} aria-label={t("session.simulate")} title={t("session.simulate")} onClick={() => run(true)}><FlaskConical size={18} aria-hidden /></button>
            <button type="button" className="ns-btn ns-btn-ghost !p-2.5 text-accent2" disabled={!connected} aria-label={t("videotest.open")} title={t("videotest.open")} onClick={() => setVideoDlg(true)}><Film size={18} aria-hidden /></button>
          </>) : (
            <button type="button" className="ns-btn ns-btn-ghost border-bad !p-2.5 text-bad" aria-label={t("session.stop")} title={t("session.stop")} onClick={stop}><Square size={18} aria-hidden /></button>
          )}
          {error && <p role="alert" className="sr-only">{error}</p>}
        </aside>
      ) : (
      <aside className="flex min-h-0 flex-col gap-4">
        <div className="-mb-2 flex justify-end">
          <button type="button" className="flex items-center gap-1 rounded-xl px-2 py-1 text-xs text-mute hover:bg-s2 hover:text-fg" aria-expanded aria-label={t("session.panelHide")} title={t("session.panelHide")} onClick={togglePanel}>{t("session.panelHide")}<ChevronRight size={16} aria-hidden /></button>
        </div>
        <DecisionBanner state={decision.state} reason={decision.reason} nearest={decision.nearest} />
        <div className="flex gap-3">
          {!running
            ? <>
                <button className="ns-btn ns-grad flex-1 py-3" disabled={!connected} onClick={() => run(false)}><Play size={18} aria-hidden />{t("session.start")}</button>
                <button className="ns-btn ns-btn-ghost text-accent2" disabled={!connected} onClick={() => run(true)}><FlaskConical size={18} aria-hidden />{t("session.simulate")}</button>
                <button className="ns-btn ns-btn-ghost text-accent2" disabled={!connected} onClick={() => setVideoDlg(true)}><Film size={18} aria-hidden />{t("videotest.open")}</button>
              </>
            : <button className="ns-btn ns-btn-ghost flex-1 border-bad py-3 text-bad" onClick={stop}><Square size={18} aria-hidden />{t("session.stop")}</button>}
        </div>
        {error && <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
        <section className="ns-card min-h-0 flex-1 overflow-y-auto p-4" aria-label={simulating ? t("sim.tab.bench") : t("measures.title")}>
          {simulating && (
            <div role="tablist" className="mb-3 flex gap-1 rounded-2xl bg-s2 p-1">
              {(["bench", "measures"] as const).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                  className={`flex-1 rounded-xl px-3 py-1.5 text-sm font-semibold ${tab === k ? "ns-grad-violet" : "text-mute hover:text-fg"}`}>{t(`sim.tab.${k}`)}</button>
              ))}
            </div>
          )}
          {simulating && tab === "bench" ? <div role="tabpanel"><SimPanel /></div> : (
            <div role={simulating ? "tabpanel" : undefined}>
              <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-mute"><Ruler size={16} aria-hidden />{t("measures.title")}</h2>
              <MeasuresPanel rows={measures} />
            </div>
          )}
        </section>
      </aside>
      )}
      {videoDlg && <VideoTestDialog cameraIds={camIds} onStart={startVideo} onClose={() => setVideoDlg(false)} />}
    </main>
  );
}
