// Solana helpers for the worker (no dependencies): base58, PDA derivation, account decoders (official IDL layouts).
import { createHash } from "node:crypto";
import { b58decode, b58encode } from "./parse.mjs";

export const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
export const PUMP_AMM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
export const WSOL = "So11111111111111111111111111111111111111112";

const P = 2n ** 255n - 19n;
const mod = (a) => ((a % P) + P) % P;
function pow(b, e) { let r = 1n; b = mod(b); while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; }
const inv = (a) => pow(a, P - 2n);
const D = mod(-121665n * inv(121666n));
export function isOnCurve(bytes) {
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(bytes[i]);
  y &= (1n << 255n) - 1n;
  if (y >= P) return false;
  const y2 = mod(y * y), u = mod(y2 - 1n), v = mod(D * y2 + 1n), x2 = mod(u * inv(v));
  return x2 === 0n || pow(x2, (P - 1n) / 2n) === 1n;
}
export function pda(seeds, programId) {
  const prog = b58decode(programId);
  const parts = seeds.map((x) => (typeof x === "string" ? Buffer.from(x) : Buffer.from(x)));
  for (let bump = 255; bump >= 0; bump--) {
    const h = createHash("sha256").update(Buffer.concat([...parts, Buffer.from([bump]), Buffer.from(prog), Buffer.from("ProgramDerivedAddress")])).digest();
    if (!isOnCurve(h)) return b58encode(new Uint8Array(h));
  }
  throw new Error("no pda");
}
export const curvePda = (mint) => pda(["bonding-curve", b58decode(mint)], PUMP);
export const poolAuthorityPda = (mint) => pda(["pool-authority", b58decode(mint)], PUMP);
export const canonicalPoolPda = (mint) => pda(["pool", Buffer.from([0, 0]), b58decode(poolAuthorityPda(mint)), b58decode(mint), b58decode(WSOL)], PUMP_AMM);

function rd(buf, off = 8) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let o = off;
  return {
    u64() { const x = v.getBigUint64(o, true); o += 8; return x; },
    bool() { return v.getUint8(o++) !== 0; },
    pub() { const s = buf.slice(o, o + 32); o += 32; return b58encode(s); },
    skip(n) { o += n; },
    get left() { return buf.length - o; },
  };
}
export function decodeCurve(buf) {
  const r = rd(buf);
  const c = { vt: r.u64(), vq: r.u64(), realBase: r.u64(), realQuote: r.u64(), supply: r.u64(), complete: r.bool(), creator: null, quoteMint: null };
  if (r.left >= 32) c.creator = r.pub();
  if (r.left >= 2) r.skip(2);
  if (r.left >= 32) c.quoteMint = r.pub();
  return c;
}
/** Pump Global: initial_real_token_reserves is the 3rd u64 after initialized(1)+authority(32)+fee_recipient(32). */
export function decodeGlobalInitialReal(buf) {
  const r = rd(buf); r.skip(1 + 32 + 32); r.u64(); r.u64(); return r.u64();
}
export function decodePool(buf) {
  const r = rd(buf); r.skip(1 + 2); r.pub(); // bump, index, creator
  const baseMint = r.pub(), quoteMint = r.pub(); r.pub();
  return { baseMint, quoteMint, baseVault: r.pub(), quoteVault: r.pub() };
}
export const tokenAmount = (acc) => new DataView(acc.buffer, acc.byteOffset, acc.byteLength).getBigUint64(64, true);
