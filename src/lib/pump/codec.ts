// Dependency-free Solana helpers: base58, sha256 (WebCrypto), ed25519 on-curve check, PDA derivation.
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function b58encode(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  return "1".repeat(zeros) + out;
}

export function b58decode(str: string): Uint8Array {
  let n = 0n;
  for (const ch of str) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error("Invalid base58 character");
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  let zeros = 0;
  while (zeros < str.length && str[zeros] === "1") zeros++;
  return new Uint8Array([...new Array(zeros).fill(0), ...bytes]);
}

export function b64decode(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const buf = await crypto.subtle.digest("SHA-256", data as BufferSource);
  return new Uint8Array(buf);
}

const P = 2n ** 255n - 19n;
const D = (-121665n * modInv(121666n)) % P;

function mod(a: bigint, m = P) {
  const r = a % m;
  return r >= 0n ? r : r + m;
}
function modPow(b: bigint, e: bigint, m = P) {
  let r = 1n;
  b = mod(b, m);
  while (e > 0n) {
    if (e & 1n) r = (r * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return r;
}
function modInv(a: bigint) {
  return modPow(a, P - 2n);
}

/** True when the 32 bytes decode to a valid ed25519 point (such keys are NOT valid PDAs). */
export function isOnCurve(bytes: Uint8Array): boolean {
  if (bytes.length !== 32) return false;
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(bytes[i] ?? 0);
  y &= (1n << 255n) - 1n;
  if (y >= P) return false;
  const y2 = mod(y * y);
  const u = mod(y2 - 1n);
  const v = mod(D * y2 + 1n);
  const x2 = mod(u * modInv(v));
  if (x2 === 0n) return true;
  // x2 is a square iff x2^((p-1)/2) == 1
  return modPow(x2, (P - 1n) / 2n) === 1n;
}

const enc = new TextEncoder();
export type Seed = Uint8Array | string;

export async function findProgramAddress(seeds: Seed[], programId: string): Promise<{ address: string; bump: number }> {
  const prog = b58decode(programId);
  const parts = seeds.map((s) => (typeof s === "string" ? enc.encode(s) : s));
  const marker = enc.encode("ProgramDerivedAddress");
  for (let bump = 255; bump >= 0; bump--) {
    const total = parts.reduce((n, p) => n + p.length, 0) + 1 + prog.length + marker.length;
    const buf = new Uint8Array(total);
    let o = 0;
    for (const p of parts) {
      buf.set(p, o);
      o += p.length;
    }
    buf[o++] = bump;
    buf.set(prog, o);
    o += prog.length;
    buf.set(marker, o);
    const hash = await sha256(buf);
    if (!isOnCurve(hash)) return { address: b58encode(hash), bump };
  }
  throw new Error("No viable PDA bump");
}

/** Little-endian readers over a DataView. */
export class Reader {
  private o: number;
  private v: DataView;
  constructor(private bytes: Uint8Array, offset = 0) {
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.o = offset;
  }
  get offset() {
    return this.o;
  }
  get remaining() {
    return this.bytes.length - this.o;
  }
  u8() {
    return this.v.getUint8(this.o++);
  }
  bool() {
    return this.u8() !== 0;
  }
  u16() {
    const x = this.v.getUint16(this.o, true);
    this.o += 2;
    return x;
  }
  u64(): bigint {
    const x = this.v.getBigUint64(this.o, true);
    this.o += 8;
    return x;
  }
  u128(): bigint {
    const lo = this.u64();
    const hi = this.u64();
    return (hi << 64n) | lo;
  }
  i128(): bigint {
    const u = this.u128();
    return u >= 1n << 127n ? u - (1n << 128n) : u;
  }
  pubkey(): string {
    const s = this.bytes.slice(this.o, this.o + 32);
    this.o += 32;
    return b58encode(s);
  }
  skip(n: number) {
    this.o += n;
  }
}
