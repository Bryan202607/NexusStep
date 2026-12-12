import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Play, Square, FlaskConical, Ruler } from "lucide-react";
import { Viewport3D } from "../features/viewport/Viewport3D.tsx";
import type { CameraPose } from "../features/viewport/cameraPose.ts";
import { FloatingVideo } from "../features/video/FloatingVideo.tsx";
import { MeasuresPanel } from "../features/measures/MeasuresPanel.tsx";
import { DecisionBanner } from "../features/access/DecisionBanner.tsx";
import { startRun, stopRun } from "../lib/client.ts";
import { useApp } from "../lib/store.ts";
import type { Rect } from "../features/layout/floatingWindow.ts";

const NO_CAMERAS: CameraPose[] = ["cam0", "cam1", "cam2", "cam3"].map((id) => ({ id, center: [0, 0, 0], forward: [0, 1, 0], fovDeg: 60, aspect: 16 / 9, calibrated: false }));

/** Surveillance : zone 1 (viewport 3D) + zone 2 (vidéo flottante, dans le viewport) + zone 3 (décision, commandes et mesures). */
export function Dashboard({ cameras = NO_CAMERAS }: { cameras?: CameraPose[] }) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const skeletonBox = useRef<Rect | null>(null);
  const [bounds, setBounds] = useState<Rect>({ x: 0, y: 0, w: 900, h: 600 });
  const decision = useApp((s) => s.decision);
  const measures = useApp((s) => s.measures);
  const connected = useApp((s) => s.connected);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = host.current; if (!el) return;
    const ro = new ResizeObserver(() => setBounds({ x: 0, y: 0, w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const run = async (simulate: boolean) => { setError(null); try { await startRun(simulate); setRunning(true); } catch (e) { setError((e as Error).message); } };
  const stop = async () => { try { await stopRun(); } finally { setRunning(false); } };

  return (
    <main className="grid h-full grid-cols-[minmax(0,1fr)_340px] gap-4 p-4 xl:grid-cols-[minmax(0,1fr)_420px]">
      <h1 className="sr-only">{t("nav.live")}</h1>
      <div ref={host} className="ns-card relative min-h-0 overflow-hidden">
        <Viewport3D cameras={cameras} boxRef={skeletonBox} />
        <FloatingVideo bounds={bounds} skeletonBox={skeletonBox} />
      </div>
      <aside className="flex min-h-0 flex-col gap-4">
        <DecisionBanner state={decision.state} reason={decision.reason} nearest={decision.nearest} />
        <div className="flex gap-3">
          {!running
            ? <>
                <button className="ns-btn ns-grad flex-1 py-3" disabled={!connected} onClick={() => run(false)}><Play size={18} aria-hidden />{t("session.start")}</button>
                <button className="ns-btn ns-btn-ghost text-accent2" disabled={!connected} onClick={() => run(true)}><FlaskConical size={18} aria-hidden />{t("session.simulate")}</button>
              </>
            : <button className="ns-btn ns-btn-ghost flex-1 border-bad py-3 text-bad" onClick={stop}><Square size={18} aria-hidden />{t("session.stop")}</button>}
        </div>
        {error && <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
        <section className="ns-card min-h-0 flex-1 overflow-y-auto p-4" aria-label={t("measures.title")}>
          <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-mute"><Ruler size={16} aria-hidden />{t("measures.title")}</h2>
          <MeasuresPanel rows={measures} />
        </section>
      </aside>
    </main>
  );
}
