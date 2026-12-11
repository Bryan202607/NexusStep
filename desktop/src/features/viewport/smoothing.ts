/** Lissage temporel de la brindille (filtre « 1 euro ») et gestion des pertes d'articulation :
 *  maintien de la dernière position (HOLD_MS), puis fondu (FADE_MS), puis disparition. */
import type { Vec3 } from "./views.ts";

/** Compromis mesuré (tests) : bruit de ±2,5 cm sur une articulation lente -> erreur −20 % ; les articulations rapides
 *  (chevilles) gardent un léger retard : le lissage sert l'affichage, jamais les mesures biométriques (calculées côté serveur). */
export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private t = 0;
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;
  constructor(minCutoff = 1.5, beta = 2.0, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }
  private static alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  filter(v: number, tSec: number): number {
    if (this.x === null) { this.x = v; this.t = tSec; return v; }
    const dt = Math.max(1e-3, tSec - this.t);
    this.t = tSec;
    const rawD = (v - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (rawD - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (v - this.x);
    return this.x;
  }
  reset(): void { this.x = null; this.dx = 0; }
}

export const HOLD_MS = 250;
export const FADE_MS = 400;
export const MIN_CONFIDENCE = 0.3;

export interface SmoothedJoint { p: Vec3 | null; alpha: number }

export class JointSmoother {
  private filters: OneEuro[][];
  private last: (Vec3 | null)[];
  private lastSeenMs: number[];
  constructor(n = 17) {
    this.filters = Array.from({ length: n }, () => [new OneEuro(), new OneEuro(), new OneEuro()]);
    this.last = Array(n).fill(null);
    this.lastSeenMs = Array(n).fill(-Infinity);
  }
  update(points: (Vec3 | null)[], confidence: number[], nowMs: number): SmoothedJoint[] {
    return points.map((raw, i) => {
      const seen = raw !== null && confidence[i] >= MIN_CONFIDENCE && raw.every(Number.isFinite);
      if (seen) {
        const t = nowMs / 1000;
        const p = raw!.map((v, k) => this.filters[i][k].filter(v, t)) as Vec3;
        this.last[i] = p;
        this.lastSeenMs[i] = nowMs;
        return { p, alpha: Math.min(1, 0.35 + 0.65 * confidence[i]) };
      }
      const lost = nowMs - this.lastSeenMs[i];
      if (this.last[i] === null || lost > HOLD_MS + FADE_MS) {
        this.filters[i].forEach((f) => f.reset()); // reprise propre quand l'articulation revient
        return { p: null, alpha: 0 };
      }
      return { p: this.last[i], alpha: lost <= HOLD_MS ? 0.6 : 0.6 * (1 - (lost - HOLD_MS) / FADE_MS) };
    });
  }
}
