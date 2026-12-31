import assert from "node:assert/strict";
import { decodeEvent, eventsFromLogs, eventsFromInner, b58encode, b58decode } from "./parse.mjs";
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const i64 = (n) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };
const key = (i) => Buffer.alloc(32, i);
const trade = Buffer.concat([Buffer.from([189,219,127,211,78,230,97,238]), key(1), u64(2_000_000_000), u64(60_000_000_000), Buffer.from([1]), key(2), i64(1_700_000_000), u64(32_000_000_000), u64(1_000_000_000_000_000), u64(2_000_000_000), u64(700_000_000_000_000), Buffer.alloc(200)]);
const ev = decodeEvent(new Uint8Array(trade));
assert.equal(ev.side, "buy"); assert.equal(ev.solLamports, 2_000_000_000n); assert.equal(ev.mint, b58encode(key(1))); assert.equal(ev.wallet, b58encode(key(2)));
// via logs
assert.equal(eventsFromLogs(["Program log: x", "Program data: " + trade.toString("base64")]).length, 1);
// via event-CPI inner instruction
const cpi = Buffer.concat([Buffer.from([228,69,165,46,81,203,154,29]), trade]);
const inner = eventsFromInner({ innerInstructions: [{ instructions: [{ data: b58encode(cpi) }] }] });
assert.equal(inner.length, 1); assert.equal(inner[0].tokenRaw, 60_000_000_000n);
// amm sell
const sell = Buffer.concat([Buffer.from([62,47,55,10,165,3,220,42]), i64(1_700_000_001), u64(5_000_000), u64(1), u64(0), u64(0), u64(100), u64(200), u64(3_000_000), u64(25), u64(7500), u64(5), u64(1500), u64(3_000_000), u64(2_950_000), key(7), key(8), Buffer.alloc(300)]);
const s = decodeEvent(new Uint8Array(sell));
assert.equal(s.side, "sell"); assert.equal(s.ref, b58encode(key(7))); assert.equal(s.wallet, b58encode(key(8))); assert.equal(s.solLamports, 2_950_000n); assert.equal(s.tokenRaw, 5_000_000n);
// amm buy
const buy = Buffer.concat([Buffer.from([103,244,82,31,44,245,119,119]), i64(1_700_000_002), u64(9_000_000), u64(1), u64(0), u64(0), u64(100), u64(200), u64(4_000_000), u64(25), u64(10_000), u64(5), u64(2_000), u64(4_010_000), u64(4_020_000), key(7), key(9), Buffer.alloc(300)]);
const b = decodeEvent(new Uint8Array(buy));
assert.equal(b.side, "buy"); assert.equal(b.wallet, b58encode(key(9))); assert.equal(b.solLamports, 4_020_000n); assert.equal(b.tokenRaw, 9_000_000n);
assert.deepEqual([...b58decode(b58encode(key(5)))], [...key(5)]);
console.log("worker parser tests passed");
