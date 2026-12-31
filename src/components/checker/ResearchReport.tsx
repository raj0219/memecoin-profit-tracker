import { useEffect, useMemo, useState } from "react";
import { EvaluationDetails } from "@/components/scanner/ScannerBits";
import { getSupabase } from "@/lib/supabase";
import { useScannerSettings } from "@/lib/scanner-settings";
import type { TokenData } from "@/lib/market-data-types";
import { evaluate, type TokenRow, type TokenState } from "../../../worker/engine.mjs";

/** Manual CA scanner report: same engine as the automatic scanner, fed by the worker's data for this mint. */
export function ResearchReport({ token, solPrice }: { token: TokenData; solPrice: number | null }) {
  const settings = useScannerSettings();
  const [state, setState] = useState<TokenState | null>(null);
  const [row, setRow] = useState<TokenRow | null>(null);
  const [open, setOpen] = useState(false);
  const mint = token.address;

  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !token.onchain) return;
    let off = false;
    const load = async () => {
      const [s, t] = await Promise.all([
        sb.from("token_state").select("*").eq("mint", mint).maybeSingle(),
        sb.from("tokens").select("mint,name,symbol,creator,created_at,history_complete").eq("mint", mint).maybeSingle(),
      ]);
      if (off) return;
      setState((s.data as TokenState | null) ?? null);
      setRow((t.data as TokenRow | null) ?? null);
    };
    void load();
    const id = window.setInterval(load, 8000);
    return () => {
      off = true;
      window.clearInterval(id);
    };
  }, [mint, token.onchain]);

  const ev = useMemo(() => evaluate(state, row ?? { mint, name: token.name, symbol: token.symbol, creator: null, created_at: new Date().toISOString(), history_complete: false }, settings, { solUsd: solPrice }), [state, row, settings, solPrice, mint, token.name, token.symbol]);
  if (!token.onchain) return null;
  return (
    <div className="mt-4 rounded-xl border border-border bg-secondary/20 p-3">
      <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen((v) => !v)}>
        <h3 className="text-sm font-semibold">Research report</h3>
        <span className="text-xs text-muted-foreground">
          {state ? `${ev.status} · ${ev.score}/100` : "collecting data…"} {open ? "▲" : "▼"}
        </span>
      </button>
      {open ? (
        <div className="mt-3">
          {!state ? (
            <p className="text-xs text-muted-foreground">The stream worker is now tracking this token. Buyer, volume and holder numbers fill in over the next minutes. Nothing is estimated.</p>
          ) : null}
          {state && !row?.history_complete ? (
            <p className="mb-2 text-[11px] text-chart-4">Not seen from launch, so total-buyer counts are unavailable — this token can't reach PASS from a manual scan.</p>
          ) : null}
          <EvaluationDetails ev={ev} />
        </div>
      ) : null}
    </div>
  );
}
