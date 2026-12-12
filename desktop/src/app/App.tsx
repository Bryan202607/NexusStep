import { useEffect, useState } from "react";
import { Dashboard } from "./Dashboard.tsx";
import { Shell } from "./Shell.tsx";
import { Login, type Session } from "../features/auth/Login.tsx";
import { getCalibration, logout } from "../lib/client.ts";
import { toCameraPoses } from "../features/viewport/cameraPose.ts";
import type { CameraPose } from "../features/viewport/cameraPose.ts";

/** Connexion -> accueil. Le jeton de session vit en mémoire (client.ts) : fermer l'application déconnecte. */
export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [cameras, setCameras] = useState<CameraPose[] | undefined>(undefined);
  useEffect(() => {
    if (!session) return;
    // Mode Groupé : la calibration vit sur la machine 3, la liste locale est vide -> caméras « non calibrées ».
    getCalibration().then((r) => setCameras(r.cameras.length ? toCameraPoses(r.cameras) : undefined)).catch(() => setCameras(undefined));
  }, [session]);
  const leave = () => { void logout().catch(() => undefined).finally(() => setSession(null)); };
  return session ? <Shell session={session} live={<Dashboard cameras={cameras} />} onLogout={leave} /> : <Login onReady={setSession} />;
}
