import { useSyncExternalStore } from "react";
import type { DataSource } from "./market-data-types";

const KEY = "pilot:data-source:v1";
const listeners = new Set<() => void>();

export function getDataSource(): DataSource {
  if (typeof window === "undefined") return "auto";
  try {
    const v = window.localStorage.getItem(KEY);
    return v === "onchain" || v === "dexscreener" ? v : "auto";
  } catch {
    return "auto";
  }
}
export function setDataSource(v: DataSource) {
  try {
    window.localStorage.setItem(KEY, v);
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}
export function useDataSource(): DataSource {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getDataSource,
    () => "auto" as DataSource,
  );
}
