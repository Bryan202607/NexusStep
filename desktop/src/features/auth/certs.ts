/** Logique pure de l'assistant « certificats du groupe » (testée sous Node, sans React). */
export const ROLES = ["db", "fusion", "skeleton", "orchestrator"] as const;
export type Role = (typeof ROLES)[number];
export type Ips = Record<Role, string>;

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function parseIpv4(text: string): number[] | null {
  const m = IPV4.exec(text.trim());
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n >= 0 && n <= 255) ? parts : null;
}

/** Propose les quatre adresses à partir de celle de la machine 1 : mêmes trois premiers nombres, dernier nombre +1, +2, +3. */
export function suggestIps(host: string): Ips {
  const p = parseIpv4(host);
  const at = (k: number) => (p && p[3] + k <= 254 ? `${p[0]}.${p[1]}.${p[2]}.${p[3] + k}` : "");
  return { db: p ? host.trim() : "", fusion: at(1), skeleton: at(2), orchestrator: at(3) };
}

/** Rôles dont l'adresse est absente ou invalide (IPv4 ; le serveur accepte aussi IPv6 mais l'assistant reste simple). */
export function badRoles(ips: Ips): Role[] {
  return ROLES.filter((r) => parseIpv4(ips[r]) === null || ips[r].trim() === "0.0.0.0");
}

/** Doublons d'adresse (deux machines ne peuvent pas partager la même adresse, sauf essai sur un seul poste : simple avertissement). */
export function duplicateIps(ips: Ips): boolean {
  const used = ROLES.map((r) => ips[r].trim()).filter(Boolean);
  return new Set(used).size !== used.length;
}

/** Dossier de chaque machine à copier : tout sauf l'orchestrateur (ce poste) et jamais « ca » (clé de l'autorité). */
export function copyPlan(): { role: Role; machine: number }[] {
  return ROLES.filter((r) => r !== "orchestrator").map((r) => ({ role: r, machine: ROLES.indexOf(r) + 1 }));
}

/** Message de refus du serveur quand des fichiers de certificats manquent (texte stable côté Python, voir tests/test_group_setup.py). */
export const MISSING_PREFIX = "Certificats manquants";
export const isMissingCertsMessage = (m: string): boolean => m.startsWith(MISSING_PREFIX);

export interface CertsContext {
  certs: string;                                                   // champ saisi
  applyFailedMissing: boolean;                                     // « Enregistrer le mode » a été refusé pour certificats manquants
  probeMissing?: string[];                                         // résultat du dernier test (liste structurée)
  savedCerts?: string; savedMissing?: string[];                    // réglage déjà enregistré
  pki?: { roles: Record<string, boolean>; folders: Record<string, string> };
}

/** Les certificats du dossier indiqué manquent-ils ? Plusieurs signaux, du plus précis au plus général. */
export function certsMissing(c: CertsContext): boolean {
  if (c.probeMissing !== undefined && c.probeMissing.length > 0) return true;
  if (c.applyFailedMissing) return true;
  const typed = c.certs.trim();
  if (c.savedMissing && c.savedMissing.length > 0 && typed === (c.savedCerts ?? "")) return true;
  const ours = c.pki ? [c.pki.folders.orchestrator, "pki/orchestrator", "pki\\orchestrator"] : [];
  return !!c.pki && ours.includes(typed) && !c.pki.roles.orchestrator;
}
