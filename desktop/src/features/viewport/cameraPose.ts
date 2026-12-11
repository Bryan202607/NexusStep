import type { Vec3 } from "./views.ts";

export interface CameraPose { id: string; center: Vec3; forward: Vec3; fovDeg: number; aspect: number; calibrated: boolean }
/** Réponse de GET /api/v1/calibration. Une caméra sans calibration complète n'a ni position ni champ de vision. */
export interface CalibrationCam { id: string; calibrated: boolean; center?: number[]; forward?: number[]; fov_deg?: number; aspect?: number }

const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

/** Jamais de pose inventée : toute donnée manquante ou invalide donne une caméra « non calibrée » (affichée comme telle). */
export function toCameraPoses(cams: CalibrationCam[]): CameraPose[] {
  return cams.map((c) => {
    const ok = c.calibrated && isVec3(c.center) && isVec3(c.forward) && Number.isFinite(c.fov_deg) && Number.isFinite(c.aspect);
    return ok
      ? { id: c.id, center: c.center as Vec3, forward: c.forward as Vec3, fovDeg: c.fov_deg!, aspect: c.aspect!, calibrated: true }
      : { id: c.id, center: [0, 0, 0], forward: [0, 1, 0], fovDeg: 60, aspect: 16 / 9, calibrated: false };
  });
}
