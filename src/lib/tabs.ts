import { queuePush } from "@/lib/cloud";
import { scopedKey } from "@/lib/scope";
/** Persistence for the multi-coin tabs: per-user in this browser, synced to the user's account. */
export const MAX_TABS = 8;
const KEY = "profit-pal:tabs:v1";

export type SavedInputs = {
  ca: string;
  amount: string;
  amountUnit: "SOL" | "USD";
  buyMcInput: string;
  buyMcUnit: "K" | "M" | "B";
  targetMcInput: string;
  targetMcUnit: "K" | "M" | "B";
  buyPriorityFee: string;
  buyBribeFee: string;
  sellPriorityFee: string;
  sellBribeFee: string;
};

export type SavedTab = { id: string; inputs: Partial<SavedInputs> };
export type SavedState = { tabs: SavedTab[]; activeId: string; currency: string };

export function newTabId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  }
}

const str = (v: unknown, max = 64): string | undefined =>
  typeof v === "string" ? v.slice(0, max) : undefined;
const oneOf = <T extends string>(v: unknown, set: readonly T[]): T | undefined =>
  typeof v === "string" && (set as readonly string[]).includes(v) ? (v as T) : undefined;

function cleanInputs(raw: unknown): Partial<SavedInputs> {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Partial<Record<keyof SavedInputs, unknown>>;
  const out: Partial<SavedInputs> = {};
  const set = <K extends keyof SavedInputs>(k: K, v: SavedInputs[K] | undefined) => {
    if (v !== undefined) out[k] = v;
  };
  set("ca", str(r.ca, 64));
  set("amount", str(r.amount, 24));
  set("amountUnit", oneOf(r.amountUnit, ["SOL", "USD"] as const));
  set("buyMcInput", str(r.buyMcInput, 24));
  set("buyMcUnit", oneOf(r.buyMcUnit, ["K", "M", "B"] as const));
  set("targetMcInput", str(r.targetMcInput, 24));
  set("targetMcUnit", oneOf(r.targetMcUnit, ["K", "M", "B"] as const));
  set("buyPriorityFee", str(r.buyPriorityFee, 24));
  set("buyBribeFee", str(r.buyBribeFee, 24));
  set("sellPriorityFee", str(r.sellPriorityFee, 24));
  set("sellBribeFee", str(r.sellBribeFee, 24));
  return out;
}

export function loadTabState(): SavedState | null {
  try {
    const k = scopedKey("tabs");
    if (!k) return null;
    const raw = window.localStorage.getItem(k);
    if (!raw) return null;
    const p = JSON.parse(raw) as { tabs?: unknown; activeId?: unknown; currency?: unknown };
    if (!Array.isArray(p.tabs)) return null;
    const seen = new Set<string>();
    const tabs: SavedTab[] = [];
    for (const t of p.tabs.slice(0, MAX_TABS)) {
      const id = str((t as { id?: unknown })?.id, 80);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      tabs.push({ id, inputs: cleanInputs((t as { inputs?: unknown }).inputs) });
    }
    if (tabs.length === 0) return null;
    const activeId = str(p.activeId, 80);
    return {
      tabs,
      activeId: activeId && seen.has(activeId) ? activeId : tabs[0]!.id,
      currency: str(p.currency, 8) ?? "INR",
    };
  } catch {
    return null;
  }
}

export function saveTabState(state: SavedState): void {
  try {
    const k = scopedKey("tabs");
    if (!k) return;
    window.localStorage.setItem(k, JSON.stringify(state));
    queuePush("tabs");
  } catch {
    /* storage full / blocked: tabs just won't persist */
  }
}
