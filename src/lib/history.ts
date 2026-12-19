import { queuePush } from "@/lib/cloud";
import { scopedKey } from "@/lib/scope";

export type HistoryEntry = {
  id: string;
  ca: string;
  symbol: string;
  buyMarketCap: number;
  currentMarketCap: number;
  solInvested: number;
  currentUsd: number;
  profitUsd: number;
  checkedAt: number;
};

const LIMIT = 12;

export function loadHistory(): HistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const k = scopedKey("history");
    if (!k) return [];
    const raw = window.localStorage.getItem(k);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as HistoryEntry[];
    return Array.isArray(parsed) ? parsed.slice(0, LIMIT) : [];
  } catch {
    return [];
  }
}

export function saveHistoryEntry(entry: HistoryEntry): HistoryEntry[] {
  if (typeof window === "undefined") return [];
  const existing = loadHistory().filter(
    (e) => !(e.ca === entry.ca && Math.abs(e.buyMarketCap - entry.buyMarketCap) < 1),
  );
  const next = [entry, ...existing].slice(0, LIMIT);
  try {
    const k = scopedKey("history");
    if (k) {
      window.localStorage.setItem(k, JSON.stringify(next));
      queuePush("history");
    }
  } catch {
    /* storage unavailable — history is best-effort */
  }
  return next;
}

export function clearHistory(): HistoryEntry[] {
  if (typeof window !== "undefined") {
    try {
      const k = scopedKey("history");
      if (k) {
        window.localStorage.removeItem(k);
        queuePush("history");
      }
    } catch {
      /* ignore */
    }
  }
  return [];
}
