import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { shortenAddress } from "@/lib/profit";
import type { TokenData } from "@/lib/market-data-types";

type Tx = {
  signature: string;
  event_index: number;
  side: "buy" | "sell";
  wallet: string | null;
  sol_amount: number | null;
  token_amount: number | null;
  price_sol: number | null;
  block_time: string | null;
  observed_at: string;
  status: "provisional" | "confirmed";
};

const key = (t: Pick<Tx, "signature" | "event_index">) => `${t.signature}:${t.event_index}`;

/** Live trade feed from Supabase Realtime (written by the streaming worker). Shows empty states honestly. */
export function LiveTrades({ token }: { token: TokenData }) {
  const [rows, setRows] = useState<Tx[]>([]);
  const [state, setState] = useState<"off" | "connecting" | "live" | "error">("connecting");
  const [workerStatus, setWorkerStatus] = useState<string>("UNKNOWN");
  const [lagMs, setLagMs] = useState<number | null>(null);
  const info = token.onchain;
  const mint = token.address;
  const tracked = useRef<string>("");

  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !info) {
      setState("off");
      return;
    }
    let cancelled = false;
    setRows([]);
    const merge = (incoming: Tx[]) =>
      setRows((prev) => {
        const map = new Map(prev.map((r) => [key(r), r]));
        for (const r of incoming) {
          const old = map.get(key(r));
          // never downgrade confirmed -> provisional; same row is upgraded in place (no double count)
          if (!old || old.status !== "confirmed") map.set(key(r), r);
          if (r.block_time) setLagMs(Date.now() - new Date(r.block_time).getTime());
        }
        return [...map.values()].sort((a, b) => (b.block_time ?? "").localeCompare(a.block_time ?? "")).slice(0, 40);
      });

    (async () => {
      // ask the worker to start watching this token (idempotent)
      if (tracked.current !== mint) {
        tracked.current = mint;
        await sb.from("tracked_tokens").upsert(
          { mint, curve_address: info.curveAddress, pool_address: info.poolAddress },
          { onConflict: "mint", ignoreDuplicates: true },
        );
      }
      const { data } = await sb
        .from("token_transactions")
        .select("signature,event_index,side,wallet,sol_amount,token_amount,price_sol,block_time,observed_at,status")
        .eq("mint", mint)
        .order("block_time", { ascending: false })
        .limit(40);
      if (!cancelled && data) merge(data as Tx[]);
      const h = await sb.from("provider_health").select("status,updated_at").eq("provider", "solana-ws").maybeSingle();
      if (!cancelled) {
        const fresh = h.data && Date.now() - new Date(h.data.updated_at as string).getTime() < 30_000;
        setWorkerStatus(h.data ? (fresh ? (h.data.status as string) : "STALE") : "UNAVAILABLE");
      }
    })().catch(() => setState("error"));

    const ch = sb
      .channel(`tx:${mint}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "token_transactions", filter: `mint=eq.${mint}` }, (p) => {
        if (p.new && "signature" in p.new) merge([p.new as Tx]);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "provider_health" }, (p) => {
        const n = p.new as { status?: string } | undefined;
        if (n?.status) setWorkerStatus(n.status);
      })
      .subscribe((s) => {
        if (s === "SUBSCRIBED") setState("live");
        else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT") setState("error");
      });
    return () => {
      cancelled = true;
      void sb.removeChannel(ch);
    };
  }, [mint, info?.curveAddress, info?.poolAddress]);

  if (!info) return null;
  return (
    <div className="mt-4 rounded-xl border border-border bg-secondary/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Live trades</h3>
        <span className="text-[11px] text-muted-foreground">
          stream worker: <b className={workerStatus === "LIVE" ? "text-profit" : "text-chart-4"}>{workerStatus}</b>
          {state === "live" ? " · realtime connected" : state === "error" ? " · realtime error" : state === "off" ? " · sign in / Supabase needed" : " · connecting…"}
          {lagMs !== null ? ` · last trade ${(lagMs / 1000).toFixed(1)}s old` : ""}
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">
          No trades received yet. Trades appear once the streaming worker is running and this token has been tracked (it is added automatically when you check it). Nothing is simulated.
        </p>
      ) : (
        <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto text-xs">
          {rows.map((r) => (
            <li key={key(r)} className="num flex items-center gap-2 border-t border-border/40 pt-1">
              <span className={cn("w-9 font-semibold uppercase", r.side === "buy" ? "text-profit" : "text-loss")}>{r.side}</span>
              <span className="w-20">{(r.sol_amount ?? 0).toFixed(3)} SOL</span>
              <span className="text-muted-foreground">{r.wallet ? shortenAddress(r.wallet, 4) : "—"}</span>
              <a
                className="ml-auto text-muted-foreground hover:text-foreground"
                href={`https://solscan.io/tx/${r.signature}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {r.block_time ? new Date(r.block_time).toLocaleTimeString() : "—"}
              </a>
              <span className={cn("rounded px-1 text-[10px]", r.status === "confirmed" ? "bg-profit/15 text-profit" : "bg-chart-4/15 text-chart-4")}>
                {r.status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
