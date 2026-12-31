// Shared research engine: strict filters (PASS / REVIEW / REJECT) + transparent 100-point research score.
// Pure JS with no dependencies so the same code runs in the web app (manual scanner) and the worker.
// It is a RESEARCH aid, not a probability of profit. Missing data is never treated as a pass.

export const DEFAULT_SETTINGS = {
  minIndependentBuyers: 10,
  minUniqueBuyers5m: 15,
  maxTop10Pct: 25,
  maxCreatorPct: 3,
  maxSniperPct: 15,
  maxBundlerPct: 15,
  minPoolLiquidityUsd: 10000,
  minVolume5mUsd: 2000,
  maxRelatedPct: 20,
  finalStretchPct: 80,
  newLaunchMaxAgeMin: 30,
  rejectOnCreatorSell: true,
  /** sniper / bundler / related-wallet data arrives in Stage 3. "review" = unknown blocks PASS. */
  unknownWalletRisk: "review",
  scoreExitSol: 1,
};

const BPS = 10000n;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const lin = (v, best, worst) => clamp01((worst - v) / (worst - best)); // 1 at `best`, 0 at `worst`

/** Constant-product exit cost (%) for selling the tokens worth `positionLamports` at mid price. Mirrors src/lib/pump/math.ts. */
export function exitCostPct(vq, vt, feeBps, positionLamports) {
  const Q = BigInt(vq), T = BigInt(vt), pos = BigInt(positionLamports);
  if (Q === 0n || T === 0n || pos <= 0n) return null;
  const tokens = (pos * T) / Q;
  const gross = (Q * tokens) / (T + tokens);
  const fee = (gross * BigInt(Math.round(feeBps)) + BPS - 1n) / BPS;
  const net = gross - fee;
  return Number(pos - net) / Number(pos) * 100;
}

/** SOL needed to buy the remaining real tokens (to reach graduation), from virtual reserves. */
export function solToGraduate(vq, vt, remainingTokens) {
  const Q = BigInt(vq), T = BigInt(vt), R = BigInt(remainingTokens);
  if (R <= 0n) return 0;
  if (R >= T) return null;
  return Number((Q * T) / (T - R) - Q) / 1e9;
}

export function classifyStage(state, settings, token) {
  if (!state) return "unknown";
  if (state.complete || state.venue === "pumpswap") return "migrated";
  if ((state.progress_pct ?? 0) >= settings.finalStretchPct) return "final_stretch";
  return "new_launch";
}

/**
 * @param state   row of token_state (snake_case) or null
 * @param token   row of tokens (may be null for manual scans)
 * @param ctx     { solUsd, now }
 */
export function evaluate(state, token, settingsIn, ctx) {
  const s = { ...DEFAULT_SETTINGS, ...(settingsIn || {}) };
  const now = ctx?.now ?? Date.now();
  const solUsd = ctx?.solUsd ?? null;
  const rules = [];
  const missing = [];
  const critical = [];
  const positives = [];
  const negatives = [];
  const stage = classifyStage(state, s, token);
  const m = state?.metrics ?? {};
  const ageMs = token?.created_at ? now - new Date(token.created_at).getTime() : null;
  const historyComplete = token?.history_complete === true;
  const coverage5m = m.observed_since ? now - m.observed_since >= 300_000 : false;
  const fiveMinKnown = !!state && (coverage5m || (ageMs !== null && ageMs < 300_000 && historyComplete));
  const totalKnown = !!state && historyComplete;

  const rule = (key, label, value, op, limit, known, unit = "") => {
    if (!known || value === null || value === undefined || Number.isNaN(value)) {
      rules.push({ key, label, result: "unknown", detail: `${label}: data not available yet` });
      missing.push(label);
      return;
    }
    const ok = op === ">=" ? value >= limit : value <= limit;
    const fmt = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2));
    rules.push({ key, label, result: ok ? "pass" : "fail", detail: `${label}: ${fmt(value)}${unit} (needs ${op} ${limit}${unit})` });
  };

  if (!state) {
    return { stage, status: "REVIEW", score: 0, scoreMax: 100, breakdown: [], rules, positives, negatives, critical, missing: ["on-chain state"], unavailablePoints: 100, calculatedAt: now, dataIncomplete: true };
  }

  // ---- derived numbers ----
  const liqUsd = solUsd && state.liquidity_sol != null ? state.liquidity_sol * solUsd : null;
  const vol5mSol = (m.buy_vol_sol_5m ?? 0) + (m.sell_vol_sol_5m ?? 0);
  const vol5mUsd = solUsd ? vol5mSol * solUsd : null;
  const creatorPct = state.creator_pct ?? null;
  const top10 = state.top10_pct ?? null;

  // ---- strict rules (stage-aware) ----
  rule("indep", "Independent buyers", m.unique_buyers_total != null ? m.unique_buyers_total - (m.creator_bought ? 1 : 0) : null, ">=", s.minIndependentBuyers, totalKnown);
  rule("buyers5m", "Unique buyers (5 min)", m.unique_buyers_5m, ">=", s.minUniqueBuyers5m, fiveMinKnown);
  rule("top10", "Top-10 holder concentration", top10, "<=", s.maxTop10Pct, top10 !== null, "%");
  rule("creator", "Creator holdings", creatorPct, "<=", s.maxCreatorPct, creatorPct !== null, "%");
  rule("vol5m", "5-min volume (USD)", vol5mUsd, ">=", s.minVolume5mUsd, fiveMinKnown && solUsd !== null);
  if (stage === "migrated") rule("pool", "PumpSwap pool liquidity (USD)", liqUsd, ">=", s.minPoolLiquidityUsd, liqUsd !== null);
  // Stage 3 data — never invented:
  for (const [key, label] of [["sniper", "Identified sniper concentration"], ["bundler", "Identified bundler concentration"], ["related", "Suspicious related-wallet concentration"]]) {
    rules.push({ key, label, result: "unknown", detail: `${label}: wallet-relationship analysis not available yet (Stage 3)` });
    if (s.unknownWalletRisk === "review") missing.push(label);
  }

  // ---- critical flags (override the score) ----
  if (s.rejectOnCreatorSell && (m.creator_sells ?? 0) > 0) critical.push(`Creator has sold (${m.creator_sells} sell${m.creator_sells > 1 ? "s" : ""})`);
  if (state.quote_unsupported) critical.push("Non-SOL quote token (unsupported)");

  // ---- score (100 points). Unknown pieces score 0 and are reported as unavailable points. ----
  const breakdown = [];
  let unavailable = 0;
  const add = (name, max, parts) => {
    let got = 0, avail = 0;
    const notes = [];
    for (const p of parts) {
      if (p.pts === null) { unavailable += p.max; notes.push(`${p.label}: unavailable`); continue; }
      avail += p.max;
      got += p.pts;
      notes.push(`${p.label}: ${p.pts.toFixed(1)}/${p.max}`);
    }
    breakdown.push({ name, score: Math.round(got * 10) / 10, max, notes });
  };
  const known = (cond, fn) => (cond ? fn() : null);

  add("Independent buyer activity", 20, [
    { label: "independent buyers", max: 10, pts: known(totalKnown && m.unique_buyers_total != null, () => 10 * clamp01(((m.unique_buyers_total ?? 0) - (m.creator_bought ? 1 : 0)) / (2 * s.minIndependentBuyers))) },
    { label: "buyers last 5 min", max: 10, pts: known(fiveMinKnown && m.unique_buyers_5m != null, () => 10 * clamp01(m.unique_buyers_5m / (2 * s.minUniqueBuyers5m))) },
  ]);
  const exitPct = state.vq && state.vt ? exitCostPct(state.vq, state.vt, state.fee_bps ?? 125, Math.round(s.scoreExitSol * 1e9)) : null;
  add("Liquidity & exitability", 20, [
    { label: `cost to exit ${s.scoreExitSol} SOL`, max: 20, pts: known(exitPct !== null, () => 20 * lin(exitPct, 2.5, 15)) },
  ]);
  add("Holder distribution", 15, [{ label: "top-10 share", max: 15, pts: known(top10 !== null, () => 15 * lin(top10, 15, 50)) }]);
  add("Creator / insider risk", 15, [
    { label: "creator holding", max: 8, pts: known(creatorPct !== null, () => 8 * lin(creatorPct, 1, 10)) },
    { label: "creator has not sold", max: 7, pts: known(m.creator_sells != null && totalKnown, () => ((m.creator_sells ?? 0) === 0 ? 7 : 0)) },
  ]);
  add("Sniper / bundler risk", 10, [{ label: "sniper & bundler concentration", max: 10, pts: null }]);
  const dd = m.price_peak && m.price_now ? (1 - m.price_now / m.price_peak) * 100 : null;
  const trend = m.price_5m_ago && m.price_now ? (m.price_now / m.price_5m_ago - 1) * 100 : null;
  add("Chart structure", 10, [
    { label: "drawdown from peak", max: 5, pts: known(dd !== null, () => 5 * lin(dd, 15, 50)) },
    { label: "5-min trend", max: 5, pts: known(trend !== null && fiveMinKnown, () => 5 * clamp01((trend + 10) / 20)) },
  ]);
  const buyShare = vol5mSol > 0 ? (m.buy_vol_sol_5m ?? 0) / vol5mSol : null;
  const tradesPerWallet = m.wallets_5m ? m.trades_5m / m.wallets_5m : null;
  add("Volume quality", 10, [
    { label: "buy/sell balance", max: 5, pts: known(buyShare !== null && fiveMinKnown, () => 5 * (1 - clamp01(Math.abs(buyShare - 0.62) / 0.4))) },
    { label: "trades per wallet", max: 5, pts: known(tradesPerWallet !== null && fiveMinKnown, () => 5 * lin(tradesPerWallet, 2, 10)) },
  ]);

  const score = Math.round(breakdown.reduce((a, b) => a + b.score, 0));
  if (exitPct !== null) (exitPct <= 5 ? positives : exitPct > 10 ? negatives : []).push(`Exit cost for ${s.scoreExitSol} SOL ≈ ${exitPct.toFixed(1)}%`);
  if (top10 !== null) (top10 <= s.maxTop10Pct ? positives : negatives).push(`Top-10 holders ${top10.toFixed(1)}%`);
  if (buyShare !== null && fiveMinKnown) (buyShare >= 0.5 ? positives : negatives).push(`Buy share of 5-min volume ${(buyShare * 100).toFixed(0)}%`);
  if (dd !== null && dd > 40) negatives.push(`Price is ${dd.toFixed(0)}% below its peak`);

  // ---- verdict ----
  const fails = rules.filter((r) => r.result === "fail");
  const unknownRules = rules.filter((r) => r.result === "unknown" && (r.key === "indep" || r.key === "buyers5m" || r.key === "top10" || r.key === "creator" || r.key === "vol5m" || r.key === "pool" || s.unknownWalletRisk === "review"));
  let status;
  if (critical.length || fails.length) status = "REJECT";
  else if (unknownRules.length) status = "REVIEW";
  else status = "PASS";

  const band = score >= 80 ? "Strong research candidate" : score >= 65 ? "Further confirmation required" : score >= 50 ? "Weak candidate" : "Poor candidate";
  return { stage, status, score, scoreMax: 100, band, breakdown, rules, positives, negatives, critical, missing: [...new Set(missing)], unavailablePoints: unavailable, calculatedAt: now, dataIncomplete: unknownRules.length > 0 };
}
