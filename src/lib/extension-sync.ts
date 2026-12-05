/** Receives positions from the "Profit Pal for Axiom" browser extension (via window.postMessage). */
import type { SavedInputs } from "@/lib/tabs";

export type ExtPosition = {
  pair: string;
  mint: string;
  symbol?: string | undefined;
  amount: string;
  unit: "SOL" | "USD";
  entryMc: number;
  updatedAt: number;
};

export function parsePositions(data: unknown): ExtPosition[] {
  if (!data || typeof data !== "object") return [];
  const d = data as { source?: unknown; type?: unknown; positions?: unknown };
  if (d.source !== "profit-pal-ext" || d.type !== "positions" || !Array.isArray(d.positions)) return [];
  const out: ExtPosition[] = [];
  for (const raw of d.positions.slice(0, 8)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const mint = typeof r["mint"] === "string" ? r["mint"] : "";
    const amount = typeof r["amount"] === "string" ? r["amount"] : "";
    const entryMc = typeof r["entryMc"] === "number" ? r["entryMc"] : NaN;
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint) || !(parseFloat(amount) > 0) || !(entryMc > 0)) continue;
    out.push({
      pair: typeof r["pair"] === "string" ? r["pair"] : mint,
      mint,
      symbol: typeof r["symbol"] === "string" ? r["symbol"].slice(0, 20) : undefined,
      amount: amount.slice(0, 24),
      unit: r["unit"] === "USD" ? "USD" : "SOL",
      entryMc,
      updatedAt: typeof r["updatedAt"] === "number" ? r["updatedAt"] : 0,
    });
  }
  return out;
}

/** Entry MC (USD) -> the app's "number + K/M/B" input pair. */
export function toInputs(p: ExtPosition): Pick<SavedInputs, "ca" | "amount" | "amountUnit" | "buyMcInput" | "buyMcUnit"> {
  const unit: "K" | "M" | "B" = p.entryMc >= 1e9 ? "B" : p.entryMc >= 1e6 ? "M" : "K";
  const div = unit === "B" ? 1e9 : unit === "M" ? 1e6 : 1e3;
  return {
    ca: p.mint,
    amount: p.amount,
    amountUnit: p.unit,
    buyMcInput: String(+(p.entryMc / div).toFixed(3)),
    buyMcUnit: unit,
  };
}
