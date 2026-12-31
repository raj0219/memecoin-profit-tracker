import { useEffect, useMemo, useState } from "react";
import { getSupabase } from "./supabase";
import { evaluate, type Evaluation, type Settings, type TokenRow, type TokenState } from "../../worker/engine.mjs";

export type ScannerRow = { token: TokenRow; state: TokenState | null; ev: Evaluation };
export type Health = { status: string; updated_at: string; last_event_at: string | null; details: Record<string, unknown> | null } | null;

/** Loads discovered tokens + their state from Supabase and keeps them live via Realtime. Evaluation runs here with the user's thresholds. */
export function useScanner(settings: Settings, solUsd: number | null) {
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [states, setStates] = useState<Record<string, TokenState>>({});
  const [watch, setWatch] = useState<Set<string>>(new Set());
  const [health, setHealth] = useState<Health>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) {
      setError("Supabase is not configured.");
      return;
    }
    let off = false;
    (async () => {
      const [t, s, w, h] = await Promise.all([
        sb.from("tokens").select("mint,name,symbol,creator,created_at,history_complete").order("created_at", { ascending: false }).limit(300),
        sb.from("token_state").select("*").limit(1000),
        sb.from("watchlist").select("mint"),
        sb.from("provider_health").select("status,updated_at,last_event_at,details").eq("provider", "solana-ws").maybeSingle(),
      ]);
      if (off) return;
      if (t.error) {
        setError(`${t.error.message} — run supabase/stage2-discovery.sql in Supabase.`);
        return;
      }
      setTokens((t.data ?? []) as TokenRow[]);
      setStates(Object.fromEntries(((s.data ?? []) as TokenState[]).map((r) => [r.mint, r])));
      setWatch(new Set((w.data ?? []).map((r) => r.mint as string)));
      setHealth((h.data as Health) ?? null);
      setReady(true);
    })().catch((e) => setError(String(e?.message ?? e)));
    const ch = sb
      .channel("scanner")
      .on("postgres_changes", { event: "*", schema: "public", table: "token_state" }, (p) => {
        const n = p.new as TokenState | undefined;
        if (n?.mint) setStates((prev) => ({ ...prev, [n.mint]: n }));
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "tokens" }, (p) => {
        const n = p.new as TokenRow;
        setTokens((prev) => (prev.some((x) => x.mint === n.mint) ? prev : [n, ...prev].slice(0, 300)));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "provider_health" }, (p) => {
        if (p.new && "status" in p.new) setHealth(p.new as Health);
      })
      .subscribe();
    const tick = window.setInterval(() => setNow(Date.now()), 5000);
    return () => {
      off = true;
      window.clearInterval(tick);
      void sb.removeChannel(ch);
    };
  }, []);

  const rows: ScannerRow[] = useMemo(
    () => tokens.map((token) => ({ token, state: states[token.mint] ?? null, ev: evaluate(states[token.mint] ?? null, token, settings, { solUsd, now }) })),
    [tokens, states, settings, solUsd, now],
  );

  async function toggleWatch(mint: string) {
    const sb = getSupabase();
    if (!sb) return;
    if (watch.has(mint)) {
      await sb.from("watchlist").delete().eq("mint", mint);
      setWatch((p) => { const n = new Set(p); n.delete(mint); return n; });
    } else {
      const { error: e } = await sb.from("watchlist").insert({ mint });
      if (!e) setWatch((p) => new Set(p).add(mint));
    }
  }
  return { rows, watch, health, error, ready, now, toggleWatch };
}

/** Age of the latest state/health write → LIVE / DELAYED / STALE / UNAVAILABLE */
export function freshness(iso: string | null | undefined, now: number): "LIVE" | "DELAYED" | "STALE" | "UNAVAILABLE" {
  if (!iso) return "UNAVAILABLE";
  const age = now - new Date(iso).getTime();
  return age < 20_000 ? "LIVE" : age < 90_000 ? "DELAYED" : "STALE";
}
