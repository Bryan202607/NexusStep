/** Aide à la saisie uniquement : le serveur reste l'autorité (vault.py : 8 caractères minimum ; « admin » en est exclu d'office). */
export type PasswordIssue = "tooShort" | "sameAsOld" | "mismatch" | null;

export function passwordIssue(oldPw: string, next: string, confirm: string): PasswordIssue {
  if (next.length < 8) return "tooShort";
  if (next === oldPw) return "sameAsOld";
  if (next !== confirm) return "mismatch";
  return null;
}
