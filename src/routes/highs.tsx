import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Check, Copy, RotateCcw, Trash2, Trophy } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { AccountMenu } from "@/components/AccountMenu";
import { getFxRate, getSolPrice } from "@/lib/market-data.functions";
import { removeHigh, resetHighs, useHighs } from "@/lib/highs";
import { formatCompactUsd, formatInr, formatUsd, timeAgo } from "@/lib/profit";

export const Route = createFileRoute("/highs")({
  head: () => ({
    meta: [{ title: "Peak profits · Pilot" }, { name: "robots", content: "noindex" }],
  }),
  component: HighsPage,
});

function CopyCa({ ca }: { ca: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label="Copy contract address"
      title={ca}
      onClick={() => {
        void navigator.clipboard?.writeText(ca).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 1200);
        });
      }}
      className="inline-flex items-center gap-1 rounded-md border border-white/10 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:bg-white/10"
    >
      {ca.slice(0, 4)}…{ca.slice(-4)}
      {done ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
    </button>
  );
}

function HighsPage() {
  const highs = useHighs();
  const [usdInr, setUsdInr] = useState<number | null>(null);
  const [solUsd, setSolUsd] = useState<number | null>(null);
  const [mounted, setMounted] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    setMounted(true);
    let off = false;
    void getFxRate({}).then((r) => {
      if (!off && r.ok) setUsdInr(r.usdInr);
    });
    const loadSol = () =>
      void getSolPrice({}).then((r) => {
        if (!off && r.ok) setSolUsd(r.priceUsd);
      });
    loadSol();
    const sp = window.setInterval(loadSol, 60_000);
    const t = window.setInterval(() => setTick((n) => n + 1), 30_000);
    return () => {
      off = true;
      window.clearInterval(t);
      window.clearInterval(sp);
    };
  }, []);

  const rows = useMemo(
    () =>
      Object.values(highs.entries).sort(
        (a, b) => (b.peakProfitUsd ?? -1) - (a.peakProfitUsd ?? -1) || b.updatedAt - a.updatedAt,
      ),
    [highs],
  );
  const total = rows.reduce((sum, r) => sum + Math.max(0, r.peakProfitUsd ?? 0), 0);
  const investedSol = rows.reduce((sum, r) => sum + (r.solInvested ?? 0), 0);
  const investedUsd = solUsd ? investedSol * solUsd : null;
  const roi = investedUsd && investedUsd > 0 ? (total / investedUsd) * 100 : null;
  const winners = rows.filter((r) => (r.peakProfitUsd ?? 0) > 0).length;
  const inr = (usd: number) => (usdInr ? formatInr(usd * usdInr) : formatUsd(usd));

  const onReset = () => {
    if (window.confirm("Reset all-time highs for every coin? The total goes back to zero.")) resetHighs();
  };

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Back to coins
        </Link>
        <div className="flex flex-wrap items-center gap-2">
        <AccountMenu />
        <button
          type="button"
          onClick={onReset}
          disabled={!mounted || rows.length === 0}
          className="inline-flex items-center gap-2 rounded-full border border-red-400/40 px-4 py-2 text-sm font-semibold text-red-300 hover:bg-red-400/10 disabled:opacity-40"
        >
          <RotateCcw className="size-4" /> Reset all
        </button>
        </div>
      </header>

      <section className="glass mt-5 rounded-3xl p-6 sm:p-8" aria-label="Total peak profit since entry">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-200/80">
          <Trophy className="size-4 text-amber-300" aria-hidden /> Total peak profit since entry
        </div>
        <div className="font-display mt-3 whitespace-nowrap text-5xl font-extrabold leading-none text-emerald-300 sm:text-6xl">
          {mounted ? inr(total) : "—"}
        </div>
        <div className="mt-5 flex flex-wrap gap-x-10 gap-y-3 border-t border-white/10 pt-4">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Total invested</div>
            <div className="font-display text-2xl font-bold">
              {mounted && investedUsd !== null ? inr(investedUsd) : "—"}
            </div>
            <div className="text-xs text-muted-foreground">{mounted ? `${investedSol.toFixed(investedSol < 10 ? 3 : 2)} SOL` : ""}</div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Peak return</div>
            <div className="font-display text-2xl font-bold text-emerald-300">
              {mounted && roi !== null ? `${roi >= 0 ? "+" : ""}${roi.toFixed(0)}%` : "—"}
            </div>
            <div className="text-xs text-muted-foreground">on what you put in</div>
          </div>
        </div>
        <div className="mt-4 text-sm text-muted-foreground">
          {mounted ? `${formatUsd(total)} · ${winners} winning ${winners === 1 ? "coin" : "coins"} of ${rows.length} tracked` : ""}
          {mounted && highs.since ? ` · counting since ${new Date(highs.since).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Each coin counts the profit your position would have made at its highest market cap since you entered that trade. Stored in this browser only.
        </p>
      </section>

      <section className="mt-5 space-y-3" aria-label="Coins">
        {mounted && rows.length === 0 ? (
          <div className="glass rounded-2xl p-8 text-center text-sm text-muted-foreground">
            No coins yet. Check a coin on the main page and its all-time high will appear here.
          </div>
        ) : null}
        {rows.map((r) => (
          <article key={r.mint} className="glass flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4">
            <div className="flex min-w-0 items-center gap-3">
              {r.imageUrl ? (
                <img src={r.imageUrl} alt="" className="size-10 shrink-0 rounded-full object-cover" />
              ) : (
                <div className="font-display grid size-10 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-emerald-300">
                  {r.symbol.slice(0, 1)}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="font-display truncate text-lg font-bold">{r.name}</span>
                  <span className="text-xs text-muted-foreground">${r.symbol}</span>
                </div>
                <div className="mt-0.5 flex items-center gap-2">
                  <CopyCa ca={r.mint} />
                  <span className="text-[11px] text-muted-foreground">{timeAgo(r.updatedAt)}</span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Peak MC</div>
                <div className="font-semibold">{formatCompactUsd(r.athMc)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Invested</div>
                <div className="font-semibold">
                  {r.solInvested && solUsd ? inr(r.solInvested * solUsd) : "—"}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Your entry</div>
                <div className="font-semibold">{r.buyMc ? formatCompactUsd(r.buyMc) : "—"}</div>
              </div>
              <div className="min-w-[110px] text-right">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Peak profit</div>
                {r.peakProfitUsd === null ? (
                  <div className="text-muted-foreground">no position</div>
                ) : r.peakProfitUsd > 0 ? (
                  <div className="font-display text-lg font-bold text-emerald-300">
                    {inr(r.peakProfitUsd)}{" "}
                    <span className="text-xs font-semibold text-emerald-300/80">({(r.peakMultiple ?? 0).toFixed(1)}x)</span>
                  </div>
                ) : (
                  <div className="text-muted-foreground">never above entry</div>
                )}
              </div>
              <button
                type="button"
                aria-label={`Remove ${r.name}`}
                title="Remove this coin"
                onClick={() => removeHigh(r.mint)}
                className="rounded-md p-2 text-muted-foreground hover:bg-white/10 hover:text-red-300"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}
