/** Assistant de diagnostic : transforme l'état observé en constats classés, chacun relié à une fiche de dépannage (i18n assistant.fix.<id>). */
export type FixId = "backend" | "cameras" | "calibration" | "balance" | "sync" | "insufficient" | "integrity" | "error";
export interface Finding { fix: FixId; severity: "error" | "warning"; detail?: string }
export interface Observed {
  connected: boolean;
  decision: string;
  calibration?: { cameras: { id: string; calibrated: boolean }[]; balance: boolean } | null;
  sync?: { ok: boolean; reason?: string | null } | null;
  integrityProblems?: string[] | null;
  cameraErrors?: Record<string, string | null | undefined>;
}

export function diagnose(o: Observed): Finding[] {
  const f: Finding[] = [];
  if (!o.connected) f.push({ fix: "backend", severity: "error" });
  const unc = o.calibration?.cameras.filter((c) => !c.calibrated).map((c) => c.id) ?? [];
  if (o.calibration && (o.calibration.cameras.length === 0 || unc.length)) f.push({ fix: "calibration", severity: "warning", detail: unc.join(", ") });
  if (o.calibration && !o.calibration.balance) f.push({ fix: "balance", severity: "warning" });
  const camErr = Object.entries(o.cameraErrors ?? {}).filter(([, e]) => e).map(([id, e]) => `${id}: ${e}`);
  if (o.decision === "CAMERAS_UNAVAILABLE" || camErr.length) f.push({ fix: "cameras", severity: "error", detail: camErr.join(" · ") });
  if (o.sync && !o.sync.ok) f.push({ fix: "sync", severity: "warning", detail: o.sync.reason ?? undefined });
  if (o.decision === "INSUFFICIENT_DATA") f.push({ fix: "insufficient", severity: "warning" });
  if (o.decision === "ERROR" || o.decision === "SESSION_INTERRUPTED") f.push({ fix: "error", severity: "error" });
  if (o.integrityProblems && o.integrityProblems.length) f.push({ fix: "integrity", severity: "error", detail: o.integrityProblems.join(" · ") });
  return f;
}

/** Rapport copiable pour le support : aucune donnée biométrique ni secret. */
export function report(version: string, o: Observed, findings: Finding[]): string {
  return [`NexusStep ${version}`, `connecté: ${o.connected}`, `décision: ${o.decision}`,
    `caméras calibrées: ${o.calibration ? o.calibration.cameras.filter((c) => c.calibrated).length + "/" + o.calibration.cameras.length : "?"}`,
    `balance: ${o.calibration ? o.calibration.balance : "?"}`, `synchro: ${o.sync ? (o.sync.ok ? "ok" : "rejetée " + (o.sync.reason ?? "")) : "?"}`,
    `constats: ${findings.map((x) => x.fix).join(", ") || "aucun"}`].join("\n");
}
