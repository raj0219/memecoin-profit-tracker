import { useSyncExternalStore } from "react";
import { DEFAULT_SETTINGS, type Settings } from "../../worker/engine.mjs";

const KEY = "pilot:scanner-settings:v1";
const listeners = new Set<() => void>();
let cache: Settings | null = null;

export function getScannerSettings(): Settings {
  if (cache) return cache;
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(KEY) : null;
    cache = { ...DEFAULT_SETTINGS, ...(raw ? (JSON.parse(raw) as Partial<Settings>) : {}) };
  } catch {
    cache = { ...DEFAULT_SETTINGS };
  }
  return cache;
}
export function saveScannerSettings(next: Settings) {
  cache = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}
export function resetScannerSettings() {
  saveScannerSettings({ ...DEFAULT_SETTINGS });
}
export function useScannerSettings(): Settings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getScannerSettings,
    () => DEFAULT_SETTINGS,
  );
}
