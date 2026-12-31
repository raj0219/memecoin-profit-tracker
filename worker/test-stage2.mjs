// Offline harness: feeds fixture accounts/trades through stage2 and checks what it would write + how the engine judges it.
import assert from "node:assert/strict";
import { startStage2 } from "./stage2.mjs";
import { evaluate } from "./engine.mjs";
import { curvePda } from "./solana.mjs";
import { b58decode } from "./parse.mjs";

const mint = "DfMxre4cKmvogbLrPigxmibVTTQDuzjdXojWzjCXXhzj";
const creator = "5ZiE3vAkrdXBgyFL7KqG3RoEGBws4CjRcXVbABDLZTgx";
const w = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const curve = Buffer.concat([Buffer.from([23,183,248,55,96,216,172,96]), w(900_000_000_000_000n), w(35_000_000_000n), w(500_000_000_000_000n), w(8_000_000_000n), w(1_000_000_000_000_000n), Buffer.from([0]), Buffer.from(b58decode(creator)), Buffer.from([0,0]), Buffer.from(b58decode("So11111111111111111111111111111111111111112"))]);
const writes = [];
const sb = async (path, init = {}) => {
  if (init.method) { writes.push({ path, body: JSON.parse(init.body) }); return null; }
  if (path.startsWith("tokens?")) return [{ mint, creator }];
  if (path.startsWith("tracked_tokens?")) return [{ mint, created_at: new Date(Date.now() - 600_000).toISOString() }];
  if (path.startsWith("token_state?")) return [];
  return [];
};
const rpc = async (method, params) => {
  if (method === "getAccountInfo") return { value: null };
  if (method === "getMultipleAccounts") return { value: params[0].map((k) => (k === curvePda(mint) ? { data: [curve.toString("base64"), "base64"] } : null)) };
  throw new Error("unexpected " + method);
};
const s2 = startStage2({ sb, rpc, log: () => {}, storeEvents: async () => {}, refreshTracked: () => {}, getTracked: () => new Map() });
// 40 buyers + creator sell in the last 5 minutes
const now = Date.now();
for (let i = 0; i < 40; i++) s2.onTrade(mint, "sig" + i, 0, { side: "buy", wallet: "W" + i, solLamports: 500_000_000n, tokenRaw: 15_000_000_000n, blockTime: Math.floor((now - i * 5000) / 1000), feeBps: 125 });
s2.onTrade(mint, "sigC", 0, { side: "sell", wallet: creator, solLamports: 100_000_000n, tokenRaw: 3_000_000_000n, blockTime: Math.floor(now / 1000), feeBps: 125 });
await new Promise((r) => setTimeout(r, 11_500)); // first state tick fires at 8s
const row = writes.find((x) => x.path.startsWith("token_state"))?.body[0];
assert.ok(row, "state row written");
assert.equal(row.venue, "bonding_curve"); assert.equal(row.metrics.unique_buyers_total, 40); assert.equal(row.metrics.creator_sells, 1);
assert.ok(row.progress_pct > 35 && row.progress_pct < 45, String(row.progress_pct)); // 1-(500/793.1)=37%
const ev = evaluate({ ...row, top10_pct: 15, creator_pct: 0.5 }, { mint, created_at: new Date(now - 600_000).toISOString(), history_complete: true }, { unknownWalletRisk: "ignore" }, { solUsd: 150, now });
assert.equal(ev.status, "REJECT"); assert.ok(ev.critical[0].includes("Creator has sold"));
console.log("stage2 harness passed: progress", row.progress_pct.toFixed(1) + "%", "score", ev.score);
process.exit(0);
