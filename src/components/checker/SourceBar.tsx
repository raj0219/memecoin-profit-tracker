import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { setDataSource, useDataSource } from "@/lib/data-source";
import type { DataSource, TokenData } from "@/lib/market-data-types";

/** Freshness derived from how old the snapshot is (LIVE < 8s, DELAYED < 45s, else STALE). */
export function freshnessOf(token: TokenData, now: number): "LIVE" | "DELAYED" | "STALE" {
  const age = now - token.fetchedAt;
  // A fallback provider is never presented as LIVE.
  if (token.source && token.source !== "onchain") return age > 45_000 ? "STALE" : "DELAYED";
  return age < 8_000 ? "LIVE" : age < 45_000 ? "DELAYED" : "STALE";
}

const TONE = {
  LIVE: "border-profit/40 bg-profit/10 text-profit",
  DELAYED: "border-chart-4/40 bg-chart-4/10 text-chart-4",
  STALE: "border-loss/40 bg-loss/10 text-loss",
} as const;

const OPTIONS: { value: DataSource; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "onchain", label: "On-chain only" },
  { value: "dexscreener", label: "DexScreener" },
];

export function SourceBar({ token, tick }: { token: TokenData; tick: number }) {
  const selected = useDataSource();
  const status = useMemo(() => freshnessOf(token, Date.now()), [token, tick]);
  const src =
    token.source === "onchain"
      ? token.onchain?.venue.kind === "pumpswap"
        ? "PumpSwap pool · on-chain"
        : "Pump.fun curve · on-chain"
      : token.source === "geckoterminal"
        ? "GeckoTerminal (fallback)"
        : "DexScreener (fallback)";
  const slot = token.onchain ? ` · slot ${token.onchain.slot.toLocaleString()}` : "";
  const reason = token.sources?.["fallbackReason"];
  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={cn("rounded-full border px-2 py-0.5 font-semibold tracking-wide", TONE[status])}>● {status}</span>
        <span className="text-muted-foreground">
          {src}
          {slot}
        </span>
        <label className="ml-auto flex items-center gap-1.5 text-muted-foreground">
          Data source
          <select
            value={selected}
            onChange={(e) => setDataSource(e.target.value as DataSource)}
            className="rounded-md border border-border bg-secondary/40 px-1.5 py-1 text-xs text-foreground"
          >
            {OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {reason ? <p className="text-[11px] text-chart-4">Fell back from on-chain — {reason}</p> : null}
      {token.onchain?.warnings.map((w) => (
        <p key={w} className="text-[11px] text-chart-4">
          ⚠ {w}
        </p>
      ))}
    </div>
  );
}
