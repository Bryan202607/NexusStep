/** Petites préférences d'affichage par poste (panneau replié, barre de vue repliée). Confort seulement : tout fonctionne sans stockage. */
export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void }

const browserStore = (): Store | undefined => {
  try { return (globalThis as { localStorage?: Store }).localStorage; } catch { return undefined; }  // l'accès peut lever (fenêtre privée, stockage bloqué)
};

export function readFlag(key: string, fallback: boolean, store: Store | undefined = browserStore()): boolean {
  try {
    const v = store?.getItem(key);
    return v === "1" ? true : v === "0" ? false : fallback;
  } catch { return fallback; }
}

export function writeFlag(key: string, value: boolean, store: Store | undefined = browserStore()): void {
  try { store?.setItem(key, value ? "1" : "0"); } catch { /* stockage indisponible : la préférence vaut pour cette session seulement */ }
}

export const PREF_PANEL = "ns.live.panel";      // panneau de droite (décision, commandes, mesures)
export const PREF_VIEWBAR = "ns.live.viewbar";  // barre des vues 3D
