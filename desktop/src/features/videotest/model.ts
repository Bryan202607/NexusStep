/** Test vidéo : logique pure (sans React) du formulaire « un fichier par caméra ». */
export const VIDEO_EXTENSIONS = [".mp4", ".avi", ".mov", ".mkv", ".m4v", ".webm"] as const;
export const MIN_VIDEOS = 2;

/** Nettoie un chemin collé depuis l'explorateur : espaces et guillemets autour retirés. */
export const cleanPath = (raw: string): string => raw.trim().replace(/^["'](.*)["']$/, "$1").trim();

export const hasVideoExtension = (path: string): boolean => {
  const p = cleanPath(path).toLowerCase();
  return VIDEO_EXTENSIONS.some((e) => p.endsWith(e));
};

/** Fichiers saisis → dictionnaire {caméra: chemin} sans les champs vides. */
export const filled = (files: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(files).map(([k, v]) => [k, cleanPath(v)]).filter(([, v]) => v !== ""));

export type FormIssue = "few" | "format" | null;

export function formIssue(files: Record<string, string>): FormIssue {
  const f = filled(files);
  if (Object.keys(f).length < MIN_VIDEOS) return "few";
  if (Object.values(f).some((p) => !hasVideoExtension(p))) return "format";
  return null;
}

export interface Probe { name: string; width: number; height: number; fps: number; frames: number; seconds: number }
export const describeProbe = (p: Probe): string => `${p.width}×${p.height} · ${p.fps.toFixed(0)} i/s · ${Math.floor(p.seconds / 60)}:${String(Math.round(p.seconds % 60)).padStart(2, "0")}`;
