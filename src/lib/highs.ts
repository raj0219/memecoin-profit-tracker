/** Registry of every coin's all-time high + peak profit, kept in this browser until the user resets it. */
import { useSyncExternalStore } from "react";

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
  updatedAt: number;
};

export type HighsState = {
  entries: Record<string, HighEntry>;
  /** Coins whose past candle history must not be re-counted after a reset. */
  blocked: string[];
  resetAt: number | null;
  since: number; // when tracking (re)started
};

const KEY = "profit-pal:highs:v1";
const EMPTY: HighsState = { entries: {}, blocked: [], resetAt: null, since: 0 };
const subs = new Set<() => void>();
let cacheRaw: string | null | undefined;
let cacheVal: HighsState = EMPTY;

function read(): HighsState {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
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
            blocked: Array.isArray(p.blocked) ? p.blocked.filter((x): x is string => typeof x === "string") : [],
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
    const raw = JSON.stringify(next);
    window.localStorage.setItem(KEY, raw);
    cacheRaw = raw;
    cacheVal = next;
  } catch {
    cacheVal = next;
  }
  subs.forEach((f) => f());
}

export const getHighs = (): HighsState => read();
export const getAthMc = (mint: string): number | null => read().entries[mint]?.athMc ?? null;
export const isSeedBlocked = (mint: string): boolean => read().blocked.includes(mint);

export function recordHigh(
  e: Omit<HighEntry, "updatedAt" | "athMc"> & { athMc: number },
): void {
  const s = read();
  const old = s.entries[e.mint];
  const athMc = Math.max(old?.athMc ?? 0, e.athMc);
  const next: HighEntry = { ...e, athMc, updatedAt: Date.now() };
  if (
    old &&
    old.athMc === next.athMc &&
    old.peakProfitUsd === next.peakProfitUsd &&
    old.buyMc === next.buyMc &&
    old.solInvested === next.solInvested &&
    old.imageUrl === next.imageUrl
  )
    return;
  write({ ...s, since: s.since || Date.now(), entries: { ...s.entries, [e.mint]: next } });
}

export function removeHigh(mint: string): void {
  const s = read();
  const { [mint]: _gone, ...rest } = s.entries;
  write({ ...s, entries: rest, blocked: s.blocked.includes(mint) ? s.blocked : [...s.blocked, mint] });
}

/** Start from zero: forget every coin's high and stop old candle history from coming back. */
export function resetHighs(): void {
  const s = read();
  const blocked = Array.from(new Set([...s.blocked, ...Object.keys(s.entries)]));
  write({ entries: {}, blocked, resetAt: Date.now(), since: Date.now() });
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) subs.forEach((f) => f());
  });
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export function useHighs(): HighsState {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}
