/** Fenêtre vidéo flottante (zone rouge) : déplaçable, redimensionnable, réduite, agrandie, épinglée, masquée.
 *  Logique pure (sans React) : testée par desktop/tests. La fenêtre ne masque jamais durablement la brindille. */
export interface Rect { x: number; y: number; w: number; h: number }
export type WinMode = "normal" | "minimized" | "maximized" | "hidden";
export interface WinState { rect: Rect; mode: WinMode; pinned: boolean }

export const MIN_SIZE = { w: 280, h: 190 };
export const CHIP_SIZE = { w: 190, h: 34 };
export const MARGIN = 12;
export const AUTO_MINIMIZE_MS = 8000;
export const OVERLAP_THRESHOLD = 0.05; // part de la brindille couverte au-delà de laquelle la fenêtre s'efface
export const FADED_OPACITY = 0.3;

export const initialWindow = (): WinState => ({ rect: { x: MARGIN, y: MARGIN, w: 360, h: 250 }, mode: "normal", pinned: false });

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

export function clampRect(r: Rect, bounds: Rect): Rect {
  const w = clamp(r.w, MIN_SIZE.w, bounds.w - 2 * MARGIN);
  const h = clamp(r.h, MIN_SIZE.h, bounds.h - 2 * MARGIN);
  return { x: clamp(r.x, MARGIN, bounds.w - w - MARGIN), y: clamp(r.y, MARGIN, bounds.h - h - MARGIN), w, h };
}

export const moveBy = (s: WinState, dx: number, dy: number, bounds: Rect): WinState =>
  s.mode === "normal" || s.mode === "minimized"
    ? { ...s, rect: s.mode === "minimized" ? { ...s.rect, x: clamp(s.rect.x + dx, MARGIN, bounds.w - CHIP_SIZE.w - MARGIN), y: clamp(s.rect.y + dy, MARGIN, bounds.h - CHIP_SIZE.h - MARGIN) }
        : clampRect({ ...s.rect, x: s.rect.x + dx, y: s.rect.y + dy }, bounds) }
    : s;

/** Poignée en bas à droite : l'angle haut-gauche reste fixe. */
export const resizeBy = (s: WinState, dw: number, dh: number, bounds: Rect): WinState =>
  s.mode === "normal" ? { ...s, rect: clampRect({ ...s.rect, w: s.rect.w + dw, h: s.rect.h + dh }, bounds) } : s;

export const minimize = (s: WinState): WinState => ({ ...s, mode: s.mode === "minimized" ? "normal" : "minimized" });
export const toggleMaximize = (s: WinState): WinState => ({ ...s, mode: s.mode === "maximized" ? "normal" : "maximized" });
export const hide = (s: WinState): WinState => ({ ...s, mode: "hidden" });
export const show = (s: WinState): WinState => ({ ...s, mode: s.mode === "hidden" ? "normal" : s.mode });
export const togglePin = (s: WinState): WinState => ({ ...s, pinned: !s.pinned });

/** Rectangle réellement affiché (null si masquée : seul l'onglet de rappel reste visible). */
export function displayRect(s: WinState, bounds: Rect): Rect | null {
  switch (s.mode) {
    case "hidden": return null;
    case "minimized": return { x: s.rect.x, y: s.rect.y, ...CHIP_SIZE };
    case "maximized": return { x: MARGIN, y: MARGIN, w: bounds.w - 2 * MARGIN, h: bounds.h - 2 * MARGIN };
    default: return s.rect;
  }
}

export function overlapRatio(win: Rect, bbox: Rect | null): number {
  if (!bbox || bbox.w <= 0 || bbox.h <= 0) return 0;
  const w = Math.min(win.x + win.w, bbox.x + bbox.w) - Math.max(win.x, bbox.x);
  const h = Math.min(win.y + win.h, bbox.y + bbox.h) - Math.max(win.y, bbox.y);
  return w > 0 && h > 0 ? (w * h) / (bbox.w * bbox.h) : 0;
}

export interface Fade { opacity: number; clickThrough: boolean; autoMinimize: boolean }

/** Une fenêtre non épinglée qui recouvre la brindille devient translucide, puis se réduit après AUTO_MINIMIZE_MS.
 *  Épinglée, maximisée ou réduite : jamais modifiée automatiquement. */
export function fadePolicy(s: WinState, skeletonBox: Rect | null, bounds: Rect, overlapMs: number): Fade {
  const shown = displayRect(s, bounds);
  const none: Fade = { opacity: 1, clickThrough: false, autoMinimize: false };
  if (!shown || s.pinned || s.mode !== "normal") return none;
  if (overlapRatio(shown, skeletonBox) < OVERLAP_THRESHOLD) return none;
  return { opacity: FADED_OPACITY, clickThrough: true, autoMinimize: overlapMs >= AUTO_MINIMIZE_MS };
}

export const maximizeFor = (s: WinState): WinState => ({ ...s, mode: "maximized" });
