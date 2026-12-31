// Parses Pump / PumpSwap trade events from a transaction's logs or inner instructions.
// Layouts taken from the official IDLs (pump-fun/pump-public-docs). Only the leading, stable fields are read.
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function b58encode(bytes) {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  return "1".repeat(zeros) + out;
}
export function b58decode(str) {
  let n = 0n;
  for (const ch of str) { const i = ALPHABET.indexOf(ch); if (i < 0) throw new Error("bad base58"); n = n * 58n + BigInt(i); }
  const bytes = [];
  while (n > 0n) { bytes.unshift(Number(n & 0xffn)); n >>= 8n; }
  let zeros = 0;
  while (zeros < str.length && str[zeros] === "1") zeros++;
  return Uint8Array.from([...new Array(zeros).fill(0), ...bytes]);
}

const DISC = {
  pumpTrade: [189, 219, 127, 211, 78, 230, 97, 238],
  pumpCreate: [27, 114, 169, 77, 222, 235, 99, 118],
  ammBuy: [103, 244, 82, 31, 44, 245, 119, 119],
  ammSell: [62, 47, 55, 10, 165, 3, 220, 42],
};
const EVENT_CPI_TAG = [228, 69, 165, 46, 81, 203, 154, 29]; // anchor emit_cpi! instruction tag
const startsWith = (a, p, o = 0) => p.every((v, i) => a[o + i] === v);

function reader(bytes, off = 8) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = off;
  return {
    u64() { const x = v.getBigUint64(o, true); o += 8; return x; },
    i64() { const x = v.getBigInt64(o, true); o += 8; return x; },
    bool() { return v.getUint8(o++) !== 0; },
    pub() { const s = bytes.slice(o, o + 32); o += 32; return b58encode(s); },
    str() { const n = v.getUint32(o, true); o += 4; const t = new TextDecoder().decode(bytes.slice(o, o + n)); o += n; return t; },
    skip(n) { o += n; },
  };
}

/** @returns normalized trade or null. venue: 'pumpfun' | 'pumpswap'. `ref` = mint (pump) or pool (amm). */
export function decodeEvent(bytes) {
  if (bytes.length < 16) return null;
  if (startsWith(bytes, DISC.pumpCreate)) {
    const r = reader(bytes);
    const name = r.str(), symbol = r.str(), uri = r.str();
    const mint = r.pub(), bondingCurve = r.pub(), user = r.pub(), creator = r.pub();
    return { venue: "create", ref: mint, mint, name, symbol, uri, bondingCurve, user, creator, blockTime: Number(r.i64()) };
  }
  if (startsWith(bytes, DISC.pumpTrade)) {
    const r = reader(bytes);
    const mint = r.pub(), sol = r.u64(), tok = r.u64(), isBuy = r.bool(), user = r.pub(), ts = r.i64();
    const vSol = r.u64(), vTok = r.u64(), rSol = r.u64(), rTok = r.u64();
    let feeBps = null;
    try { r.skip(32); const fb = r.u64(); r.skip(8 + 32); const cb = r.u64(); feeBps = Number(fb + cb); } catch { /* older event layout */ }
    return { venue: "pumpfun", ref: mint, mint, side: isBuy ? "buy" : "sell", wallet: user, solLamports: sol, tokenRaw: tok, blockTime: Number(ts), reservesQuote: vSol, reservesBase: vTok, realQuote: rSol, realBase: rTok, feeBps };
  }
  if (startsWith(bytes, DISC.ammBuy)) {
    // BuyEvent: timestamp, base_amount_out, max_quote_in, user_base, user_quote, pool_base, pool_quote, quote_amount_in, lp_bps, lp_fee, protocol_bps, protocol_fee, quote_in_with_lp_fee, user_quote_amount_in, pool, user
    const r = reader(bytes);
    const ts = r.i64(), baseOut = r.u64(); r.skip(8 * 3);
    const poolBase = r.u64(), poolQuote = r.u64();
    // re-read in order: after pool reserves come quote_amount_in ...
    const quoteIn = r.u64(); r.skip(8 * 5); const userQuoteIn = r.u64(); const pool = r.pub(); const user = r.pub();
    return { venue: "pumpswap", ref: pool, mint: null, side: "buy", wallet: user, solLamports: userQuoteIn || quoteIn, tokenRaw: baseOut, blockTime: Number(ts), reservesQuote: poolQuote, reservesBase: poolBase };
  }
  if (startsWith(bytes, DISC.ammSell)) {
    // SellEvent: timestamp, base_amount_in, min_quote_out, user_base, user_quote, pool_base, pool_quote, quote_amount_out, lp_bps, lp_fee, protocol_bps, protocol_fee, quote_out_without_lp_fee, user_quote_amount_out, pool, user
    const r = reader(bytes);
    const ts = r.i64(), baseIn = r.u64(); r.skip(8 * 3);
    const poolBase = r.u64(), poolQuote = r.u64();
    const quoteOut = r.u64(); r.skip(8 * 5); const userQuoteOut = r.u64(); const pool = r.pub(); const user = r.pub();
    return { venue: "pumpswap", ref: pool, mint: null, side: "sell", wallet: user, solLamports: userQuoteOut || quoteOut, tokenRaw: baseIn, blockTime: Number(ts), reservesQuote: poolQuote, reservesBase: poolBase };
  }
  return null;
}

/** Collect events from a getTransaction result (jsonParsed=false, base64/json) and/or log messages. */
export function eventsFromLogs(logs) {
  const out = [];
  for (const line of logs ?? []) {
    if (!line.startsWith("Program data: ")) continue;
    try {
      const bin = Buffer.from(line.slice("Program data: ".length), "base64");
      const ev = decodeEvent(new Uint8Array(bin));
      if (ev) out.push(ev);
    } catch { /* ignore non-event data */ }
  }
  return out;
}

export function eventsFromInner(meta) {
  const out = [];
  for (const group of meta?.innerInstructions ?? []) {
    for (const ix of group.instructions ?? []) {
      if (typeof ix.data !== "string") continue;
      try {
        const raw = b58decode(ix.data);
        if (!startsWith(raw, EVENT_CPI_TAG)) continue;
        const ev = decodeEvent(raw.slice(8));
        if (ev) out.push(ev);
      } catch { /* ignore */ }
    }
  }
  return out;
}

export function parseTransaction(logs, meta) {
  const fromLogs = eventsFromLogs(logs ?? meta?.logMessages);
  if (fromLogs.length) return fromLogs;
  return eventsFromInner(meta);
}
