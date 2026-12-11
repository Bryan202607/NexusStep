import { useEffect, useState } from "react";
import { Dashboard } from "./Dashboard.tsx";
import { Shell } from "./Shell.tsx";
import { Login, type Session } from "../features/auth/Login.tsx";
import { getCalibration } from "../lib/client.ts";
import { toCameraPoses } from "../features/viewport/cameraPose.ts";
import type { CameraPose } from "../features/viewport/cameraPose.ts";

/** Connexion -> tableau de bord. Le jeton de session vit en mémoire (client.ts) : fermer l'application déconnecte. */
export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [cameras, setCameras] = useState<CameraPose[] | undefined>(undefined);
  useEffect(() => {
    if (!session) return;
    getCalibration().then((r) => setCameras(toCameraPoses(r.cameras))).catch(() => setCameras(undefined)); // erreur : caméras « non calibrées »
  }, [session]);
  return session ? <Shell session={session} live={<Dashboard cameras={cameras} />} /> : <Login onReady={setSession} />;
}
