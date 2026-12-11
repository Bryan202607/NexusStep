export type Level = "info" | "warning" | "error";
export interface Notice { id: number; at: string; level: Level; code: string; message: string; read: boolean }

/** Ajoute une notification en tête, borne la liste (les plus anciennes disparaissent) ; pur, donc testable. */
export function addNotice(list: Notice[], n: Omit<Notice, "id" | "read">, max = 100): Notice[] {
  const id = (list[0]?.id ?? 0) + 1;
  return [{ ...n, id, read: false }, ...list].slice(0, max);
}
export const markAllRead = (list: Notice[]): Notice[] => list.map((n) => (n.read ? n : { ...n, read: true }));
export const unreadCount = (list: Notice[]) => list.filter((n) => !n.read).length;
