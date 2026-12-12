import { useEffect, useRef, useState, type RefObject, type PointerEvent as RPE } from "react";
import { useTranslation } from "react-i18next";
import { Minimize2, Maximize2, Pin, PinOff, EyeOff, Eye, Grid2x2, Video } from "lucide-react";
import * as W from "../layout/floatingWindow.ts";
import { connectVideo } from "../../lib/client.ts";
import { overlays, useApp } from "../../lib/store.ts";
import { BONES } from "../viewport/skeleton.ts";
import { scalePoints } from "./overlay.ts";

const CAMS = ["cam0", "cam1", "cam2", "cam3"];

function CameraCanvas({ cam, className }: { cam: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => connectVideo(cam, async (f) => {
    const c = ref.current; if (!c) return;
    const bmp = await createImageBitmap(f.jpeg);
    c.width = f.width; c.height = f.height;
    const g = c.getContext("2d")!; g.drawImage(bmp, 0, 0);
    const pose = overlays.get(cam, f.frameId); // overlay uniquement si la pose porte le même frame_id que l'image
    if (pose) {
      const pts = scalePoints(pose.points, { w: f.width, h: f.height }, { w: f.width, h: f.height });
      g.lineWidth = 2; g.strokeStyle = "#ff8a4c";
      for (const [a, b] of BONES) if (pts[a][2] > 0.3 && pts[b][2] > 0.3) { g.beginPath(); g.moveTo(pts[a][0], pts[a][1]); g.lineTo(pts[b][0], pts[b][1]); g.stroke(); }
      g.fillStyle = "#fff"; for (const p of pts) if (p[2] > 0.3) g.fillRect(p[0] - 2, p[1] - 2, 4, 4);
    }
    bmp.close();
  }), [cam]);
  return <canvas ref={ref} className={className ?? "h-full w-full object-contain"} aria-label={cam} />;
}

/** Zone rouge : fenêtre vidéo flottante en haut à gauche de la scène 3D. Ne masque jamais durablement la brindille :
 *  non épinglée, elle devient translucide (et laisse passer la souris) dès qu'elle la recouvre, puis se réduit. */
export function FloatingVideo({ bounds, skeletonBox }: { bounds: W.Rect; skeletonBox: RefObject<W.Rect | null> }) {
  const { t } = useTranslation();
  const [win, setWin] = useState<W.WinState>(W.initialWindow);
  const [cam, setCam] = useState("cam0");
  const [mosaic, setMosaic] = useState(false);
  const [fade, setFade] = useState<W.Fade>({ opacity: 1, clickThrough: false, autoMinimize: false });
  const overlapSince = useRef<number | null>(null);
  const status = useApp((s) => s.cameras[cam]);

  useEffect(() => {  // évalue le recouvrement 5 fois par seconde
    const id = setInterval(() => {
      const now = performance.now();
      const f0 = W.fadePolicy(win, skeletonBox.current, bounds, 0);
      overlapSince.current = f0.opacity < 1 ? (overlapSince.current ?? now) : null;
      const f = W.fadePolicy(win, skeletonBox.current, bounds, overlapSince.current ? now - overlapSince.current : 0);
      setFade(f);
      if (f.autoMinimize) { setWin((s) => W.minimize(s)); overlapSince.current = null; }
    }, 200);
    return () => clearInterval(id);
  }, [win, bounds, skeletonBox]);

  const drag = (e: RPE, resize = false) => {
    e.preventDefault();
    let lx = e.clientX, ly = e.clientY;
    const move = (m: PointerEvent) => {
      const dx = m.clientX - lx, dy = m.clientY - ly; lx = m.clientX; ly = m.clientY;
      setWin((s) => (resize ? W.resizeBy(s, dx, dy, bounds) : W.moveBy(s, dx, dy, bounds)));
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };

  const r = W.displayRect(win, bounds);
  if (!r) return (
    <button className="absolute left-3 top-3 flex items-center gap-2 rounded-xl border border-line bg-s1/90 px-3 py-1.5 text-sm backdrop-blur" onClick={() => setWin(W.show)}>
      <Eye size={14} aria-hidden /> {t("video.show")}
    </button>
  );
  const minimized = win.mode === "minimized";
  return (
    <section role="region" aria-label={t("video.title")} style={{ left: r.x, top: r.y, width: r.w, height: r.h, opacity: fade.opacity, pointerEvents: fade.clickThrough ? "none" : "auto" }}
      className="absolute flex flex-col overflow-hidden rounded-2xl border border-line bg-s1/90 shadow-2xl backdrop-blur transition-opacity">
      <header className="flex cursor-move select-none items-center gap-1 border-b border-line bg-s2 px-2 py-1" onPointerDown={(e) => drag(e)}>
        <Video size={14} className="text-accent2" aria-hidden />
        <span className="me-auto truncate text-xs font-semibold">{minimized ? cam : t("video.title")}</span>
        {!minimized && CAMS.map((c) => (
          <button key={c} aria-pressed={!mosaic && cam === c} onPointerDown={(e) => e.stopPropagation()} onClick={() => { setCam(c); setMosaic(false); }}
            className={`rounded px-1.5 text-xs ${!mosaic && cam === c ? "bg-accent text-bg" : "text-mute"}`}>{c.replace("cam", "")}</button>
        ))}
        {!minimized && <button title={t("video.mosaic")} aria-label={t("video.mosaic")} aria-pressed={mosaic} onPointerDown={(e) => e.stopPropagation()} onClick={() => setMosaic((m) => !m)}><Grid2x2 size={14} /></button>}
        <button title={win.pinned ? t("video.unpin") : t("video.pin")} aria-label={win.pinned ? t("video.unpin") : t("video.pin")} aria-pressed={win.pinned} onPointerDown={(e) => e.stopPropagation()} onClick={() => setWin(W.togglePin)}>{win.pinned ? <PinOff size={14} /> : <Pin size={14} />}</button>
        <button title={minimized ? t("video.restore") : t("video.minimize")} aria-label={minimized ? t("video.restore") : t("video.minimize")} onPointerDown={(e) => e.stopPropagation()} onClick={() => setWin(W.minimize)}><Minimize2 size={14} /></button>
        <button title={t("video.maximize")} aria-label={t("video.maximize")} onPointerDown={(e) => e.stopPropagation()} onClick={() => setWin(W.toggleMaximize)}><Maximize2 size={14} /></button>
        <button title={t("video.hide")} aria-label={t("video.hide")} onPointerDown={(e) => e.stopPropagation()} onClick={() => setWin(W.hide)}><EyeOff size={14} /></button>
      </header>
      {!minimized && (<>
        <div className={`min-h-0 flex-1 bg-black ${mosaic ? "grid grid-cols-2 grid-rows-2 gap-px" : ""}`}>
          {(mosaic ? CAMS : [cam]).map((c) => <CameraCanvas key={c} cam={c} className="h-full w-full object-contain" />)}
        </div>
        <footer className="flex flex-wrap gap-x-3 px-2 py-1 font-mono text-[11px] text-mute">
          <span>{status?.fps?.toFixed(0) ?? "–"} {t("video.fps")}</span>
          <span>{status?.width ?? "–"}×{status?.height ?? "–"}</span>
          <span>{t("video.latency")} {status?.latency?.toFixed(0) ?? "–"} ms</span>
          <span>{t("video.detection")} {status?.detection ? "✓" : "–"}</span>
          <span>{status?.state ?? "–"}</span>
          {status?.error && <span className="text-bad">{status.error}</span>}
        </footer>
        {win.mode === "normal" && <div role="separator" aria-label="resize" className="absolute bottom-0 end-0 h-4 w-4 cursor-se-resize" onPointerDown={(e) => drag(e, true)} />}
      </>)}
    </section>
  );
}
