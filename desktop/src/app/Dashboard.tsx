import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Play, Square, FlaskConical } from "lucide-react";
import { Viewport3D } from "../features/viewport/Viewport3D.tsx";
import type { CameraPose } from "../features/viewport/cameraPose.ts";
import { FloatingVideo } from "../features/video/FloatingVideo.tsx";
import { MeasuresPanel } from "../features/measures/MeasuresPanel.tsx";
import { DecisionBanner } from "../features/access/DecisionBanner.tsx";
import { startRun, stopRun } from "../lib/client.ts";
import { useApp } from "../lib/store.ts";
import type { Rect } from "../features/layout/floatingWindow.ts";

const NO_CAMERAS: CameraPose[] = ["cam0", "cam1", "cam2", "cam3"].map((id) => ({ id, center: [0, 0, 0], forward: [0, 1, 0], fovDeg: 60, aspect: 16 / 9, calibrated: false }));

/** Tableau de bord : zone bleue (viewport 3D) + zone rouge (vidéo flottante, dans le viewport) + zone 3 (décision et mesures). */
export function Dashboard({ cameras = NO_CAMERAS }: { cameras?: CameraPose[] }) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const skeletonBox = useRef<Rect | null>(null);
  const [bounds, setBounds] = useState<Rect>({ x: 0, y: 0, w: 900, h: 600 });
  const decision = useApp((s) => s.decision);
  const measures = useApp((s) => s.measures);
  const connected = useApp((s) => s.connected);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    const el = host.current; if (!el) return;
    const ro = new ResizeObserver(() => setBounds({ x: 0, y: 0, w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const run = async (simulate: boolean) => { await startRun(simulate); setRunning(true); };
  const stop = async () => { await stopRun(); setRunning(false); };

  return (
    <main className="grid h-full grid-cols-[minmax(0,1fr)_420px] gap-3 bg-bg p-3">
      <div ref={host} className="relative min-h-0 overflow-hidden rounded-panel border border-line">
        <Viewport3D cameras={cameras} boxRef={skeletonBox} />
        <FloatingVideo bounds={bounds} skeletonBox={skeletonBox} />
      </div>
      <aside className="flex min-h-0 flex-col gap-3 overflow-y-auto">
        <DecisionBanner state={decision.state} reason={decision.reason} nearest={decision.nearest} />
        <div className="flex gap-2">
          {!running
            ? <>
                <button className="flex flex-1 items-center justify-center gap-2 rounded-ctl bg-accent px-3 py-2 font-semibold text-bg disabled:opacity-40" disabled={!connected} onClick={() => run(false)}><Play size={16} aria-hidden />{t("session.start")}</button>
                <button className="flex items-center gap-2 rounded-ctl border border-accent2 px-3 py-2 text-accent2 disabled:opacity-40" disabled={!connected} onClick={() => run(true)}><FlaskConical size={16} aria-hidden />{t("session.simulate")}</button>
              </>
            : <button className="flex flex-1 items-center justify-center gap-2 rounded-ctl border border-bad px-3 py-2 text-bad" onClick={stop}><Square size={16} aria-hidden />{t("session.stop")}</button>}
        </div>
        <section className="rounded-panel border border-line bg-s1 p-3" aria-label={t("measures.title")}>
          <MeasuresPanel rows={measures} />
        </section>
      </aside>
    </main>
  );
}
