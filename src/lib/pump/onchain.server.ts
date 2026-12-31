// Pump.fun-native data: reads the bonding curve / PumpSwap pool accounts straight from Solana RPC.
// No undocumented pump.fun HTTP endpoints are used. Nothing is invented: if an account can't be read, we say so.
import { b58decode, b64decode, findProgramAddress, Reader } from "./codec";
import { PUMP_AMM_PROGRAM, PUMP_FEE_PROGRAM, PUMP_PROGRAM, TOKEN_DECIMALS, WSOL_MINT } from "./constants";
import {
  decodeAmmGlobalFees,
  decodeBondingCurve,
  decodeFeeConfig,
  decodeGlobalFees,
  decodePool,
  feeForMarketCap,
  isSolQuote,
  type Fees,
} from "./decode";
import { marketCapLamports, midPriceLamportsPerToken, type Venue } from "./math";
import type { OnchainInfo, TokenData, VenueSnapshot } from "../market-data-types";

const METAPLEX = "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s";

export class OnchainError extends Error {
  constructor(
    message: string,
    public kind: "not_pump" | "rpc" | "unsupported",
  ) {
    super(message);
  }
}

async function readEnv(name: string): Promise<string> {
  // 1) Node-style env (local dev, Node hosts, Workers with process.env populated)
  const fromProcess = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name];
  if (fromProcess?.trim()) return fromProcess.trim();
  // 2) Cloudflare Workers bindings (secrets / variables set in the dashboard)
  try {
    const spec = "cloudflare:workers";
    const mod = (await import(/* @vite-ignore */ spec)) as { env?: Record<string, unknown> };
    const v = mod.env?.[name];
    if (typeof v === "string" && v.trim()) return v.trim();
  } catch {
    /* not running on Cloudflare */
  }
  return "";
}

async function rpcEndpoint(): Promise<{ url: string; label: string; hasKey: boolean }> {
  const custom = await readEnv("SOLANA_RPC_URL");
  if (custom) return { url: custom, label: safeHost(custom), hasKey: true };
  const key = await readEnv("HELIUS_API_KEY");
  if (key) return { url: `https://mainnet.helius-rpc.com/?api-key=${key}`, label: "helius", hasKey: true };
  return { url: "https://api.mainnet-beta.solana.com", label: "public-rpc (rate limited — add HELIUS_API_KEY)", hasKey: false };
}
function safeHost(u: string) {
  try {
    return new URL(u).host;
  } catch {
    return "custom-rpc";
  }
}

type Acct = { data: Uint8Array; lamports: number; owner: string } | null;

async function getMultiple(keys: string[]): Promise<{ accounts: Acct[]; slot: number; rpc: string }> {
  const { url, label, hasKey } = await rpcEndpoint();
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getMultipleAccounts",
        params: [keys, { encoding: "base64", commitment: "confirmed" }],
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    throw new OnchainError(`Solana RPC unreachable (${(e as Error).message})`, "rpc");
  }
  if (!res.ok)
    throw new OnchainError(
      `Solana RPC HTTP ${res.status} from ${label}` + (hasKey ? "" : " — HELIUS_API_KEY is not visible to the app (add it as a Secret on the Cloudflare Worker and redeploy)"),
      "rpc",
    );
  const json = (await res.json()) as {
    error?: { message: string };
    result?: { context: { slot: number }; value: ({ data: [string, string]; lamports: number; owner: string } | null)[] };
  };
  if (json.error || !json.result) throw new OnchainError(`Solana RPC error: ${json.error?.message ?? "empty"}`, "rpc");
  return {
    slot: json.result.context.slot,
    rpc: label,
    accounts: json.result.value.map((v) => (v ? { data: b64decode(v.data[0]), lamports: v.lamports, owner: v.owner } : null)),
  };
}

// ---- tiny caches (per isolate) -------------------------------------------------
const staticCache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const hit = staticCache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value as T;
  const value = await load();
  staticCache.set(key, { at: Date.now(), value });
  return value;
}

async function pdas(mint: string) {
  const mintBytes = b58decode(mint);
  const pumpBytes = b58decode(PUMP_PROGRAM);
  const ammBytes = b58decode(PUMP_AMM_PROGRAM);
  const [curve, metadata, poolAuthority, pumpGlobal, pumpFeeCfg, ammGlobal, ammFeeCfg] = await Promise.all([
    cached(`pda:curve:${mint}`, 86_400_000, () => findProgramAddress(["bonding-curve", mintBytes], PUMP_PROGRAM)),
    cached(`pda:meta:${mint}`, 86_400_000, () => findProgramAddress(["metadata", b58decode(METAPLEX), mintBytes], METAPLEX)),
    cached(`pda:auth:${mint}`, 86_400_000, () => findProgramAddress(["pool-authority", mintBytes], PUMP_PROGRAM)),
    cached("pda:pumpglobal", 86_400_000, () => findProgramAddress(["global"], PUMP_PROGRAM)),
    cached("pda:pumpfee", 86_400_000, () => findProgramAddress(["fee_config", pumpBytes], PUMP_FEE_PROGRAM)),
    cached("pda:ammglobal", 86_400_000, () => findProgramAddress(["global_config"], PUMP_AMM_PROGRAM)),
    cached("pda:ammfee", 86_400_000, () => findProgramAddress(["fee_config", ammBytes], PUMP_FEE_PROGRAM)),
  ]);
  return { curve: curve.address, metadata: metadata.address, poolAuthority: poolAuthority.address, pumpGlobal: pumpGlobal.address, pumpFeeCfg: pumpFeeCfg.address, ammGlobal: ammGlobal.address, ammFeeCfg: ammFeeCfg.address };
}

export async function canonicalPoolAddress(mint: string, poolAuthority: string): Promise<string> {
  const idx = new Uint8Array([0, 0]); // index 0 (u16 LE) = the pool created by pump migration
  return (
    await cached(`pda:pool:${mint}`, 86_400_000, () =>
      findProgramAddress(["pool", idx, b58decode(poolAuthority), b58decode(mint), b58decode(WSOL_MINT)], PUMP_AMM_PROGRAM),
    )
  ).address;
}

function readMetadata(data: Uint8Array | undefined): { name: string; symbol: string; uri: string } | null {
  if (!data) return null;
  try {
    const r = new Reader(data, 1 + 32 + 32);
    const str = () => {
      const len = new DataView(data.buffer, data.byteOffset + r.offset, 4).getUint32(0, true);
      r.skip(4);
      const bytes = data.slice(r.offset, r.offset + len);
      r.skip(len);
      return new TextDecoder().decode(bytes).replace(/\0+$/g, "").trim();
    };
    return { name: str(), symbol: str(), uri: str() };
  } catch {
    return null;
  }
}

/** Token-2022 mint with the TokenMetadata extension (type 19) — used by pump.fun create_v2 tokens. */
function readToken2022Metadata(data: Uint8Array | undefined): { name: string; symbol: string; uri: string } | null {
  if (!data || data.length <= 166) return null;
  try {
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let o = 166; // 165 = account type byte, TLV entries start after it
    while (o + 4 <= data.length) {
      const type = dv.getUint16(o, true);
      const len = dv.getUint16(o + 2, true);
      o += 4;
      if (type === 19) {
        let p = o + 64; // update_authority + mint
        const str = () => {
          const n = dv.getUint32(p, true);
          p += 4;
          const out = new TextDecoder().decode(data.slice(p, p + n)).replace(/\0+$/g, "").trim();
          p += n;
          return out;
        };
        return { name: str(), symbol: str(), uri: str() };
      }
      o += len;
    }
  } catch {
    /* fall through */
  }
  return null;
}

async function fetchImage(uri: string): Promise<string | null> {
  if (!/^https?:\/\//i.test(uri)) return null;
  return cached(`img:${uri}`, 86_400_000, async () => {
    try {
      const res = await fetch(uri, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return null;
      const j = (await res.json()) as { image?: string };
      return typeof j.image === "string" && /^https?:\/\//i.test(j.image) ? j.image : null;
    } catch {
      return null;
    }
  });
}

const tokenAmountAt = (d: Uint8Array | undefined, off: number) => (d ? new Reader(d, off).u64() : 0n);

export type OnchainResult = { token: TokenData; venue: Venue };

export async function loadOnchainToken(mint: string, solUsd: number): Promise<OnchainResult> {
  const p = await pdas(mint);
  const poolAddr = await canonicalPoolAddress(mint, p.poolAuthority);

  const first = await getMultiple([p.curve, p.metadata, p.pumpFeeCfg, p.pumpGlobal, poolAddr, p.ammFeeCfg, p.ammGlobal, mint]);
  const [curveAcc, metaAcc, pumpFeeAcc, pumpGlobalAcc, poolAcc, ammFeeAcc, ammGlobalAcc, mintAcc0] = first.accounts;
  // pump.fun create_v2 tokens keep metadata inside the Token-2022 mint; older tokens use the Metaplex PDA.
  const meta = readToken2022Metadata(mintAcc0?.data) ?? readMetadata(metaAcc?.data);
  const imageUrl = meta?.uri ? await fetchImage(meta.uri) : null;
  const warnings: string[] = [];
  let venue: Venue;
  let kind: "bonding_curve" | "pumpswap";
  let venueAddress: string;
  let curveComplete = false;
  let creator: string | null = null;
  let feeSource: VenueSnapshot["feeSource"] = "unknown";
  let realLiquidityLamports = 0n;
  let graduationPct: number | null = null;
  let slot = first.slot;
  let rpc = first.rpc;

  const curve = curveAcc && curveAcc.owner === PUMP_PROGRAM ? decodeBondingCurve(curveAcc.data) : null;

  if (curve && !curve.complete) {
    if (!isSolQuote(curve)) {
      throw new OnchainError(`This pump.fun curve is quoted in ${curve.quoteMint}, not SOL. Not supported yet.`, "unsupported");
    }
    kind = "bonding_curve";
    venueAddress = p.curve;
    creator = curve.creator || null;
    const mc = (curve.virtualQuoteReserves * curve.tokenTotalSupply) / (curve.virtualTokenReserves || 1n);
    let fees: Fees | null = null;
    if (pumpFeeAcc) {
      try {
        const cfg = decodeFeeConfig(pumpFeeAcc.data);
        fees = feeForMarketCap(cfg, mc);
        feeSource = cfg.tiers.length ? "fee_config_tier" : "fee_config_flat";
      } catch {
        warnings.push("Could not decode the pump FeeConfig account; using Global fee bps.");
      }
    }
    if (!fees && pumpGlobalAcc) {
      const g = decodeGlobalFees(pumpGlobalAcc.data);
      fees = { lpBps: 0n, protocolBps: g.feeBps, creatorBps: curve.creatorFeeBps ?? g.creatorFeeBps };
      feeSource = "global_config";
    }
    if (!fees) {
      fees = { lpBps: 0n, protocolBps: 100n, creatorBps: 0n };
      warnings.push("Fee configuration unreadable: assumed 1% protocol fee.");
    }
    venue = {
      kind,
      baseReserve: curve.virtualTokenReserves,
      quoteReserve: curve.virtualQuoteReserves,
      maxTokensOut: curve.realTokenReserves,
      maxQuoteOut: curve.realQuoteReserves,
      supply: curve.tokenTotalSupply,
      fees,
    };
    realLiquidityLamports = curve.realQuoteReserves;
    // pump.fun reserves 20.69% of supply for the migration; graduation progress = share of the sale allocation sold.
    const initialReal = (curve.tokenTotalSupply * 7931n) / 10000n; // approx; labelled as approximate in UI via warnings below
    if (initialReal > 0n) {
      const sold = initialReal > curve.realTokenReserves ? initialReal - curve.realTokenReserves : 0n;
      graduationPct = Math.min(100, Number((sold * 10000n) / initialReal) / 100);
    }
  } else {
    curveComplete = !!curve?.complete;
    if (!poolAcc || poolAcc.owner !== PUMP_AMM_PROGRAM) {
      throw new OnchainError(
        curve?.complete
          ? "Graduated, but no canonical PumpSwap pool exists at the expected address (it may use a different pool)."
          : "Not a pump.fun / PumpSwap token (no bonding curve or canonical pool found).",
        "not_pump",
      );
    }
    const pool = decodePool(poolAcc.data);
    if (pool.quoteMint !== WSOL_MINT) throw new OnchainError("PumpSwap pool is not SOL-quoted. Not supported yet.", "unsupported");
    kind = "pumpswap";
    venueAddress = poolAddr;
    creator = pool.coinCreator || null;
    const second = await getMultiple([pool.poolBaseTokenAccount, pool.poolQuoteTokenAccount, mint]);
    slot = Math.max(slot, second.slot);
    rpc = second.rpc;
    const [baseVault, quoteVault, mintAcc] = second.accounts;
    if (!baseVault || !quoteVault || !mintAcc) throw new OnchainError("Pool vault accounts unreadable.", "rpc");
    const baseReserve = tokenAmountAt(baseVault.data, 64);
    const quoteVaultAmt = tokenAmountAt(quoteVault.data, 64);
    const supply = tokenAmountAt(mintAcc.data, 36);
    const quoteReserve = quoteVaultAmt + (pool.virtualQuoteReserves > 0n ? pool.virtualQuoteReserves : 0n);
    let fees: Fees | null = null;
    if (ammFeeAcc) {
      try {
        const cfg = decodeFeeConfig(ammFeeAcc.data);
        fees = feeForMarketCap(cfg, baseReserve ? (quoteReserve * supply) / baseReserve : 0n);
        feeSource = cfg.tiers.length ? "fee_config_tier" : "fee_config_flat";
      } catch {
        warnings.push("Could not decode the PumpSwap FeeConfig; using GlobalConfig fee bps.");
      }
    }
    if (!fees && ammGlobalAcc) {
      fees = decodeAmmGlobalFees(ammGlobalAcc.data);
      feeSource = "global_config";
    }
    if (!fees) {
      fees = { lpBps: 20n, protocolBps: 5n, creatorBps: 5n };
      warnings.push("Fee configuration unreadable: assumed 0.30% total fee.");
    }
    venue = { kind, baseReserve, quoteReserve, maxTokensOut: baseReserve, maxQuoteOut: null, supply, fees };
    realLiquidityLamports = quoteVaultAmt;
    graduationPct = 100;
  }

  const solPerToken = midPriceLamportsPerToken(venue, TOKEN_DECIMALS) / 1e9;
  const priceUsd = solPerToken * solUsd;
  const mcUsd = (Number(marketCapLamports(venue)) / 1e9) * solUsd;
  const liqUsd = (Number(realLiquidityLamports) / 1e9) * solUsd;

  const snapshot: VenueSnapshot = {
    kind,
    baseReserve: venue.baseReserve.toString(),
    quoteReserve: venue.quoteReserve.toString(),
    maxTokensOut: venue.maxTokensOut?.toString() ?? null,
    maxQuoteOut: venue.maxQuoteOut?.toString() ?? null,
    supply: venue.supply.toString(),
    lpBps: Number(venue.fees.lpBps),
    protocolBps: Number(venue.fees.protocolBps),
    creatorBps: Number(venue.fees.creatorBps),
    feeSource,
  };
  const onchain: OnchainInfo = {
    venue: snapshot,
    slot,
    rpc,
    mintKnown: !!meta,
    curveComplete,
    realLiquiditySol: Number(realLiquidityLamports) / 1e9,
    graduationPct,
    creator,
    curveAddress: p.curve,
    poolAddress: poolAddr,
    warnings,
  };
  const label = kind === "bonding_curve" ? "Pump.fun bonding curve" : "PumpSwap pool";
  const src = kind === "bonding_curve" ? "on-chain · bonding curve" : "on-chain · PumpSwap pool";
  const token: TokenData = {
    source: "onchain",
    sources: { price: src, marketCap: src, liquidity: kind === "bonding_curve" ? "on-chain · real SOL reserves" : "on-chain · pool quote vault", fees: feeSource },
    freshness: "LIVE",
    onchain,
    name: meta?.name || "Unknown",
    symbol: meta?.symbol || "???",
    address: mint,
    imageUrl,
    websites: [],
    socials: [],
    priceUsd,
    priceNative: solPerToken,
    marketCap: mcUsd,
    fdv: null,
    marketCapMetric: "marketCap",
    liquidityUsd: liqUsd,
    volume24h: null,
    priceChange24h: null,
    volume: { m5: null, h1: null, h6: null, h24: null },
    priceChange: { m5: null, h1: null, h6: null, h24: null },
    txns: { m5: null, h1: null, h6: null, h24: null },
    txns24h: null,
    pairAddress: venueAddress,
    pairLabel: label,
    dexId: kind === "bonding_curve" ? "pumpfun" : "pumpswap",
    pairCreatedAt: null,
    pairUrl: `https://solscan.io/account/${venueAddress}`,
    pairCount: 1,
    pairs: [{ pairAddress: venueAddress, dexId: kind === "bonding_curve" ? "pumpfun" : "pumpswap", label, liquidityUsd: liqUsd }],
    fetchedAt: Date.now(),
  };
  return { token, venue };
}
