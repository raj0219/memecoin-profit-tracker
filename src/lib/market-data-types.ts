export type TimeframeStats = {
  m5: number | null;
  h1: number | null;
  h6: number | null;
  h24: number | null;
};

export type TxnStats = {
  m5: { buys: number; sells: number } | null;
  h1: { buys: number; sells: number } | null;
  h6: { buys: number; sells: number } | null;
  h24: { buys: number; sells: number } | null;
};

export type PairOption = {
  pairAddress: string;
  dexId: string;
  label: string;
  liquidityUsd: number | null;
};

export type DataSource = "auto" | "onchain" | "dexscreener";
export type Freshness = "LIVE" | "DELAYED" | "STALE" | "UNAVAILABLE";

/** Serializable reserve snapshot used by the exit calculator (all bigint values as decimal strings). */
export type VenueSnapshot = {
  kind: "bonding_curve" | "pumpswap";
  baseReserve: string;
  quoteReserve: string;
  maxTokensOut: string | null;
  maxQuoteOut: string | null;
  supply: string;
  lpBps: number;
  protocolBps: number;
  creatorBps: number;
  feeSource: "fee_config_tier" | "fee_config_flat" | "global_config" | "unknown";
};

export type OnchainInfo = {
  venue: VenueSnapshot;
  slot: number;
  /** Where the account data came from (RPC host label, never the key). */
  rpc: string;
  mintKnown: boolean;
  curveComplete: boolean;
  /** Real on-chain SOL liquidity (curve real reserves, or pool quote vault), in SOL. */
  realLiquiditySol: number;
  graduationPct: number | null;
  creator: string | null;
  curveAddress: string;
  poolAddress: string;
  warnings: string[];
};

export type TokenData = {
  /** Which provider produced the main numbers. DexScreener is only used when selected or as automatic fallback. */
  source?: "onchain" | "dexscreener" | "geckoterminal";
  /** Per-metric provenance shown in the UI. */
  sources?: Record<string, string>;
  freshness?: Freshness;
  onchain?: OnchainInfo;
  name: string;
  symbol: string;
  address: string;
  imageUrl: string | null;
  websites: string[];
  socials: { type: string; url: string }[];
  priceUsd: number;
  priceNative: number;
  marketCap: number | null;
  fdv: number | null;
  marketCapMetric: "marketCap" | "fdv" | "none";
  liquidityUsd: number | null;
  /** Kept for backwards compatibility with existing components. */
  volume24h: number | null;
  priceChange24h: number | null;
  volume: TimeframeStats;
  priceChange: TimeframeStats;
  txns: TxnStats;
  /** @deprecated use txns.h24 */
  txns24h: { buys: number; sells: number } | null;
  pairAddress: string;
  pairLabel: string;
  dexId: string;
  pairCreatedAt: number | null;
  pairUrl: string;
  pairCount: number;
  pairs: PairOption[];
  fetchedAt: number;
};

export type TokenDataResult = { ok: true; token: TokenData } | { ok: false; error: string };

export type SolPriceResult = { ok: true; priceUsd: number } | { ok: false; error: string };

export type FxRateResult = {
  ok: true;
  usdInr: number;
  rates: Record<string, number>;
} | { ok: false; error: string };

export type WalletTrade = {
  signature: string;
  side: "BUY" | "SELL";
  mint: string;
  symbol: string;
  name: string;
  tokenAmount: number;
  solAmount: number;
  entryPriceUsd: number | null;
  currentPriceUsd: number | null;
  marketCap: number | null;
  pnlUsd: number | null;
  pnlPercent: number | null;
  blockTime: number | null;
  txUrl: string;
};

export type WalletTradesResult =
  | { ok: true; trades: WalletTrade[]; solPriceUsd: number }
  | { ok: false; error: string };
