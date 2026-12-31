import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { quoteExit, maxExitForCost, type Venue } from "@/lib/pump/math";
import type { TokenData } from "@/lib/market-data-types";

const PRESETS = [500, 1000, 2000, 5000];

function toVenue(t: NonNullable<TokenData["onchain"]>): Venue {
  const v = t.venue;
  return {
    kind: v.kind,
    baseReserve: BigInt(v.baseReserve),
    quoteReserve: BigInt(v.quoteReserve),
    maxTokensOut: v.maxTokensOut === null ? null : BigInt(v.maxTokensOut),
    maxQuoteOut: v.maxQuoteOut === null ? null : BigInt(v.maxQuoteOut),
    supply: BigInt(v.supply),
    fees: { lpBps: BigInt(v.lpBps), protocolBps: BigInt(v.protocolBps), creatorBps: BigInt(v.creatorBps) },
  };
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export function ExitCalculator({ token, solPrice, usdInr }: { token: TokenData; solPrice: number | null; usdInr: number | null }) {
  const [custom, setCustom] = useState("");
  const onchain = token.onchain;
  const venue = useMemo(() => (onchain ? toVenue(onchain) : null), [onchain]);

  if (!onchain || !venue) {
    return (
      <div className="mt-4 rounded-xl border border-border bg-secondary/20 p-3 text-xs text-muted-foreground">
        Exit calculator needs on-chain reserves. Switch Data source to “Auto” or “On-chain only” (DexScreener has no curve/pool reserves).
      </div>
    );
  }
  if (!solPrice || !usdInr) {
    return <div className="mt-4 rounded-xl border border-border bg-secondary/20 p-3 text-xs text-muted-foreground">Waiting for SOL / USD→INR rates…</div>;
  }
  const inrPerSol = solPrice * usdInr;
  const amounts = [...PRESETS, ...(Number(custom) > 0 ? [Number(custom)] : [])];
  const rows = amounts.map((a) => {
    const lamports = BigInt(Math.floor((a / inrPerSol) * 1e9));
    const q = quoteExit(venue, lamports);
    return { a, q, back: (Number(q.proceedsLamports) / 1e9) * inrPerSol };
  });
  const max2 = maxExitForCost(venue, 2);
  const max5 = maxExitForCost(venue, 5);
  const toInr = (l: bigint) => (Number(l) / 1e9) * inrPerSol;

  return (
    <div className="mt-4 rounded-xl border border-border bg-secondary/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Exit calculator</h3>
        <span className="text-[11px] text-muted-foreground">
          {venue.kind === "bonding_curve" ? "bonding-curve math" : "PumpSwap pool math"} · fees {(onchain.venue.lpBps + onchain.venue.protocolBps + onchain.venue.creatorBps) / 100}% ({onchain.venue.feeSource.replace(/_/g, " ")})
        </span>
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1 pr-2 font-medium">Position</th>
              <th className="py-1 pr-2 font-medium">Sell now → get</th>
              <th className="py-1 pr-2 font-medium">Price impact</th>
              <th className="py-1 font-medium">Total cost</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ a, q, back }) => (
              <tr key={a} className="border-t border-border/50">
                <td className="num py-1.5 pr-2 font-semibold">{inr(a)}</td>
                <td className="num py-1.5 pr-2">{q.capped ? "pool too shallow" : inr(back)}</td>
                <td className={cn("num py-1.5 pr-2", q.priceImpactPct > 5 ? "text-loss" : q.priceImpactPct > 2 ? "text-chart-4" : "")}>{q.priceImpactPct.toFixed(2)}%</td>
                <td className={cn("num py-1.5", q.totalCostPct > 8 ? "text-loss" : q.totalCostPct > 4 ? "text-chart-4" : "")}>{q.totalCostPct.toFixed(2)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          inputMode="numeric"
          value={custom}
          onChange={(e) => setCustom(e.target.value.replace(/[^0-9.]/g, ""))}
          placeholder="Custom ₹"
          className="num h-8 w-28 rounded-md border border-border bg-secondary/40 px-2 text-xs"
        />
        <p className="text-[11px] text-muted-foreground">
          Largest exit within 2% cost ≈ {inr(toInr(max2))} · within 5% ≈ {inr(toInr(max5))}
        </p>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        Quote from a reserve snapshot at slot {onchain.slot.toLocaleString()} — a simulation, not an executable quote. Real fills move with every trade and slippage setting. Rates: ₹{inrPerSol.toFixed(0)} per SOL.
      </p>
    </div>
  );
}
