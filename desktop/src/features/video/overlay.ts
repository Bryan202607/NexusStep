/** Overlay pose 2D synchronisé : une pose n'est dessinée que sur la trame vidéo portant le même frame_id. */
export interface Pose2D { camId: string; frameId: number; points: [number, number, number][] }

export class OverlayBuffer {
  private byCam = new Map<string, Pose2D[]>();
  private capacity: number;
  constructor(capacity = 90) {
    this.capacity = capacity;
  }
  push(p: Pose2D): void {
    const list = this.byCam.get(p.camId) ?? [];
    list.push(p);
    if (list.length > this.capacity) list.shift();
    this.byCam.set(p.camId, list);
  }
  /** Pose exacte de la trame, sinon null : jamais une pose d'une autre image (pas de décalage visible). */
  get(camId: string, frameId: number): Pose2D | null {
    return this.byCam.get(camId)?.find((p) => p.frameId === frameId) ?? null;
  }
}

/** Coordonnées de l'image d'origine -> image affichée (la vidéo est réduite avant envoi). */
export const scalePoints = (pts: [number, number, number][], src: { w: number; h: number }, dst: { w: number; h: number }) =>
  pts.map(([x, y, s]) => [(x * dst.w) / src.w, (y * dst.h) / src.h, s] as [number, number, number]);
