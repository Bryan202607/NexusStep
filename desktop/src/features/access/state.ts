export type AccessState = "ACCESS_GRANTED" | "ACCESS_DENIED" | "PENDING" | "ANALYSING" | "CAMERAS_UNAVAILABLE"
  | "CALIBRATION_REQUIRED" | "INSUFFICIENT_DATA" | "ERROR" | "SESSION_INTERRUPTED";
export type Tone = "ok" | "bad" | "warn" | "neutral" | "info";
export interface AccessView { labelKey: string; tone: Tone; icon: "check" | "x" | "alert" | "clock" | "loader" | "camera-off" | "ruler" | "pause"; }

const TABLE: Record<AccessState, AccessView> = {
  ACCESS_GRANTED: { labelKey: "access.granted", tone: "ok", icon: "check" },
  ACCESS_DENIED: { labelKey: "access.denied", tone: "bad", icon: "x" },
  PENDING: { labelKey: "access.pending", tone: "neutral", icon: "clock" },
  ANALYSING: { labelKey: "access.analysing", tone: "info", icon: "loader" },
  CAMERAS_UNAVAILABLE: { labelKey: "access.camerasUnavailable", tone: "warn", icon: "camera-off" },
  CALIBRATION_REQUIRED: { labelKey: "access.calibrationRequired", tone: "warn", icon: "ruler" },
  INSUFFICIENT_DATA: { labelKey: "access.insufficientData", tone: "warn", icon: "alert" },
  ERROR: { labelKey: "access.error", tone: "bad", icon: "alert" },
  SESSION_INTERRUPTED: { labelKey: "access.sessionInterrupted", tone: "warn", icon: "pause" },
};
export const describeAccess = (s: AccessState): AccessView => TABLE[s];
/** Seul ACCESS_GRANTED ouvre l'accès : tout autre état, y compris inconnu, est un refus (refus par défaut). */
export const opensAccess = (s: string): boolean => s === "ACCESS_GRANTED";
