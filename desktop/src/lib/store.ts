/** Petit store réactif (useSyncExternalStore) : pas de dépendance supplémentaire. Les messages WebSocket y arrivent déjà validés. */
import { useSyncExternalStore } from "react";
import type { Message } from "./protocol.ts";
import type { AccessState } from "../features/access/state.ts";
import type { MeasureRow } from "../features/measures/group.ts";
import { addNotice, markAllRead, type Notice } from "../features/notifications/log.ts";
import { OverlayBuffer } from "../features/video/overlay.ts";

export interface AppState {
  connected: boolean;
  decision: { state: AccessState; reason?: string | null; nearest?: string | null };
  measures: MeasureRow[];
  pose: { points: (number[] | null)[]; confidence: number[]; ns: number } | null;
  cameras: Record<string, { state: string; fps?: number | null; width?: number | null; height?: number | null; latency?: number | null; detection: boolean; error?: string | null; calibrated: boolean }>;
  sync: { ok: boolean; skew: number | null; reason?: string | null } | null;
  notices: Notice[];
}
const initial: AppState = { connected: false, decision: { state: "PENDING" }, measures: [], pose: null, cameras: {}, sync: null, notices: [] };

let state = initial;
const listeners = new Set<() => void>();
export const overlays = new OverlayBuffer(90);
const emit = () => listeners.forEach((l) => l());
export const setState = (patch: Partial<AppState>) => { state = { ...state, ...patch }; emit(); };

export const notify = (level: Notice["level"], code: string, message: string) =>
  setState({ notices: addNotice(state.notices, { at: new Date().toLocaleTimeString(), level, code, message }) });
export const markNoticesRead = () => setState({ notices: markAllRead(state.notices) });
export const clearNotices = () => setState({ notices: [] });

export function ingest(m: Message): void {
  switch (m.type) {
    case "decision": setState({ decision: { state: m.payload.state, reason: m.payload.reason, nearest: m.payload.nearest_profile } }); break;
    case "measures": setState({ measures: m.payload.rows.map((r) => ({ ...r, profile: r.profile ?? null, deviation: r.deviation ?? null })) }); break;
    case "pose3d": setState({ pose: { points: m.payload.points, confidence: m.payload.confidence, ns: m.payload.frame_ns } }); break;
    case "pose2d": overlays.push({ camId: m.payload.cam_id, frameId: m.payload.frame_id, points: m.payload.points as [number, number, number][] }); break;
    case "camera_status": setState({ cameras: { ...state.cameras, [m.payload.cam_id]: { state: m.payload.state, fps: m.payload.fps, width: m.payload.width,
      height: m.payload.height, latency: m.payload.latency_ms, detection: m.payload.detection, error: m.payload.last_error, calibrated: state.cameras[m.payload.cam_id]?.calibrated ?? false } } }); break;
    case "sync": setState({ sync: { ok: m.payload.ok, skew: m.payload.skew_ms, reason: m.payload.reason } }); break;
    case "notification": notify(m.payload.level, m.payload.code, m.payload.message); break;
    case "error": notify("error", m.payload.code, m.payload.message); break;
    default: break;
  }
}

export const getState = () => state;
export function useApp<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => select(state));
}
