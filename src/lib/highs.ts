/** Registry of every coin's all-time high + peak profit, kept in this browser until the user resets it. */
import { useSyncExternalStore } from "react";
import { queuePush } from "@/lib/cloud";
import { onScopeChange, scopedKey } from "@/lib/scope";

export type HighEntry = {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  pairAddress: string;
  athMc: number;
  buyMc: number | null;
  solInvested: number | null;
  peakProfitUsd: number | null; // null until a position is entered
  peakMultiple: number | null;
  /** When this trade started; the peak only counts from here. */
  enteredAt: number | null;
  updatedAt: number;
};

export type HighsState = {
  entries: Record<string, HighEntry>;
  resetAt: number | null;
  since: number; // when tracking (re)started
};

const EMPTY: HighsState = { entries: {}, resetAt: null, since: 0 };
const subs = new Set<() => void>();
let cacheRaw: string | null | undefined;
let cacheVal: HighsState = EMPTY;

function read(): HighsState {
  let raw: string | null = null;
  const key = scopedKey("highs");
  if (!key) return EMPTY;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    return cacheVal;
  }
  if (raw === cacheRaw) return cacheVal;
  cacheRaw = raw;
  try {
    const p = raw ? (JSON.parse(raw) as Partial<HighsState>) : null;
    cacheVal =
      p && typeof p === "object"
        ? {
            entries: p.entries && typeof p.entries === "object" ? p.entries : {},
            resetAt: typeof p.resetAt === "number" ? p.resetAt : null,
            since: typeof p.since === "number" ? p.since : 0,
          }
        : EMPTY;
  } catch {
    cacheVal = EMPTY;
  }
  return cacheVal;
}

function write(next: HighsState): void {
  try {
    const key = scopedKey("highs");
    if (!key) return;
    const raw = JSON.stringify(next);
    window.localStorage.setItem(key, raw);
    cacheRaw = raw;
    cacheVal = next;
    queuePush("highs");
  } catch {
    cacheVal = next;
  }
  subs.forEach((f) => f());
}

export const getHighs = (): HighsState => read();
export const getHigh = (mint: string): HighEntry | null => read().entries[mint] ?? null;

export function recordHigh(e: Omit<HighEntry, "updatedAt">): void {
  const s = read();
  const old = s.entries[e.mint];
  if (
    old &&
    old.athMc === e.athMc &&
    old.peakProfitUsd === e.peakProfitUsd &&
    old.buyMc === e.buyMc &&
    old.solInvested === e.solInvested &&
    old.enteredAt === e.enteredAt &&
    old.imageUrl === e.imageUrl
  )
    return;
  write({ ...s, since: s.since || Date.now(), entries: { ...s.entries, [e.mint]: { ...e, updatedAt: Date.now() } } });
}

export function removeHigh(mint: string): void {
  const s = read();
  const { [mint]: _gone, ...rest } = s.entries;
  write({ ...s, entries: rest });
}

/** Start from zero: forget every coin's peak. Open coins restart counting from their price right now. */
export function resetHighs(): void {
  write({ entries: {}, resetAt: Date.now(), since: Date.now() });
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === scopedKey("highs")) subs.forEach((f) => f());
  });
  // a different user signed in: drop the cache and re-render
  onScopeChange(() => {
    cacheRaw = undefined;
    cacheVal = EMPTY;
    subs.forEach((f) => f());
  });
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export function useHighs(): HighsState {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}
