/**
 * Per-user storage scope. Everything the app keeps in the browser is namespaced by the signed-in
 * user's id, so two people sharing a browser never see each other's trades. No user = no storage.
 */
export const KEYS = {
  tabs: "profit-pal:tabs:v1",
  highs: "profit-pal:highs:v2",
  history: "smpc:recent-checks:v1",
  wallet: "smpc:axiom-wallet",
} as const;
export type Kind = keyof typeof KEYS;

let uid: string | null = null;
const listeners = new Set<() => void>();

export function setScope(next: string | null): void {
  if (uid === next) return;
  uid = next;
  listeners.forEach((f) => f());
}
export const getScope = (): string | null => uid;
export const onScopeChange = (f: () => void): (() => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
/** Storage key for the current user, or null when nobody is signed in. */
export const scopedKey = (kind: Kind): string | null => (uid ? `${KEYS[kind]}::${uid}` : null);
