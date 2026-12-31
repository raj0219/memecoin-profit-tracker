import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getDataSource } from "@/lib/data-source";
import { useLiveMc } from "@/lib/live-mc";
import { fetchPeakPriceSince } from "@/lib/ath";
import { getHigh, recordHigh } from "@/lib/highs";
import { toast } from "sonner";

import {
  getFxRate,
  getSolPrice,
  getTokenData,
  type TokenData,
  type WalletTrade,
} from "@/lib/market-data.functions";
import {
  calculateProfit,
  calculateTargetValue,
  DEFAULT_TARGETS,
  formatCompactUsd,
  isValidSolanaAddress,
  parseCompactNumber,
  sumFees,
  type ProfitResult,
  type TargetRow,
  type TradeFees,
} from "@/lib/profit";
import { clearHistory, loadHistory, saveHistoryEntry, type HistoryEntry } from "@/lib/history";
import type { SavedInputs } from "@/lib/tabs";

export type AmountUnit = "SOL" | "USD";
export type MarketCapUnit = "K" | "M" | "B";
export type RefreshOption = 0 | 2 | 3 | 5 | 15 | 30 | 60 | 300;

const CACHE_TTL = 8_000;
const FX_TTL = 300_000;
const SOL_TTL = 60_000;

export type CheckerOptions = {
  /** Restored inputs (multi-coin tabs). */
  initial?: Partial<SavedInputs>;
  /** Called whenever the form inputs change, so a tab can be saved. */
  onInputs?: (inputs: SavedInputs) => void;
  /** Called when the tab's label / ROI change, for the tab bar. */
  onMeta?: (meta: { label: string | null; roi: number | null }) => void;
  /** Only the visible tab owns the browser title. */
  active?: boolean;
  /** Currency shared across tabs. */
  currency?: string;
  setCurrency?: (v: string) => void;
};

export function useProfitChecker(options: CheckerOptions = {}) {
  const init = options.initial ?? {};
  const [ca, setCa] = useState(init.ca ?? "");
  const [amount, setAmount] = useState(init.amount ?? "");
  const [amountUnit, setAmountUnit] = useState<AmountUnit>(init.amountUnit ?? "SOL");
  const [buyMcInput, setBuyMcInput] = useState(init.buyMcInput ?? "");
  const [buyMcUnit, setBuyMcUnit] = useState<MarketCapUnit>(init.buyMcUnit ?? "K");
  const [targetMcInput, setTargetMcInput] = useState(init.targetMcInput ?? "");
  const [targetMcUnit, setTargetMcUnit] = useState<MarketCapUnit>(init.targetMcUnit ?? "M");
  const [buyPriorityFee, setBuyPriorityFee] = useState(init.buyPriorityFee ?? "");
  const [buyBribeFee, setBuyBribeFee] = useState(init.buyBribeFee ?? "");
  const [sellPriorityFee, setSellPriorityFee] = useState(init.sellPriorityFee ?? "");
  const [sellBribeFee, setSellBribeFee] = useState(init.sellBribeFee ?? "");
  const optsRef = useRef(options);
  optsRef.current = options;
  const isActive = options.active !== false;

  const [token, setToken] = useState<TokenData | null>(null);
  const [solPrice, setSolPrice] = useState<number | null>(null);
  const [usdInr, setUsdInr] = useState<number | null>(null);
  const [fxRates, setFxRates] = useState<Record<string, number>>({ USD: 1 });
  const [ownCurrency, setOwnCurrency] = useState("INR");
  const displayCurrency = options.currency ?? ownCurrency;
  const setDisplayCurrency = options.setCurrency ?? setOwnCurrency;
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [refreshInterval, setRefreshInterval] = useState<RefreshOption>(3);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const lastFetch = useRef<{ ca: string; at: number }>({ ca: "", at: 0 });
  const inFlightAddresses = useRef(new Set<string>());
  const reqId = useRef(0);
  const fxFetchedAt = useRef(0);
  const pinnedPair = useRef<{ ca: string; pairAddress: string }>({ ca: "", pairAddress: "" });

  useEffect(() => {
    setHistory(loadHistory());
  }, []);

  // Refresh conversion rates independently so token lookups never wait on them.
  useEffect(() => {
    let cancelled = false;
    const updateSolPrice = async () => {
      const result = await getSolPrice({});
      if (!cancelled && result.ok) setSolPrice(result.priceUsd);
    };
    const updateFxRates = async () => {
      if (fxFetchedAt.current && Date.now() - fxFetchedAt.current < FX_TTL) return;
      const result = await getFxRate({});
      if (!cancelled && result.ok) {
        setUsdInr(result.usdInr);
        setFxRates(result.rates);
        fxFetchedAt.current = Date.now();
      }
    };
    void updateSolPrice();
    void updateFxRates();
    const solTimer = window.setInterval(() => void updateSolPrice(), SOL_TTL);
    const fxTimer = window.setInterval(() => void updateFxRates(), FX_TTL);
    return () => {
      cancelled = true;
      window.clearInterval(solTimer);
      window.clearInterval(fxTimer);
    };
  }, []);

  const buyMarketCap = useMemo(
    () => parseCompactNumber(`${buyMcInput}${buyMcUnit}`),
    [buyMcInput, buyMcUnit],
  );
  const amountValue = useMemo(() => {
    const n = Number.parseFloat(amount.replace(/,/g, ""));
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [amount]);

  const solInvested = useMemo(() => {
    if (amountValue === null) return null;
    if (amountUnit === "SOL") return amountValue;
    if (!solPrice) return null;
    return amountValue / solPrice;
  }, [amountValue, amountUnit, solPrice]);

  const parseFee = (raw: string) => {
    const value = Number.parseFloat(raw.replace(/,/g, ""));
    return Number.isFinite(value) && value > 0 ? value : 0;
  };
  const fees: TradeFees = useMemo(
    () => ({
      buyPriority: parseFee(buyPriorityFee),
      buyBribe: parseFee(buyBribeFee),
      sellPriority: parseFee(sellPriorityFee),
      sellBribe: parseFee(sellBribeFee),
    }),
    [buyPriorityFee, buyBribeFee, sellPriorityFee, sellBribeFee],
  );
  const feeSol = useMemo(() => sumFees(fees), [fees]);

  const axiomLive = useLiveMc(token?.address);
  const dexMarketCap = token ? (token.marketCap ?? token.fdv ?? null) : null;
  // Prefer the market cap pushed live from the Axiom page when it is fresh.
  const useAxiom = !!axiomLive && Date.now() - axiomLive.at < 8_000;
  const currentMarketCap = useAxiom && axiomLive ? axiomLive.mc : dexMarketCap;

  // Peak market cap SINCE ENTRY (not the coin's lifetime high): starts when this trade starts.
  const [athMc, setAthMc] = useState<number | null>(null);
  const [enteredAt, setEnteredAtState] = useState<number | null>(null);
  const athMint = token?.address ?? null;
  const curMcRef = useRef<number | null>(null);
  curMcRef.current = currentMarketCap;

  // Resume the saved trade, or start a new one when the entry market cap changes.
  useEffect(() => {
    if (!athMint || !buyMarketCap || buyMarketCap <= 0) {
      setAthMc(null);
      setEnteredAtState(null);
      return;
    }
    const e = getHigh(athMint);
    if (e && e.enteredAt && e.buyMc && Math.abs(e.buyMc / buyMarketCap - 1) < 0.005) {
      setEnteredAtState(e.enteredAt);
      setAthMc(e.athMc);
    } else {
      setEnteredAtState(Date.now());
      setAthMc(curMcRef.current);
    }
  }, [athMint, buyMarketCap]);

  useEffect(() => {
    if (!enteredAt || !currentMarketCap) return;
    if (athMc === null || currentMarketCap > athMc) setAthMc(currentMarketCap);
  }, [enteredAt, currentMarketCap, athMc]);

  // Fill in what happened between entry and now (matters when you enter a trade after buying, or reload).
  const athPool = token?.pairAddress ?? "";
  useEffect(() => {
    if (!athMint || !athPool || !enteredAt || !token?.priceUsd || !dexMarketCap) return;
    const ratio = dexMarketCap / token.priceUsd;
    const ctl = new AbortController();
    void fetchPeakPriceSince(athPool, enteredAt, ctl.signal).then((peak) => {
      if (!peak) return;
      const mc = peak * ratio;
      setAthMc((cur) => (cur !== null && cur >= mc ? cur : mc));
    });
    return () => ctl.abort();
    // dexMarketCap / priceUsd are read once per entry time on purpose
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [athMint, athPool, enteredAt, !!token?.priceUsd && !!dexMarketCap]);

  /** Fix the entry time (e.g. you bought 20 minutes before entering it here). */
  const setEnteredAt = useCallback((ts: number) => {
    if (!Number.isFinite(ts) || ts > Date.now()) return;
    setEnteredAtState(ts);
    setAthMc(curMcRef.current);
  }, []);

  const result: ProfitResult | null = useMemo(() => {
    if (!solInvested || !buyMarketCap || !currentMarketCap || !solPrice) return null;
    return calculateProfit({ solInvested, buyMarketCap, currentMarketCap, solPriceUsd: solPrice, fees });
  }, [solInvested, buyMarketCap, currentMarketCap, solPrice, fees]);

  const athResult: ProfitResult | null = useMemo(() => {
    if (!solInvested || !buyMarketCap || !athMc || !solPrice) return null;
    return calculateProfit({ solInvested, buyMarketCap, currentMarketCap: athMc, solPriceUsd: solPrice, fees });
  }, [solInvested, buyMarketCap, athMc, solPrice, fees]);

  // Keep the "All-time highs" page in sync.
  useEffect(() => {
    if (!token || !athMc || !enteredAt) return;
    const reached = !!athResult && buyMarketCap !== null && athMc > buyMarketCap;
    recordHigh({
      mint: token.address,
      symbol: token.symbol,
      name: token.name,
      imageUrl: token.imageUrl,
      pairAddress: token.pairAddress,
      athMc,
      enteredAt,
      buyMc: buyMarketCap ?? null,
      solInvested: solInvested ?? null,
      peakProfitUsd: athResult ? (reached ? athResult.profitUsd : 0) : null,
      peakMultiple: athResult ? (reached ? athResult.multiplier : 0) : null,
    });
  }, [token, athMc, enteredAt, athResult, buyMarketCap, solInvested]);

  const targets: TargetRow[] = useMemo(() => {
    if (!solInvested || !buyMarketCap || !solPrice) return [];
    return DEFAULT_TARGETS.map((t) =>
      calculateTargetValue(t, { solInvested, buyMarketCap, solPriceUsd: solPrice, fees }),
    );
  }, [solInvested, buyMarketCap, solPrice, fees]);

  const customTargetMc = useMemo(
    () => parseCompactNumber(`${targetMcInput}${targetMcUnit}`),
    [targetMcInput, targetMcUnit],
  );
  const customTargetRow: TargetRow | null = useMemo(() => {
    if (!customTargetMc || !solInvested || !buyMarketCap || !solPrice) return null;
    return calculateTargetValue(customTargetMc, {
      solInvested,
      buyMarketCap,
      solPriceUsd: solPrice,
      fees,
    });
  }, [customTargetMc, solInvested, buyMarketCap, solPrice, fees]);

  const runFetch = useCallback(
    async (mode: "check" | "refresh" | "auto") => {
      const address = ca.trim();
      if (!isValidSolanaAddress(address)) {
        if (mode === "check") setError("Invalid Solana token address.");
        return;
      }
      if (mode === "check") {
        if (!amountValue) {
          setError("Enter how much you invested.");
          return;
        }
        if (!buyMarketCap) {
          setError("Enter the market cap you bought at (e.g. 53K).");
          return;
        }
        const now = Date.now();
        if (token && lastFetch.current.ca === address && now - lastFetch.current.at < CACHE_TTL) {
          setError(null);
          return;
        }
      }

      if (inFlightAddresses.current.has(address)) return;
      inFlightAddresses.current.add(address);

      // Abort-previous semantics: only the newest request may commit state.
      const id = ++reqId.current;
      const stale = () => id !== reqId.current;

      if (mode !== "refresh") setLoading(true);
      else setRefreshing(true);
      setError(null);
      try {
        const pinned = pinnedPair.current.ca === address ? pinnedPair.current.pairAddress : "";
        const tokenRes = await getTokenData({ data: { ca: address, pairAddress: pinned, source: getDataSource() } });
        if (stale()) return;

        if (!tokenRes.ok) {
          setError(tokenRes.error);
          return;
        }
        // Pin the chosen pair for the rest of the session (unless it goes invalid).
        if (tokenRes.token.pairAddress) {
          pinnedPair.current = { ca: address, pairAddress: tokenRes.token.pairAddress };
        }

        setToken(tokenRes.token);
        setLastUpdated(tokenRes.token.fetchedAt);
        lastFetch.current = { ca: address, at: Date.now() };

        if (tokenRes.token.marketCap === null && tokenRes.token.fdv === null) {
          setError("Market cap unavailable for this pair right now.");
        }
      } catch {
        if (!stale()) setError("Market data temporarily unavailable");
      } finally {
        inFlightAddresses.current.delete(address);
        if (!stale()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [ca, amountValue, buyMarketCap, token],
  );

  // Debounced auto-fetch: typing/pasting a CA loads market data without a click.
  useEffect(() => {
    const address = ca.trim();
    if (!isValidSolanaAddress(address)) return;
    if (lastFetch.current.ca === address && Date.now() - lastFetch.current.at < CACHE_TTL) return;
    const id = window.setTimeout(() => void runFetch("auto"), 250);
    return () => window.clearTimeout(id);
  }, [ca, runFetch]);

  // A new contract address invalidates the pinned pair.
  useEffect(() => {
    const address = ca.trim();
    if (pinnedPair.current.ca && pinnedPair.current.ca !== address) {
      pinnedPair.current = { ca: "", pairAddress: "" };
      setToken(null);
      setLastUpdated(null);
    }
  }, [ca]);


  const check = useCallback(() => void runFetch("check"), [runFetch]);
  const refreshNow = useCallback(() => void runFetch("refresh"), [runFetch]);

  // Persist a history entry whenever a fresh successful calculation lands.
  const savedKey = useRef("");
  useEffect(() => {
    if (!token || !result || !solInvested || !buyMarketCap || !currentMarketCap || !lastUpdated)
      return;
    const key = `${token.address}:${buyMarketCap}:${lastUpdated}`;
    if (savedKey.current === key) return;
    savedKey.current = key;
    setHistory(
      saveHistoryEntry({
        id: key,
        ca: token.address,
        symbol: token.symbol,
        buyMarketCap,
        currentMarketCap,
        solInvested,
        currentUsd: result.currentUsd,
        profitUsd: result.profitUsd,
        checkedAt: lastUpdated,
      }),
    );
  }, [token, result, solInvested, buyMarketCap, currentMarketCap, lastUpdated]);

  // Auto refresh of the live position.
  useEffect(() => {
    if (!refreshInterval || !token) return;
    // Background tabs refresh less often so several open coins stay within API limits.
    const secs = isActive ? refreshInterval : Math.max(refreshInterval, 15);
    const id = window.setInterval(() => void runFetch("refresh"), secs * 1000);
    return () => window.clearInterval(id);
  }, [refreshInterval, token, runFetch, isActive]);

  // Dynamic browser tab title: show active live profit as an integer in INR.
  const titleName = token?.symbol?.trim() || token?.name?.trim() || "";
  const titleProfitInr = useMemo(() => {
    if (!result || !usdInr) return null;
    return Math.round(result.profitUsd * usdInr);
  }, [result, usdInr]);
  useEffect(() => {
    if (!isActive || !titleName || titleProfitInr === null) return;
    const sign = titleProfitInr > 0 ? "+" : titleProfitInr < 0 ? "-" : "";
    document.title = `${titleName} ${sign}₹${Math.abs(titleProfitInr).toLocaleString("en-IN")}`;
  }, [isActive, titleName, titleProfitInr]);

  // Report inputs (for saving the tab) and label / ROI (for the tab bar).
  useEffect(() => {
    optsRef.current.onInputs?.({
      ca,
      amount,
      amountUnit,
      buyMcInput,
      buyMcUnit,
      targetMcInput,
      targetMcUnit,
      buyPriorityFee,
      buyBribeFee,
      sellPriorityFee,
      sellBribeFee,
    });
  }, [
    ca,
    amount,
    amountUnit,
    buyMcInput,
    buyMcUnit,
    targetMcInput,
    targetMcUnit,
    buyPriorityFee,
    buyBribeFee,
    sellPriorityFee,
    sellBribeFee,
  ]);
  const metaLabel = token?.symbol?.trim() || token?.name?.trim() || null;
  const metaRoi = result ? result.roiPercent : null;
  useEffect(() => {
    optsRef.current.onMeta?.({ label: metaLabel, roi: metaRoi });
  }, [metaLabel, metaRoi]);

  const pasteFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      setCa(text.trim());
    } catch {
      toast.error("Clipboard access blocked — paste manually.");
    }
  }, []);

  const copy = useCallback(async (value: string, label = "Copied") => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(label);
    } catch {
      toast.error("Copy failed.");
    }
  }, []);

  /** Populate the calculator from a detected wallet BUY. */
  const trackTrade = useCallback((trade: WalletTrade) => {
    const entryMarketCap = trade.marketCap && trade.currentPriceUsd && trade.entryPriceUsd
      ? trade.marketCap * (trade.entryPriceUsd / trade.currentPriceUsd)
      : trade.marketCap;
    setCa(trade.mint);
    setAmountUnit("SOL");
    setAmount(trade.solAmount.toFixed(4));
    if (entryMarketCap) {
      const unit: MarketCapUnit = entryMarketCap >= 1e9 ? "B" : entryMarketCap >= 1e6 ? "M" : "K";
      const divisor = unit === "B" ? 1e9 : unit === "M" ? 1e6 : 1e3;
      setBuyMcUnit(unit);
      setBuyMcInput((entryMarketCap / divisor).toFixed(2).replace(/\.00$/, ""));
    }
    toast.success(`Tracking ${trade.symbol} position`);
    lastFetch.current = { ca: "", at: 0 };
  }, []);

  // Auto-check once trackTrade has filled every field.
  const pendingTrack = useRef(false);
  const markPendingTrack = useCallback(() => {
    pendingTrack.current = true;
  }, []);
  useEffect(() => {
    if (!pendingTrack.current) return;
    if (!isValidSolanaAddress(ca) || !amountValue || !buyMarketCap) return;
    pendingTrack.current = false;
    void runFetch("check");
  }, [ca, amountValue, buyMarketCap, runFetch]);

  return {
    ca,
    setCa,
    amount,
    setAmount,
    amountUnit,
    setAmountUnit,
    buyMcInput,
    setBuyMcInput,
    buyMcUnit,
    setBuyMcUnit,
    targetMcInput,
    setTargetMcInput,
    targetMcUnit,
    setTargetMcUnit,
    buyPriorityFee,
    setBuyPriorityFee,
    buyBribeFee,
    setBuyBribeFee,
    sellPriorityFee,
    setSellPriorityFee,
    sellBribeFee,
    setSellBribeFee,
    fees,
    feeSol,
    token,
    solPrice,
    usdInr,
    fxRates,
    displayCurrency,
    setDisplayCurrency,
    loading,
    refreshing,
    error,
    lastUpdated,
    refreshInterval,
    setRefreshInterval,
    history,
    clearAllHistory: () => setHistory(clearHistory()),
    buyMarketCap,
    solInvested,
    currentMarketCap,
    athMc,
    enteredAt,
    setEnteredAt,
    athResult,
    result,
    targets,
    customTargetRow,
    check,
    refreshNow,
    pasteFromClipboard,
    copy,
    trackTrade: (t: WalletTrade) => {
      trackTrade(t);
      markPendingTrack();
    },
  };
}
