/** Vues façon Blender. Repère monde : Z vers le haut, mètres. La caméra regarde toujours la cible. */
export type Vec3 = [number, number, number];
export type ViewId = "front" | "side" | "back" | "left" | "top" | "bottom" | "perspective" | "orthographic";
export interface ViewPose { position: Vec3; up: Vec3; orthographic: boolean }

export const VIEW_IDS: ViewId[] = ["front", "side", "back", "left", "top", "bottom", "perspective", "orthographic"];
/** Vues sur un axe (les deux autres sont la vue d'ensemble et son mode orthographique). */
export const AXIS_VIEWS: ViewId[] = ["front", "back", "side", "left", "top", "bottom"];

export function viewPose(id: ViewId, target: Vec3, distance: number): ViewPose {
  const [x, y, z] = target;
  const d = distance;
  switch (id) {
    case "front": return { position: [x, y - d, z], up: [0, 0, 1], orthographic: false };
    case "back": return { position: [x, y + d, z], up: [0, 0, 1], orthographic: false };
    case "left": return { position: [x - d, y, z], up: [0, 0, 1], orthographic: false };
    case "bottom": return { position: [x, y, z - d], up: [0, 1, 0], orthographic: false };
    case "side": return { position: [x + d, y, z], up: [0, 0, 1], orthographic: false };
    case "top": return { position: [x, y, z + d], up: [0, 1, 0], orthographic: false }; // up = Y : évite l'indétermination au zénith
    case "orthographic": return { position: [x + 0.7 * d, y - 0.7 * d, z + 0.45 * d], up: [0, 0, 1], orthographic: true };
    default: return { position: [x + 0.7 * d, y - 0.7 * d, z + 0.45 * d], up: [0, 0, 1], orthographic: false };
  }
}

/** Distance à laquelle une boîte englobante de rayon r tient dans le champ vertical fov (degrés). */
export const fitDistance = (radius: number, fovDeg: number, aspect = 1): number => {
  const v = (fovDeg * Math.PI) / 180 / 2;
  const h = Math.atan(Math.tan(v) * aspect);
  return (radius * 1.2) / Math.sin(Math.min(v, h));
};

/** Cadrage automatique d'une scène : centre et rayon des points valides (repli : zone de marche par défaut). */
export function sceneBounds(points: (Vec3 | null)[]): { center: Vec3; radius: number } {
  const p = points.filter((q): q is Vec3 => q !== null);
  if (!p.length) return { center: [0, 0, 0.9], radius: 2.5 };
  const lo = [0, 1, 2].map((i) => Math.min(...p.map((q) => q[i])));
  const hi = [0, 1, 2].map((i) => Math.max(...p.map((q) => q[i])));
  const c = lo.map((v, i) => (v + hi[i]) / 2) as Vec3;
  return { center: c, radius: Math.max(0.8, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2) };
}

/** Vue opposée (Ctrl + touche du pavé numérique dans Blender). */
export const opposite = (id: ViewId): ViewId => ({ front: "back", back: "front", side: "left", left: "side", top: "bottom", bottom: "top" } as Partial<Record<ViewId, ViewId>>)[id] ?? id;

/** Rotation autour de la cible (Z haut) : azimut libre, élévation limitée à ±89° pour ne jamais passer par le zénith. */
export function orbitStep(position: Vec3, target: Vec3, dAzDeg: number, dElDeg: number): Vec3 {
  const rx = position[0] - target[0], ry = position[1] - target[1], rz = position[2] - target[2];
  const r = Math.hypot(rx, ry, rz) || 1;
  const az = Math.atan2(ry, rx) + (dAzDeg * Math.PI) / 180;
  const lim = (89 * Math.PI) / 180;
  const el = Math.max(-lim, Math.min(lim, Math.asin(rz / r) + (dElDeg * Math.PI) / 180));
  return [target[0] + r * Math.cos(el) * Math.cos(az), target[1] + r * Math.cos(el) * Math.sin(az), target[2] + r * Math.sin(el)];
}

/** Vue « depuis une caméra calibrée » (pavé 0) : on regarde dans l'axe optique ; jamais pour une caméra non calibrée. */
export function cameraView(cam: { center: Vec3; forward: Vec3; calibrated: boolean }, reach = 3): { position: Vec3; target: Vec3; up: Vec3 } | null {
  if (!cam.calibrated) return null;
  const n = Math.hypot(...cam.forward) || 1;
  const t = cam.center.map((c, i) => c + (cam.forward[i]! / n) * reach) as Vec3;
  return { position: cam.center, target: t, up: [0, 0, 1] };
}

export type NavAction =
  | { type: "view"; id: ViewId }
  | { type: "ortho" } | { type: "frame" } | { type: "home" } | { type: "camera" }
  | { type: "orbit"; az: number; el: number } | { type: "zoom"; factor: number };

const STEP = 15;
/** Raccourcis façon Blender. `code` = KeyboardEvent.code ; les chiffres de la rangée du haut servent de repli sans pavé numérique. */
export function navKey(code: string, ctrl = false): NavAction | null {
  const k = code.replace(/^Numpad|^Digit/, "");
  const axis = (id: ViewId): NavAction => ({ type: "view", id: ctrl ? opposite(id) : id });
  switch (k) {
    case "1": return axis("front");
    case "3": return axis("side");
    case "7": return axis("top");
    case "5": return { type: "ortho" };
    case "0": return { type: "camera" };
    case "4": return { type: "orbit", az: -STEP, el: 0 };
    case "6": return { type: "orbit", az: STEP, el: 0 };
    case "8": return { type: "orbit", az: 0, el: STEP };
    case "2": return { type: "orbit", az: 0, el: -STEP };
    case "Decimal": case "Period": return { type: "frame" };
    case "Add": case "Equal": return { type: "zoom", factor: 0.85 };
    case "Subtract": case "Minus": return { type: "zoom", factor: 1 / 0.85 };
    case "Home": return { type: "home" };
    default: return null;
  }
}
