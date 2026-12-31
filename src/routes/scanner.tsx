import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Copy, Settings2, Star } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";

import { AccountMenu } from "@/components/AccountMenu";
import { EvaluationDetails, FRESH_TONE, SettingsPanel, StatusBadge } from "@/components/scanner/ScannerBits";
import { getSolPrice } from "@/lib/market-data.functions";
import { freshness, useScanner, type ScannerRow } from "@/lib/scanner-data";
import { resetScannerSettings, saveScannerSettings, useScannerSettings } from "@/lib/scanner-settings";
import { formatCompactUsd, shortenAddress, timeAgo } from "@/lib/profit";
import { cn } from "@/lib/utils";
import { solToGraduate } from "../../worker/engine.mjs";

export const Route = createFileRoute("/scanner")({
  head: () => ({ meta: [{ title: "Scanner · Pilot" }, { name: "robots", content: "noindex" }] }),
  component: ScannerPage,
});

type Tab = "new_launch" | "final_stretch" | "migrated" | "rejected";
const TABS: { id: Tab; label: string }[] = [
  { id: "new_launch", label: "New launches" },
  { id: "final_stretch", label: "Final stretch" },
  { id: "migrated", label: "Migrated" },
  { id: "rejected", label: "Rejected" },
];

function ScannerPage() {
  const settings = useScannerSettings();
  const [solUsd, setSolUsd] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>("new_launch");
  const [open, setOpen] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const { rows, watch, health, error, ready, now, toggleWatch } = useScanner(settings, solUsd);

  useEffect(() => {
    let off = false;
    const load = () => void getSolPrice({}).then((r) => { if (!off && r.ok) setSolUsd(r.priceUsd); });
    load();
    const t = window.setInterval(load, 60_000);
    return () => { off = true; window.clearInterval(t); };
  }, []);

  const counts = useMemo(() => {
    const c = { PASS: 0, REVIEW: 0, REJECT: 0, new_launch: 0, final_stretch: 0, migrated: 0 };
    for (const r of rows) {
      if (!r.state) continue;
      c[r.ev.status]++;
      if (r.ev.stage in c) c[r.ev.stage as "new_launch"]++;
    }
    return c;
  }, [rows]);

  const shown = useMemo(() => {
    const list = rows.filter((r) => r.state && (tab === "rejected" ? r.ev.status === "REJECT" : r.ev.stage === tab && r.ev.status !== "REJECT"));
    return list.sort((a, b) => b.ev.score - a.ev.score);
  }, [rows, tab]);

  const hFresh = freshness(health?.updated_at, now);
  const details = (health?.details ?? {}) as { tracked?: number; received?: number; stored?: number; errors?: number; dropped?: number; lastError?: string };

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Back to coins
        </Link>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setShowSettings((v) => !v)} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3.5 py-2 text-xs font-semibold hover:bg-white/10">
            <Settings2 className="size-4" /> Thresholds
          </button>
          <AccountMenu />
        </div>
      </header>

      <section className="glass mt-5 rounded-3xl p-5">
        <h1 className="font-display text-2xl font-extrabold">Pump.fun scanner</h1>
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4 lg:grid-cols-7">
          <Stat label="Stream worker" value={hFresh} tone={FRESH_TONE[hFresh]} />
          <Stat label="Last trade seen" value={health?.last_event_at ? timeAgo(new Date(health.last_event_at).getTime()) : "—"} />
          <Stat label="Tracking" value={String(details.tracked ?? "—")} />
          <Stat label="PASS" value={String(counts.PASS)} tone="text-profit" />
          <Stat label="REVIEW" value={String(counts.REVIEW)} tone="text-chart-4" />
          <Stat label="REJECT" value={String(counts.REJECT)} tone="text-loss" />
          <Stat label="Watchlist" value={String(watch.size)} />
        </div>
        {details.dropped ? <p className="mt-2 text-[11px] text-chart-4">{details.dropped.toLocaleString()} trades skipped under rate limits (busy tokens are sampled; prices and market caps are unaffected).</p> : null}
        {details.lastError ? <p className="mt-2 text-[11px] text-chart-4">Worker last error: {details.lastError}</p> : null}
        <p className="mt-2 text-[11px] text-muted-foreground">
          Wallet-relationship data (snipers, bundlers, related wallets) is not built yet, so by default no token can reach PASS — unknown data is never treated as a pass.
        </p>
      </section>

      {showSettings ? <SettingsPanel value={settings} onSave={saveScannerSettings} onReset={resetScannerSettings} /> : null}

      <div className="mt-5 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)} className={cn("rounded-full border px-4 py-1.5 text-xs font-semibold", tab === t.id ? "border-primary/50 bg-primary/15 text-primary" : "border-border text-muted-foreground hover:bg-white/10")}>
            {t.label}{" "}
            <span className="num opacity-70">
              {t.id === "rejected" ? counts.REJECT : counts[t.id]}
            </span>
          </button>
        ))}
      </div>

      {error ? <p className="mt-4 rounded-xl border border-loss/40 bg-loss/10 p-3 text-sm text-loss">{error}</p> : null}
      {!error && ready && shown.length === 0 ? (
        <p className="mt-4 rounded-xl border border-border bg-secondary/20 p-4 text-sm text-muted-foreground">
          Nothing here yet. Tokens appear as the worker discovers new launches and fills in their data (first numbers after ~10 seconds, holder data after a minute or two). Nothing is simulated.
        </p>
      ) : null}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[820px] text-xs">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-2 pr-2" />
              <th className="py-2 pr-2">Token</th>
              <th className="py-2 pr-2">Stage</th>
              <th className="py-2 pr-2">Market cap</th>
              <th className="py-2 pr-2">Liquidity</th>
              <th className="py-2 pr-2">5m vol</th>
              <th className="py-2 pr-2">Buyers 5m</th>
              <th className="py-2 pr-2">Score</th>
              <th className="py-2 pr-2">Status</th>
              <th className="py-2">Data</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <Row key={r.token.mint} r={r} solUsd={solUsd} now={now} watched={watch.has(r.token.mint)} onWatch={() => void toggleWatch(r.token.mint)} open={open === r.token.mint} onOpen={() => setOpen(open === r.token.mint ? null : r.token.mint)} />
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string | undefined }) {
  return (
    <div className="rounded-xl border border-border bg-secondary/25 px-3 py-2">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn("num mt-0.5 text-sm font-semibold", tone)}>{value}</p>
    </div>
  );
}

function Row({ r, solUsd, now, watched, onWatch, open, onOpen }: { r: ScannerRow; solUsd: number | null; now: number; watched: boolean; onWatch: () => void; open: boolean; onOpen: () => void }) {
  const { token, state, ev } = r;
  const m = state?.metrics ?? {};
  const usd = (sol: number | null | undefined) => (sol != null && solUsd ? formatCompactUsd(sol * solUsd) : "—");
  const vol = solUsd ? formatCompactUsd(((m.buy_vol_sol_5m ?? 0) + (m.sell_vol_sol_5m ?? 0)) * solUsd) : "—";
  const fresh = freshness(state?.state_at, now);
  const toGrad = state && state.venue === "bonding_curve" && state.vq && state.vt && state.remaining_tokens ? solToGraduate(state.vq, state.vt, state.remaining_tokens) : null;
  return (
    <Fragment>
      <tr className="cursor-pointer border-t border-border/50 hover:bg-white/5" onClick={onOpen}>
        <td className="py-2 pr-2">
          <button type="button" aria-label="Toggle watchlist" onClick={(e) => { e.stopPropagation(); onWatch(); }}>
            <Star className={cn("size-4", watched ? "fill-amber-300 text-amber-300" : "text-muted-foreground")} />
          </button>
        </td>
        <td className="py-2 pr-2">
          <div className="font-semibold">{token.name || "—"} <span className="text-muted-foreground">${token.symbol || "?"}</span></div>
          <button type="button" className="num inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground" onClick={(e) => { e.stopPropagation(); void navigator.clipboard?.writeText(token.mint); }}>
            {shortenAddress(token.mint, 5)} <Copy className="size-3" />
          </button>
        </td>
        <td className="py-2 pr-2">
          {ev.stage.replace("_", " ")}
          {state?.progress_pct != null && state.venue === "bonding_curve" ? <div className="num text-[11px] text-muted-foreground">curve {state.progress_pct.toFixed(1)}%{toGrad != null ? ` · ~${toGrad.toFixed(1)} SOL to go` : ""}</div> : null}
        </td>
        <td className="num py-2 pr-2">{usd(state?.mcap_sol)}</td>
        <td className="num py-2 pr-2">{usd(state?.liquidity_sol)}</td>
        <td className="num py-2 pr-2">{vol}</td>
        <td className="num py-2 pr-2">{m.unique_buyers_5m ?? "—"}</td>
        <td className="num py-2 pr-2 font-semibold">{ev.score}</td>
        <td className="py-2 pr-2"><StatusBadge s={ev.status} /></td>
        <td className={cn("py-2 text-[11px] font-semibold", FRESH_TONE[fresh])}>{fresh}</td>
      </tr>
      {open ? (
        <tr className="border-t border-border/30 bg-secondary/15">
          <td colSpan={10} className="p-3">
            <EvaluationDetails ev={ev} />
          </td>
        </tr>
      ) : null}
    </Fragment>
  );
}
