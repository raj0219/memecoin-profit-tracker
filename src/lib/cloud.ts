/** Keeps each user's saved state (tabs, highs, history, wallet) in Supabase, one row per kind. */
import { getSupabase } from "@/lib/supabase";
import { getScope, KEYS, scopedKey, type Kind } from "@/lib/scope";

const ALL: Kind[] = ["tabs", "highs", "history", "wallet"];
const timers = new Map<Kind, number>();
const dirty = new Set<Kind>();

function readLocal(kind: Kind): string | null {
  const k = scopedKey(kind);
  if (!k) return null;
  try {
    return window.localStorage.getItem(k);
  } catch {
    return null;
  }
}

async function pushNow(kind: Kind, uid: string): Promise<void> {
  const sb = getSupabase();
  if (!sb || getScope() !== uid) return;
  const raw = readLocal(kind);
  try {
    if (raw === null) {
      const { error } = await sb.from("user_data").delete().eq("user_id", uid).eq("kind", kind);
      if (error) throw error;
    } else {
      const { error } = await sb
        .from("user_data")
        .upsert({ user_id: uid, kind, value: { raw }, updated_at: new Date().toISOString() }, { onConflict: "user_id,kind" });
      if (error) throw error;
    }
    dirty.delete(kind);
  } catch (e) {
    dirty.add(kind); // retried on the next change
    console.warn("[cloud] save failed", kind, e);
  }
}

/** Save a kind to the cloud shortly after it changes locally. */
export function queuePush(kind: Kind): void {
  const uid = getScope();
  if (!uid || typeof window === "undefined") return;
  dirty.add(kind);
  window.clearTimeout(timers.get(kind));
  timers.set(
    kind,
    window.setTimeout(() => {
      timers.delete(kind);
      void pushNow(kind, uid);
    }, 1200),
  );
}

export async function flushPending(): Promise<void> {
  const uid = getScope();
  if (!uid) return;
  const kinds = Array.from(dirty);
  for (const k of kinds) window.clearTimeout(timers.get(k));
  timers.clear();
  await Promise.all(kinds.map((k) => pushNow(k, uid)));
}

/** On sign-in: cloud wins; first-ever login adopts this browser's old (pre-accounts) data. */
export async function pullAll(uid: string): Promise<void> {
  const sb = getSupabase();
  if (!sb) return;
  const { data, error } = await sb.from("user_data").select("kind,value");
  if (error) throw error;
  const rows = new Map<string, string>();
  for (const r of data ?? []) {
    const raw = (r as { value?: { raw?: unknown } }).value?.raw;
    if (typeof raw === "string") rows.set((r as { kind: string }).kind, raw);
  }
  for (const kind of ALL) {
    const k = scopedKey(kind);
    if (!k) continue;
    const cloudRaw = rows.get(kind);
    try {
      if (cloudRaw !== undefined) {
        window.localStorage.setItem(k, cloudRaw);
      } else {
        const legacy = window.localStorage.getItem(KEYS[kind]);
        if (window.localStorage.getItem(k) === null && legacy !== null) window.localStorage.setItem(k, legacy);
        if (window.localStorage.getItem(k) !== null) queuePush(kind);
      }
      window.localStorage.removeItem(KEYS[kind]); // old shared keys must not leak to the next account
    } catch {
      /* storage blocked */
    }
  }
  void uid;
}

export function clearLocal(): void {
  for (const kind of ALL) {
    const k = scopedKey(kind);
    if (!k) continue;
    try {
      window.localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flushPending();
  });
}
