import { createFileRoute, Link } from "@tanstack/react-router";
import { memo, useCallback, useEffect, useRef, useState } from "react";

import { AccountMenu } from "@/components/AccountMenu";
import { Logo } from "@/components/Logo";
import { CoinTabs, type TabMeta } from "@/components/checker/CoinTabs";
import { CheckForm } from "@/components/checker/CheckForm";
import { DiagnosticsDialog } from "@/components/checker/DiagnosticsDialog";
import { LiveChart } from "@/components/checker/LiveChart";
import { MarketDataCard } from "@/components/checker/MarketDataCard";
import { PotentialChart } from "@/components/checker/PotentialChart";
import { RecentChecks } from "@/components/checker/RecentChecks";
import { ResultCard } from "@/components/checker/ResultCard";
import { TokenHeader } from "@/components/checker/TokenHeader";
import { TargetSection } from "@/components/checker/TargetSection";
import { TokenAnalysis } from "@/components/checker/TokenAnalysis";
import { WalletTracker } from "@/components/checker/WalletTracker";
import { useProfitChecker } from "@/hooks/useProfitChecker";
import { getFxRate, getSolPrice } from "@/lib/market-data.functions";
import {
  loadTabState,
  MAX_TABS,
  newTabId,
  saveTabState,
  type SavedInputs,
  type SavedTab,
} from "@/lib/tabs";
import { formatInr } from "@/lib/profit";
import { parseLiveMessage, setLiveMcs } from "@/lib/live-mc";
import { parsePositions, toInputs, type ExtPosition } from "@/lib/extension-sync";

const TITLE = "Pilot — Solana Memecoin Profit Tracker (Live INR P/L)";
const DESCRIPTION =
  "Paste a Solana contract address, enter your SOL investment and buy market cap, and track live profit in INR, ROI and target market-cap values.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://memcoin-profit-tracker.lovable.app/" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: "https://memcoin-profit-tracker.lovable.app/" }],
  }),
  component: Index,
});

function Index() {
  return <CoinsPage />;
}

type PanelProps = {
  id: string;
  initial: Partial<SavedInputs>;
  active: boolean;
  currency: string;
  setCurrency: (v: string) => void;
  onInputs: (id: string, inputs: SavedInputs) => void;
  onMeta: (id: string, meta: TabMeta) => void;
};

/** One coin: its own inputs, live data and chart. */
const CheckerPanel = memo(function CheckerPanel({
  id,
  initial,
  active,
  currency,
  setCurrency,
  onInputs,
  onMeta,
}: PanelProps) {
  const c = useProfitChecker({
    initial,
    active,
    currency,
    setCurrency,
    onInputs: (i) => onInputs(id, i),
    onMeta: (m) => onMeta(id, m),
  });
  const [tick, setTick] = useState(0);

  // Drives the "updated x ago" labels.
  useEffect(() => {
    const t = window.setInterval(() => setTick((n) => n + 1), 5000);
    return () => window.clearInterval(t);
  }, []);

  return (
    <div>
      <div className="mt-3">
        <TokenHeader
          token={c.token}
          ca={c.ca}
          currency={c.displayCurrency}
          fxRates={c.fxRates}
          athMc={c.athMc}
          athResult={c.athResult}
          buyMarketCap={c.buyMarketCap}
          enteredAt={c.enteredAt}
          onSetEnteredAt={c.setEnteredAt}
        />
      </div>
      <div className="mt-3 flex justify-end">
        <DiagnosticsDialog
            ca={c.ca}
            amount={c.amount}
            amountUnit={c.amountUnit}
            buyMcInput={c.buyMcInput}
            buyMcUnit={c.buyMcUnit}
            token={c.token}
            loading={c.loading}
            refreshing={c.refreshing}
            error={c.error}
            lastUpdated={c.lastUpdated}
            refreshInterval={c.refreshInterval}
            solPrice={c.solPrice}
            usdInr={c.usdInr}
            solInvested={c.solInvested}
            buyMarketCap={c.buyMarketCap}
            currentMarketCap={c.currentMarketCap}
            calculationReady={Boolean(c.result)}
          />
      </div>

      <div className="mt-3 grid items-start gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.6fr)]">
        {/* Left: position form + token */}
        <div className="space-y-5">
          <CheckForm
            ca={c.ca}
            setCa={c.setCa}
            amount={c.amount}
            setAmount={c.setAmount}
            amountUnit={c.amountUnit}
            setAmountUnit={c.setAmountUnit}
            buyMcInput={c.buyMcInput}
            setBuyMcInput={c.setBuyMcInput}
            buyMcUnit={c.buyMcUnit}
            setBuyMcUnit={c.setBuyMcUnit}
            targetMcInput={c.targetMcInput}
            setTargetMcInput={c.setTargetMcInput}
            targetMcUnit={c.targetMcUnit}
            setTargetMcUnit={c.setTargetMcUnit}
            buyPriorityFee={c.buyPriorityFee}
            setBuyPriorityFee={c.setBuyPriorityFee}
            buyBribeFee={c.buyBribeFee}
            setBuyBribeFee={c.setBuyBribeFee}
            sellPriorityFee={c.sellPriorityFee}
            setSellPriorityFee={c.setSellPriorityFee}
            sellBribeFee={c.sellBribeFee}
            setSellBribeFee={c.setSellBribeFee}
            buyMarketCap={c.buyMarketCap}
            solInvested={c.solInvested}
            solPrice={c.solPrice}
            loading={c.loading}
            error={c.error}
            onCheck={c.check}
            onPaste={() => void c.pasteFromClipboard()}
          />
          {c.token ? (
            <MarketDataCard
              token={c.token}
              solPrice={c.solPrice}
              usdInr={c.usdInr}
              lastUpdated={c.lastUpdated}
              refreshing={c.refreshing}
              refreshInterval={c.refreshInterval}
              setRefreshInterval={c.setRefreshInterval}
              onRefresh={c.refreshNow}
              onCopy={(v, label) => void c.copy(v, label)}
              tick={tick}
            />
          ) : null}
        </div>

        {/* Right: hero profit, stats, progress */}
        <div className="space-y-5">
          {c.result && c.currentMarketCap && c.buyMarketCap && c.token ? (
            <ResultCard
              result={c.result}
              currentMarketCap={c.currentMarketCap}
              buyMarketCap={c.buyMarketCap}
              marketCapMetric={c.token.marketCapMetric}
              usdInr={c.usdInr}
              fxRates={c.fxRates}
              displayCurrency={c.displayCurrency}
              setDisplayCurrency={c.setDisplayCurrency}
              feeSol={c.feeSol}
              solPrice={c.solPrice}
              targets={c.targets}
              chartSlot={
                c.token.pairAddress ? (
                  <LiveChart
                    pairAddress={c.token.pairAddress}
                    paused={!active}
                    mint={c.token.address}
                    solPriceUsd={c.solPrice}
                    priceUsd={c.token.priceUsd}
                    currentMarketCap={c.currentMarketCap}
                    entryMarketCap={c.buyMarketCap}
                    targetMarketCap={c.customTargetRow ? c.customTargetRow.targetMarketCap : null}
                  />
                ) : null
              }
               expectedTargetRow={c.customTargetRow}
              refreshInterval={c.refreshInterval}
              setRefreshInterval={c.setRefreshInterval}
              refreshing={c.refreshing}
              onRefresh={c.refreshNow}
              lastUpdated={c.lastUpdated}
              tick={tick}
            />
          ) : (
            <section className="glass rounded-2xl p-5 text-center">
              <p className="text-sm font-semibold">Live Position</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Enter a CA, your SOL amount and entry market cap — your estimated profit in INR, USD
                and SOL appears here and refreshes automatically from DEX Screener.
              </p>
            </section>
          )}

          {c.targets.length > 0 ? (
            <TargetSection
              targets={c.targets}
              customTargetRow={c.customTargetRow}
              usdInr={c.usdInr}
              feeSol={c.feeSol}
            />
          ) : null}
        </div>
      </div>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
        <WalletTracker usdInr={c.usdInr} onTrack={c.trackTrade} tick={tick} />
        {c.targets.length > 0 && c.buyMarketCap ? (
          <PotentialChart buyMarketCap={c.buyMarketCap} targets={c.targets} />
        ) : null}
      </div>

      <section className="mt-4 rounded-xl border border-chart-4/35 bg-chart-4/10 p-4 text-[11px] leading-relaxed text-muted-foreground">
        <p className="font-semibold text-chart-4">⚠️ Estimated Value</p>
        <p className="mt-1">
          Your estimated profit is calculated using market-cap movement. Actual sell value can be
          lower because of liquidity, price impact, slippage, trading fees, and changing market
          conditions. Market cap does not equal the amount of money available to sell.
        </p>
        <p className="mt-1.5">
          INR values use a live USD/INR rate. This tool shows market data and estimates only — it is
          not financial advice.
        </p>
      </section>
    </div>
  );
});

function CoinsPage() {
  const [ready, setReady] = useState(false);
  const [tabs, setTabs] = useState<SavedTab[]>([{ id: "first", inputs: {} }]);
  const [activeId, setActiveId] = useState("first");
  const [currency, setCurrency] = useState("INR");
  const [meta, setMeta] = useState<Record<string, TabMeta | undefined>>({});
  const [solPrice, setSolPrice] = useState<number | null>(null);
  const [usdInr, setUsdInr] = useState<number | null>(null);

  const [revs, setRevs] = useState<Record<string, number>>({});
  const [extOn, setExtOn] = useState(false);
  const inputsRef = useRef<Record<string, SavedInputs>>({});
  const readyRef = useRef(false);
  readyRef.current = ready;
  const stateRef = useRef({ tabs, activeId, currency });
  stateRef.current = { tabs, activeId, currency };
  const saveTimer = useRef<number | undefined>(undefined);

  // Restore saved tabs after mount (keeps server and first client render identical).
  useEffect(() => {
    const saved = loadTabState();
    if (saved) {
      setTabs(saved.tabs);
      setActiveId(saved.activeId);
      setCurrency(saved.currency);
    }
    setReady(true);
  }, []);

  const persist = useCallback(() => {
    const st = stateRef.current;
    saveTabState({
      tabs: st.tabs.map((t) => ({ id: t.id, inputs: inputsRef.current[t.id] ?? t.inputs })),
      activeId: st.activeId,
      currency: st.currency,
    });
  }, []);

  useEffect(() => {
    if (ready) persist();
  }, [ready, tabs, activeId, currency, persist]);

  const onInputs = useCallback(
    (id: string, inputs: SavedInputs) => {
      inputsRef.current[id] = inputs;
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(persist, 300);
    },
    [persist],
  );
  const onMeta = useCallback((id: string, m: TabMeta) => {
    setMeta((prev) => {
      const p = prev[id];
      return p && p.label === m.label && p.roi === m.roi ? prev : { ...prev, [id]: m };
    });
  }, []);

  // Shared header numbers (SOL price + USD/INR).
  useEffect(() => {
    let cancelled = false;
    const sol = async () => {
      const r = await getSolPrice({});
      if (!cancelled && r.ok) setSolPrice(r.priceUsd);
    };
    const fx = async () => {
      const r = await getFxRate({});
      if (!cancelled && r.ok) setUsdInr(r.usdInr);
    };
    void sol();
    void fx();
    const a = window.setInterval(() => void sol(), 60_000);
    const b = window.setInterval(() => void fx(), 300_000);
    return () => {
      cancelled = true;
      window.clearInterval(a);
      window.clearInterval(b);
    };
  }, []);

  // Positions pushed by the Axiom browser extension: create or update the matching coin tab.
  const pendingExt = useRef<ExtPosition[] | null>(null);
  const lastExt = useRef<Record<string, string>>({});
  const applyExt = useCallback((list: ExtPosition[]) => {
    for (const p of list) {
      const sig = `${p.mint}|${p.amount}|${p.unit}|${p.entryMc}`;
      if (lastExt.current[p.mint] === sig) continue;
      lastExt.current[p.mint] = sig;
      const patch = toInputs(p);
      const st = stateRef.current;
      const curCa = (t: SavedTab) => (inputsRef.current[t.id]?.ca ?? t.inputs.ca ?? "").trim();
      const existing = st.tabs.find((t) => curCa(t) === p.mint);
      if (existing) {
        const merged = { ...(inputsRef.current[existing.id] ?? existing.inputs), ...patch } as SavedInputs;
        inputsRef.current[existing.id] = merged;
        setTabs((ts) => ts.map((t) => (t.id === existing.id ? { ...t, inputs: merged } : t)));
        setRevs((r) => ({ ...r, [existing.id]: (r[existing.id] ?? 0) + 1 }));
        continue;
      }
      const blank = st.tabs.find((t) => !curCa(t));
      if (blank) {
        const merged = { ...(inputsRef.current[blank.id] ?? blank.inputs), ...patch } as SavedInputs;
        inputsRef.current[blank.id] = merged;
        setTabs((ts) => ts.map((t) => (t.id === blank.id ? { ...t, inputs: merged } : t)));
        setRevs((r) => ({ ...r, [blank.id]: (r[blank.id] ?? 0) + 1 }));
        setActiveId(blank.id);
      } else if (st.tabs.length < MAX_TABS) {
        const id = newTabId();
        inputsRef.current[id] = patch as SavedInputs;
        setTabs((ts) => [...ts, { id, inputs: patch }]);
        setActiveId(id);
      }
    }
  }, []);
  useEffect(() => {
    if (ready && pendingExt.current) {
      applyExt(pendingExt.current);
      pendingExt.current = null;
    }
  }, [ready, applyExt]);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== window.location.origin) return;
      const d = e.data as { source?: string; type?: string } | null;
      if (d?.source === "profit-pal-ext" && d.type === "ready") setExtOn(true);
      const liveNow = parseLiveMessage(e.data);
      if (Object.keys(liveNow).length) {
        setLiveMcs(liveNow);
        setExtOn(true);
        return;
      }
      const list = parsePositions(e.data);
      if (!list.length) return;
      setExtOn(true);
      if (!readyRef.current) pendingExt.current = list;
      else applyExt(list);
    };
    window.addEventListener("message", onMsg);
    window.postMessage({ source: "profit-pal-app", type: "hello" }, window.location.origin);
    return () => window.removeEventListener("message", onMsg);
  }, [applyExt]);

  const addTab = useCallback(() => {
    if (stateRef.current.tabs.length >= MAX_TABS) return;
    const id = newTabId();
    setTabs((t) => [...t, { id, inputs: {} }]);
    setActiveId(id);
  }, []);

  const closeTab = useCallback((id: string) => {
    const st = stateRef.current;
    const hasData = Boolean((inputsRef.current[id]?.ca ?? st.tabs.find((t) => t.id === id)?.inputs.ca)?.trim());
    if (hasData && !window.confirm("Close this coin tab? Its inputs will be lost.")) return;
    delete inputsRef.current[id];
    setMeta((m) => {
      const { [id]: _gone, ...rest } = m;
      return rest;
    });
    if (st.tabs.length === 1) {
      const fresh = newTabId();
      setTabs([{ id: fresh, inputs: {} }]);
      setActiveId(fresh);
      return;
    }
    const i = st.tabs.findIndex((t) => t.id === id);
    const next = st.tabs[i + 1] ?? st.tabs[i - 1];
    setTabs(st.tabs.filter((t) => t.id !== id));
    if (st.activeId === id && next) setActiveId(next.id);
  }, []);

  return (
    <main className="mx-auto w-full max-w-7xl px-4 pb-16 pt-8 sm:px-6 sm:pt-12">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Logo size={40} />
          <div>
            <h1 className="font-display text-lg font-extrabold leading-tight tracking-tight">
              Pilot
            </h1>
            <p className="text-xs text-muted-foreground">Solana memecoin profit checker</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AccountMenu />
          <Link
            to="/scanner"
            className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3.5 py-2 text-xs font-semibold text-primary hover:bg-primary/20"
          >
            📡 Scanner
          </Link>
          <Link
            to="/highs"
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/30 bg-amber-300/10 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-300/20"
          >
            🏆 All-time highs
          </Link>
          <span className="num inline-flex items-center gap-2 rounded-full border border-border bg-white/5 px-3.5 py-2 text-xs text-muted-foreground">
            <span className="size-2 rounded-full bg-profit shadow-[0_0_10px_var(--color-profit)]" />
            {solPrice && usdInr
              ? `Live · 1 SOL = ${formatInr(solPrice * usdInr)} · $${solPrice.toFixed(2)}`
              : "Loading live SOL price…"}
          </span>
          <div
            role="group"
            aria-label="Display currency"
            className="flex rounded-full border border-border bg-white/5 p-1 text-xs font-semibold"
          >
            {["INR", "USD", "SOL"].map((code) => (
              <button
                key={code}
                type="button"
                aria-pressed={currency === code}
                onClick={() => setCurrency(code)}
                className={
                  currency === code
                    ? "rounded-full bg-gradient-brand px-4 py-1.5 text-primary-foreground"
                    : "rounded-full px-4 py-1.5 text-muted-foreground hover:text-foreground"
                }
              >
                {code}
              </button>
            ))}
          </div>
        </div>
      </header>

      {extOn ? (
        <p className="mt-3 inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Axiom extension connected — positions sync here automatically
        </p>
      ) : null}
      <div className="mt-5">
        <CoinTabs
          tabs={tabs.map((t) => ({ id: t.id, ca: inputsRef.current[t.id]?.ca ?? t.inputs.ca ?? "" }))}
          activeId={activeId}
          meta={meta}
          onSelect={setActiveId}
          onAdd={addTab}
          onClose={closeTab}
        />
      </div>

      {ready
        ? tabs.map((t) => (
            <div
              key={`${t.id}:${revs[t.id] ?? 0}`}
              role="tabpanel"
              id={`coin-panel-${t.id}`}
              aria-labelledby={`coin-tab-${t.id}`}
              className={t.id === activeId ? "" : "hidden"}
            >
              <CheckerPanel
                id={t.id}
                initial={t.inputs}
                active={t.id === activeId}
                currency={currency}
                setCurrency={setCurrency}
                onInputs={onInputs}
                onMeta={onMeta}
              />
            </div>
          ))
        : null}
    </main>
  );
}
