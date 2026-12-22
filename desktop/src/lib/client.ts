/** Client REST + WebSocket. Le jeton local est fourni par l'application de bureau (Tauri) : jamais stocké, jamais en dur. */
import { parseMessage } from "./protocol.ts";
import { parseVideoFrame } from "../features/video/frame.ts";
import { ingest, setState } from "./store.ts";

export interface Endpoint { base: string; token: string }
let ep: Endpoint | null = null;
let session = "";
export const configure = (e: Endpoint) => { ep = e; };

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!ep) throw new Error("API non configurée");
  const r = await fetch(`${ep.base}/api/v1${path}`, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${ep.token}`,
    "X-Session": session, ...(init.headers ?? {}) } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({ detail: r.statusText }))).detail);
  return r.json() as Promise<T>;
}

export async function login(username: string, password: string) {
  const r = await api<{ token: string; role: string; must_change: boolean; official: boolean; admin: boolean; mode: string }>("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) });
  session = r.token;
  return r;
}
export async function logout(): Promise<void> {
  try { await api<{ ok: boolean }>("/auth/logout", { method: "POST" }); } finally { session = ""; }
}
export const changePassword = (oldPw: string, next: string) => api<{ ok: boolean }>("/auth/password", { method: "POST", body: JSON.stringify({ old: oldPw, new: next }) });
export const getCalibration = () => api<{ cameras: import("../features/viewport/cameraPose.ts").CalibrationCam[]; balance: boolean; remote?: boolean }>("/calibration");
export const prepareUpdate = (toVersion: string) => api<{ backup: string }>("/system/prepare-update", { method: "POST", body: JSON.stringify({ to_version: toVersion }) });
/** `auto` (simulation seulement) : false = banc d'essai piloté scénario par scénario, true = défilement automatique. */
export const startRun = (simulate: boolean, auto = true, videos?: Record<string, string>) => api<{ kind: string }>("/sessions", { method: "POST", body: JSON.stringify({ simulate, auto, ...(videos ? { videos } : {}) }) });
export interface VideoProbe { path: string; name: string; width: number; height: number; fps: number; frames: number; seconds: number }
export const probeVideo = (path: string) => api<VideoProbe>("/video/probe", { method: "POST", body: JSON.stringify({ path }) });

export type SimState =
  | { active: false }
  | { active: true; auto: boolean; noise_px: number; speed: number; queued: number; busy: boolean;
      history: import("../features/simulation/model.ts").SimEntry[]; scenarios: import("../features/simulation/model.ts").SimScenario[] };
export const getSimulation = () => api<SimState>("/simulation");
export const simPass = (scenario: string) => api<{ queued: number }>("/simulation/pass", { method: "POST", body: JSON.stringify({ scenario }) });
export const simSettings = (patch: { auto?: boolean; noise_px?: number; speed?: number }) =>
  api<SimState>("/simulation/settings", { method: "PUT", body: JSON.stringify(patch) });
export const stopRun = () => api<{ ok: boolean }>("/sessions/stop", { method: "POST" });

export interface ProfileRow { user_id: string; active: boolean }
export const getProfiles = () => api<ProfileRow[]>("/profiles");
export const setProfileActive = (id: string, active: boolean) => api<{ ok: boolean }>(`/profiles/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ active }) });
export const deleteProfile = (id: string) => api<{ ok: boolean }>(`/profiles/${encodeURIComponent(id)}`, { method: "DELETE" });
export const getHistory = (limit = 200) => api<import("../features/history/filter.ts").HistoryRow[]>(`/history?limit=${limit}`);
type EnrolState = import("../features/enrol/steps.ts").EnrolState;
type ReviewRow = import("../features/enrol/steps.ts").ReviewRow;
export const enrolStart = (simulate: boolean) => api<EnrolState>("/enrol", { method: "POST", body: JSON.stringify({ simulate }) });
export const enrolConsent = (userId: string, noticeVersion: string) => api<EnrolState>("/enrol/consent", { method: "POST", body: JSON.stringify({ accepted: true, user_id: userId, notice_version: noticeVersion }) });
export const enrolIdentity = (userId: string) => api<EnrolState>("/enrol/identity", { method: "POST", body: JSON.stringify({ user_id: userId }) });
export const enrolStep = (action: "prerequisites" | "instructions" | "walk" | "commit") => api<EnrolState>(`/enrol/${action}`, { method: "POST" });
export const enrolReview = () => api<EnrolState & { rows: ReviewRow[]; unstable: string[] }>("/enrol/review", { method: "POST" });
export const enrolCancel = () => api<{ ok: boolean }>("/enrol", { method: "DELETE" });

export interface Account { username: string; role: string; active: boolean; keys: boolean }
export const getAccounts = () => api<Account[]>("/admin/accounts");
export const createAccount = (username: string, password: string, role: string) => api<{ ok: boolean }>("/admin/accounts", { method: "POST", body: JSON.stringify({ username, password, role }) });
export const revokeAccount = (u: string) => api<{ ok: boolean }>(`/admin/accounts/${encodeURIComponent(u)}`, { method: "DELETE" });
export const setCredentials = (u: string, newUsername: string | null, newPassword: string | null) => api<{ ok: boolean }>(`/admin/accounts/${encodeURIComponent(u)}`, { method: "PATCH", body: JSON.stringify({ new_username: newUsername, new_password: newPassword }) });
export const getAudit = (limit = 200) => api<{ seq: number; ts: string; actor: string; action: string; detail: string }[]>(`/admin/audit?limit=${limit}`);
export const getIntegrity = () => api<{ ok: boolean; problems: string[] }>("/admin/integrity");
export const getRules = () => api<{ k: number }>("/settings/rules");
export const setRules = (k: number) => api<{ ok: boolean }>("/settings/rules", { method: "PUT", body: JSON.stringify({ k }) });
export const getVersion = () => api<{ app: string; schema_protocol: number; db_schema: number }>("/system/version");

/** Mode de fonctionnement (Individuel / Groupé) : réglé avant la connexion, refusé tant qu'une session est ouverte. */
export interface GroupInfo { certs: string; db_host: string; db_port: number; certs_missing?: string[] }
export interface PkiStatus { dir: string; ca: boolean; roles: Record<string, boolean>; folders: Record<string, string>; any: boolean; complete: boolean }
export interface PkiResult { dir: string; ca: string; certs: string; ips: Record<string, string>; folders: Record<string, string>; days: number }
export interface SetupState { mode: "individual" | "group"; editable: boolean; locked: boolean; group: GroupInfo | null; pki: PkiStatus }
export const getSetup = () => api<SetupState>("/setup");
export const putSetup = (mode: "individual" | "group", group: { certs: string; db_host: string; db_port: number } | null) =>
  api<SetupState>("/setup", { method: "PUT", body: JSON.stringify({ mode, group }) });
export const testGroup = (g: { certs: string; db_host: string; db_port: number }) =>
  api<{ up: boolean; ms: number | null; error: string | null; missing: string[] }>("/setup/test", { method: "POST", body: JSON.stringify(g) });
/** Crée l'autorité et les certificats des quatre machines (refusé s'ils existent déjà : rien n'est écrasé, aucune clé ne revient à l'interface). */
export const generatePki = (ips: Record<string, string>) => api<PkiResult>("/setup/pki", { method: "POST", body: JSON.stringify({ ips }) });
export type Machines = Record<string, { host: string; port: number }>;
export const getCluster = () => api<{ machines: Machines | null }>("/admin/cluster");
export const setCluster = (machines: Machines) => api<{ ok: boolean }>("/admin/cluster", { method: "PUT", body: JSON.stringify({ machines }) });
export interface MachineState { role: string; host: string; port: number; up: boolean; ms: number | null; error: string | null }
export const getNetwork = () => api<{ mode: string; machines: MachineState[]; declared: boolean }>("/network");

/** Reconnexion exponentielle (1 s -> 8 s). Un message invalide est ignoré, jamais interprété. */
export function connectEvents(): () => void {
  let ws: WebSocket | null = null, delay = 1000, stop = false;
  const open = () => {
    if (!ep || stop) return;
    ws = new WebSocket(`${ep.base.replace("http", "ws")}/ws/events?token=${encodeURIComponent(ep.token)}`);
    ws.onopen = () => { delay = 1000; setState({ connected: true }); };
    ws.onmessage = (e) => { const m = typeof e.data === "string" ? parseMessage(e.data) : null; if (m) ingest(m); };
    ws.onclose = () => { setState({ connected: false }); if (!stop) setTimeout(open, delay = Math.min(delay * 2, 8000)); };
  };
  open();
  return () => { stop = true; ws?.close(); };
}

/** Flux vidéo binaire d'une caméra : chaque trame est rendue avec son frame_id pour l'overlay synchronisé. */
export function connectVideo(cam: string, onFrame: (f: NonNullable<ReturnType<typeof parseVideoFrame>>) => void): () => void {
  if (!ep) return () => {};
  const ws = new WebSocket(`${ep.base.replace("http", "ws")}/ws/video/${encodeURIComponent(cam)}?token=${encodeURIComponent(ep.token)}`);
  ws.binaryType = "arraybuffer";
  ws.onmessage = (e) => { const f = e.data instanceof ArrayBuffer ? parseVideoFrame(e.data) : null; if (f) onFrame(f); };
  return () => ws.close();
}
