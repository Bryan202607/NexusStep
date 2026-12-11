/** Contrat WebSocket : miroir Zod de nexusstep/api/schemas/messages.py. Source : protocol.schema.json (généré par
 *  `python -m nexusstep.api.schemas.export`, vérifié par pytest). Tout message invalide ou de version inconnue est ignoré. */
import { z } from "zod";

export const PROTOCOL_VERSION = 1;
const N = 17;
const nullableNum = z.number().nullable();

export const Pose3D = z.object({ points: z.array(z.array(nullableNum).length(3)).length(N), confidence: z.array(z.number()).length(N),
  reproj_px: z.array(nullableNum).length(N), frame_ns: z.number().int() }).strict();
export const Pose2D = z.object({ cam_id: z.string(), frame_id: z.number().int(), points: z.array(z.array(z.number()).length(3)).length(N) }).strict();
export const MeasureRow = z.object({ name: z.string(), category: z.string(), raw: z.number(), corrected: z.number(), profile: nullableNum.optional(),
  deviation: nullableNum.optional(), unit: z.enum(["mm", "steps/s", "deg"]) }).strict();
export const Measures = z.object({ rows: z.array(MeasureRow) }).strict();
export const AccessState = z.enum(["ACCESS_GRANTED", "ACCESS_DENIED", "PENDING", "ANALYSING", "CAMERAS_UNAVAILABLE", "CALIBRATION_REQUIRED",
  "INSUFFICIENT_DATA", "ERROR", "SESSION_INTERRUPTED"]);
export const Decision = z.object({ state: AccessState, reason: z.string().nullish(), nearest_profile: z.string().nullish(),
  signature_key: z.string().nullish() }).strict();
export const CamSync = z.object({ cam_id: z.string(), frames: z.number(), lost: z.number(), latency_ms_p50: nullableNum, latency_ms_p95: nullableNum,
  drift_ppm: nullableNum, offset_ms: nullableNum }).strict();
export const Sync = z.object({ tolerance_ms: z.number(), skew_ms: nullableNum, ok: z.boolean(), reason: z.string().nullish(), cameras: z.array(CamSync) }).strict();
export const CameraStatus = z.object({ cam_id: z.string(), state: z.enum(["ok", "degraded", "lost", "reconnecting", "disabled"]), fps: nullableNum.optional(),
  width: nullableNum.optional(), height: nullableNum.optional(), latency_ms: nullableNum.optional(), detection: z.boolean(), last_error: z.string().nullish() }).strict();
export const Notification = z.object({ level: z.enum(["info", "warning", "error"]), code: z.string(), message: z.string() }).strict();
export const ErrorMsg = z.object({ code: z.string(), message: z.string() }).strict();

const base = { v: z.literal(PROTOCOL_VERSION), ts: z.number(), wall: z.string(), session_id: z.string().nullable() };
export const Envelope = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("pose3d"), payload: Pose3D }), z.object({ ...base, type: z.literal("pose2d"), payload: Pose2D }),
  z.object({ ...base, type: z.literal("measures"), payload: Measures }), z.object({ ...base, type: z.literal("decision"), payload: Decision }),
  z.object({ ...base, type: z.literal("sync"), payload: Sync }), z.object({ ...base, type: z.literal("camera_status"), payload: CameraStatus }),
  z.object({ ...base, type: z.literal("notification"), payload: Notification }), z.object({ ...base, type: z.literal("error"), payload: ErrorMsg }),
]);
export type Message = z.infer<typeof Envelope>;

export function parseMessage(raw: string): Message | null {
  try {
    const r = Envelope.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch { return null; }
}

export { parseVideoFrame } from "../features/video/frame.ts";
