/** Live market caps pushed by the Axiom browser extension (zero-latency: read straight off the Axiom page). */
import { useSyncExternalStore } from "react";

export type LiveMc = { mc: number; at: number };
const store = new Map<string, LiveMc>();
const subs = new Set<() => void>();

export function setLiveMcs(next: Record<string, LiveMc>): void {
  let changed = false;
  for (const [mint, v] of Object.entries(next)) {
    const cur = store.get(mint);
    if (!cur || cur.at !== v.at || cur.mc !== v.mc) {
      store.set(mint, v);
      changed = true;
    }
  }
  if (changed) subs.forEach((f) => f());
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};

/** Latest pushed value for a token mint, or undefined. Re-renders when it changes. */
export function useLiveMc(mint: string | null | undefined): LiveMc | undefined {
  return useSyncExternalStore(
    subscribe,
    () => (mint ? store.get(mint) : undefined),
    () => undefined,
  );
}

export function parseLiveMessage(data: unknown): Record<string, LiveMc> {
  const out: Record<string, LiveMc> = {};
  if (!data || typeof data !== "object") return out;
  const d = data as { source?: unknown; type?: unknown; live?: unknown };
  if (d.source !== "profit-pal-ext" || d.type !== "live" || !d.live || typeof d.live !== "object") return out;
  for (const [mint, v] of Object.entries(d.live as Record<string, unknown>).slice(0, 16)) {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint) || !v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    const mc = typeof r["mc"] === "number" ? r["mc"] : NaN;
    const at = typeof r["at"] === "number" ? r["at"] : NaN;
    if (mc > 0 && Number.isFinite(at)) out[mint] = { mc, at };
  }
  return out;
}
