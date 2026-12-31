// Constant-product quote math for the pump.fun bonding curve and PumpSwap pools.
// Everything is bigint (lamports / raw token units) and mirrors on-chain integer rounding direction
// (buy: round fees up, outputs down). Results are QUOTES derived from a reserve snapshot: they are not
// a guarantee of what a signed transaction would receive (reserves move every slot).
import type { Fees } from "./decode";

export type Venue = {
  kind: "bonding_curve" | "pumpswap";
  baseReserve: bigint; // tokens (virtual for curve)
  quoteReserve: bigint; // lamports (virtual for curve; vault + virtual for pool)
  /** Hard limit on tokens that can leave the venue on a buy (curve: real token reserves). */
  maxTokensOut: bigint | null;
  /** Real SOL that can leave the venue on a sell (curve: real SOL reserves). null = unbounded (pool). */
  maxQuoteOut: bigint | null;
  supply: bigint; // total token supply, for market cap
  fees: Fees;
};

export const totalFeeBps = (f: Fees) => f.lpBps + f.protocolBps + f.creatorBps;
const BPS = 10_000n;
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

export function marketCapLamports(v: Venue): bigint {
  return v.baseReserve === 0n ? 0n : (v.quoteReserve * v.supply) / v.baseReserve;
}

/** Mid price in lamports per whole token (10^decimals raw units) as a JS number (display only). */
export function midPriceLamportsPerToken(v: Venue, decimals = 6): number {
  if (v.baseReserve === 0n) return 0;
  return (Number(v.quoteReserve) / Number(v.baseReserve)) * 10 ** decimals;
}

/** Spend `quoteIn` lamports (fees included). Returns tokens received. */
export function quoteBuy(v: Venue, quoteIn: bigint) {
  const feeBps = totalFeeBps(v.fees);
  // quoteIn = net + fee, fee = net*feeBps/(BPS) approx  ->  net = quoteIn*BPS/(BPS+feeBps)
  const net = (quoteIn * BPS) / (BPS + feeBps);
  const fee = quoteIn - net;
  let tokensOut = v.baseReserve - ceilDiv(v.baseReserve * v.quoteReserve, v.quoteReserve + net);
  let capped = false;
  if (v.maxTokensOut !== null && tokensOut > v.maxTokensOut) {
    tokensOut = v.maxTokensOut;
    capped = true;
  }
  if (tokensOut < 0n) tokensOut = 0n;
  return { tokensOut, fee, net, capped };
}

/** Sell `tokensIn` raw units. Returns lamports received after fees. */
export function quoteSell(v: Venue, tokensIn: bigint) {
  const gross = (v.quoteReserve * tokensIn) / (v.baseReserve + tokensIn);
  const fee = ceilDiv(gross * totalFeeBps(v.fees), BPS);
  let net = gross - fee;
  let capped = false;
  if (net < 0n) net = 0n;
  if (v.maxQuoteOut !== null && gross > v.maxQuoteOut) {
    net = v.maxQuoteOut > fee ? v.maxQuoteOut - fee : 0n;
    capped = true;
  }
  return { quoteOut: net, gross, fee, capped };
}

export type ExitQuote = {
  positionLamports: bigint; // value at mid price (what the user thinks they hold)
  tokens: bigint;
  proceedsLamports: bigint;
  feeLamports: bigint;
  priceImpactPct: number; // vs mid, before fees
  totalCostPct: number; // vs mid, incl. fees
  capped: boolean;
};

/** If the user holds `positionLamports` worth of tokens at mid price, what would an immediate full exit pay? */
export function quoteExit(v: Venue, positionLamports: bigint): ExitQuote {
  if (v.quoteReserve === 0n || v.baseReserve === 0n || positionLamports <= 0n) {
    return { positionLamports, tokens: 0n, proceedsLamports: 0n, feeLamports: 0n, priceImpactPct: 0, totalCostPct: 0, capped: false };
  }
  const tokens = (positionLamports * v.baseReserve) / v.quoteReserve;
  const s = quoteSell(v, tokens);
  const impact = Number(positionLamports - s.gross) / Number(positionLamports);
  const cost = Number(positionLamports - s.quoteOut) / Number(positionLamports);
  return {
    positionLamports,
    tokens,
    proceedsLamports: s.quoteOut,
    feeLamports: s.fee,
    priceImpactPct: Math.max(0, impact) * 100,
    totalCostPct: Math.max(0, cost) * 100,
    capped: s.capped,
  };
}

/** Largest position (lamports at mid) that can be exited with total cost <= maxCostPct (binary search). */
export function maxExitForCost(v: Venue, maxCostPct: number): bigint {
  let lo = 0n;
  let hi = v.quoteReserve * 4n;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2n;
    const q = quoteExit(v, mid);
    if (!q.capped && q.totalCostPct <= maxCostPct) lo = mid;
    else hi = mid;
  }
  return lo;
}
