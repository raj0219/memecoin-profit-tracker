export type Settings = {
  minIndependentBuyers: number; minUniqueBuyers5m: number; maxTop10Pct: number; maxCreatorPct: number;
  maxSniperPct: number; maxBundlerPct: number; minPoolLiquidityUsd: number; minVolume5mUsd: number; maxRelatedPct: number;
  finalStretchPct: number; newLaunchMaxAgeMin: number; rejectOnCreatorSell: boolean; unknownWalletRisk: "review" | "ignore"; scoreExitSol: number;
};
export const DEFAULT_SETTINGS: Settings;
export type Metrics = {
  unique_buyers_total?: number; unique_buyers_5m?: number; unique_buyers_prev5m?: number; unique_sellers_5m?: number;
  buy_vol_sol_5m?: number; sell_vol_sol_5m?: number; trades_5m?: number; wallets_5m?: number;
  creator_bought?: boolean; creator_sells?: number; creator_sold_sol?: number;
  price_now?: number; price_5m_ago?: number; price_peak?: number; observed_since?: number;
};
export type TokenState = {
  mint: string; venue: "bonding_curve" | "pumpswap"; price_sol: number | null; mcap_sol: number | null; progress_pct: number | null;
  remaining_tokens: string | null; liquidity_sol: number | null; vq: string | null; vt: string | null; fee_bps: number | null;
  complete: boolean; top10_pct: number | null; creator_pct: number | null; quote_unsupported?: boolean; metrics: Metrics; state_at: string; holders_at: string | null;
};
export type TokenRow = { mint: string; name: string | null; symbol: string | null; creator: string | null; created_at: string; history_complete?: boolean };
export type Rule = { key: string; label: string; result: "pass" | "fail" | "unknown"; detail: string };
export type Evaluation = {
  stage: "new_launch" | "final_stretch" | "migrated" | "unknown"; status: "PASS" | "REVIEW" | "REJECT"; score: number; scoreMax: number; band?: string;
  breakdown: { name: string; score: number; max: number; notes: string[] }[]; rules: Rule[]; positives: string[]; negatives: string[];
  critical: string[]; missing: string[]; unavailablePoints: number; calculatedAt: number; dataIncomplete: boolean;
};
export function evaluate(state: TokenState | null, token: TokenRow | null, settings: Partial<Settings> | undefined, ctx?: { solUsd?: number | null; now?: number }): Evaluation;
export function exitCostPct(vq: string | bigint, vt: string | bigint, feeBps: number, positionLamports: number | bigint): number | null;
export function solToGraduate(vq: string | bigint, vt: string | bigint, remainingTokens: string | bigint): number | null;
export function classifyStage(state: TokenState | null, settings: Settings, token?: TokenRow | null): string;
