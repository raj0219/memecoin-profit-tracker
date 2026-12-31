import { DISC_BONDING_CURVE, DISC_POOL, WSOL_MINT } from "./constants";
import { Reader } from "./codec";

function checkDisc(data: Uint8Array, disc: number[], what: string) {
  for (let i = 0; i < 8; i++) if (data[i] !== disc[i]) throw new Error(`Not a ${what} account (discriminator mismatch)`);
}

export type BondingCurve = {
  virtualTokenReserves: bigint;
  virtualQuoteReserves: bigint; // lamports when quoteMint is WSOL
  realTokenReserves: bigint;
  realQuoteReserves: bigint;
  tokenTotalSupply: bigint;
  complete: boolean;
  creator: string;
  isMayhemMode: boolean;
  isCashbackCoin: boolean;
  quoteMint: string | null; // null on legacy (pre-quote-mint) account layout
  creatorFeeBps: bigint | null;
};

/** Layout from the current official pump IDL. Newer fields are read only if the account is long enough. */
export function decodeBondingCurve(data: Uint8Array): BondingCurve {
  checkDisc(data, DISC_BONDING_CURVE, "BondingCurve");
  const r = new Reader(data, 8);
  const virtualTokenReserves = r.u64();
  const virtualQuoteReserves = r.u64();
  const realTokenReserves = r.u64();
  const realQuoteReserves = r.u64();
  const tokenTotalSupply = r.u64();
  const complete = r.bool();
  let creator = "";
  let isMayhemMode = false;
  let isCashbackCoin = false;
  let quoteMint: string | null = null;
  let creatorFeeBps: bigint | null = null;
  if (r.remaining >= 32) creator = r.pubkey();
  if (r.remaining >= 1) isMayhemMode = r.bool();
  if (r.remaining >= 1) isCashbackCoin = r.bool();
  if (r.remaining >= 32) quoteMint = r.pubkey();
  if (r.remaining >= 8) creatorFeeBps = r.u64();
  return {
    virtualTokenReserves,
    virtualQuoteReserves,
    realTokenReserves,
    realQuoteReserves,
    tokenTotalSupply,
    complete,
    creator,
    isMayhemMode,
    isCashbackCoin,
    quoteMint,
    creatorFeeBps,
  };
}

export const isSolQuote = (c: BondingCurve) => c.quoteMint === null || c.quoteMint === WSOL_MINT || c.quoteMint === "11111111111111111111111111111111";

export type Pool = {
  poolBump: number;
  index: number;
  creator: string;
  baseMint: string;
  quoteMint: string;
  lpMint: string;
  poolBaseTokenAccount: string;
  poolQuoteTokenAccount: string;
  lpSupply: bigint;
  coinCreator: string;
  virtualQuoteReserves: bigint;
};

export function decodePool(data: Uint8Array): Pool {
  checkDisc(data, DISC_POOL, "Pool");
  const r = new Reader(data, 8);
  const poolBump = r.u8();
  const index = r.u16();
  const creator = r.pubkey();
  const baseMint = r.pubkey();
  const quoteMint = r.pubkey();
  const lpMint = r.pubkey();
  const poolBaseTokenAccount = r.pubkey();
  const poolQuoteTokenAccount = r.pubkey();
  const lpSupply = r.u64();
  const coinCreator = r.pubkey();
  let virtualQuoteReserves = 0n;
  if (r.remaining >= 2 + 16) {
    r.skip(2); // is_mayhem_mode, is_cashback_coin
    virtualQuoteReserves = r.i128();
  }
  return { poolBump, index, creator, baseMint, quoteMint, lpMint, poolBaseTokenAccount, poolQuoteTokenAccount, lpSupply, coinCreator, virtualQuoteReserves };
}

export type Fees = { lpBps: bigint; protocolBps: bigint; creatorBps: bigint };
export type FeeTier = { thresholdLamports: bigint; fees: Fees };
export type FeeConfig = { flat: Fees; tiers: FeeTier[] };

function readFees(r: Reader): Fees {
  return { lpBps: r.u64(), protocolBps: r.u64(), creatorBps: r.u64() };
}

/** FeeConfig (identical layout in pump and pump_amm): bump, admin, flat_fees, fee_tiers(vec), ... */
export function decodeFeeConfig(data: Uint8Array): FeeConfig {
  const r = new Reader(data, 8);
  r.u8();
  r.pubkey();
  const flat = readFees(r);
  const n = Number(new DataView(data.buffer, data.byteOffset + r.offset, 4).getUint32(0, true));
  r.skip(4);
  if (n > 64) throw new Error("Implausible fee tier count");
  const tiers: FeeTier[] = [];
  for (let i = 0; i < n; i++) {
    const thresholdLamports = r.u128();
    tiers.push({ thresholdLamports, fees: readFees(r) });
  }
  return { flat, tiers };
}

/** Port of calculateFeeTier from the official fee program README. */
export function feeForMarketCap(cfg: FeeConfig, marketCapLamports: bigint): Fees {
  if (cfg.tiers.length === 0) return cfg.flat;
  const first = cfg.tiers[0]!;
  if (marketCapLamports < first.thresholdLamports) return first.fees;
  for (let i = cfg.tiers.length - 1; i >= 0; i--) {
    const t = cfg.tiers[i]!;
    if (marketCapLamports >= t.thresholdLamports) return t.fees;
  }
  return first.fees;
}

/** Pump `Global`: initialized(1) authority(32) fee_recipient(32) 4×u64 (+token_total_supply) fee_basis_points ... */
export function decodeGlobalFees(data: Uint8Array): { feeBps: bigint; creatorFeeBps: bigint } {
  const r = new Reader(data, 8);
  r.u8();
  r.pubkey();
  r.pubkey();
  r.u64(); // initial_virtual_token_reserves
  r.u64(); // initial_virtual_sol_reserves
  r.u64(); // initial_real_token_reserves
  r.u64(); // token_total_supply
  const feeBps = r.u64();
  r.pubkey(); // withdraw_authority
  r.u8(); // enable_migrate
  r.u64(); // pool_migration_fee
  const creatorFeeBps = r.u64();
  return { feeBps, creatorFeeBps };
}

/** PumpSwap GlobalConfig: admin, lp_fee_bps, protocol_fee_bps, disable_flags, 8 recipients, coin_creator_fee_bps. */
export function decodeAmmGlobalFees(data: Uint8Array): Fees {
  const r = new Reader(data, 8);
  r.pubkey();
  const lpBps = r.u64();
  const protocolBps = r.u64();
  r.u8();
  r.skip(32 * 8);
  const creatorBps = r.u64();
  return { lpBps, protocolBps, creatorBps };
}
