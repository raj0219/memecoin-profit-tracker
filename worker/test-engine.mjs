import assert from "node:assert/strict";
import { evaluate, exitCostPct, solToGraduate, DEFAULT_SETTINGS } from "./engine.mjs";
const now = Date.now();
const token = { mint: "M", created_at: new Date(now - 120_000).toISOString(), history_complete: true };
const base = { mint: "M", venue: "bonding_curve", price_sol: 3e-8, mcap_sol: 30, progress_pct: 20, remaining_tokens: "600000000000000", liquidity_sol: 10, vq: "40000000000", vt: "800000000000000", fee_bps: 125, complete: false, top10_pct: 18, creator_pct: 1.2, holders_at: "x", state_at: "x",
  metrics: { unique_buyers_total: 30, unique_buyers_5m: 30, unique_sellers_5m: 5, buy_vol_sol_5m: 20, sell_vol_sol_5m: 8, trades_5m: 60, wallets_5m: 35, creator_sells: 0, creator_bought: true, price_now: 3e-8, price_5m_ago: 2.5e-8, price_peak: 3.1e-8, observed_since: now - 400_000 } };
// all computable rules pass, wallet-risk unknown => REVIEW (never PASS on missing data)
let e = evaluate(base, token, {}, { solUsd: 150, now });
assert.equal(e.status, "REVIEW"); assert.equal(e.stage, "new_launch"); assert.ok(e.missing.some((x) => /sniper/i.test(x)));
assert.equal(e.breakdown.find((b) => b.name.startsWith("Sniper")).score, 0); assert.ok(e.unavailablePoints >= 10);
// user turns the unknown-wallet block off => PASS
e = evaluate(base, token, { unknownWalletRisk: "ignore" }, { solUsd: 150, now });
assert.equal(e.status, "PASS", JSON.stringify(e.rules));
// hard fail
e = evaluate({ ...base, top10_pct: 40 }, token, { unknownWalletRisk: "ignore" }, { solUsd: 150, now });
assert.equal(e.status, "REJECT"); assert.ok(e.rules.find((r) => r.key === "top10").result === "fail");
// critical flag overrides a high score
e = evaluate({ ...base, metrics: { ...base.metrics, creator_sells: 2 } }, token, { unknownWalletRisk: "ignore" }, { solUsd: 150, now });
assert.equal(e.status, "REJECT"); assert.ok(e.critical.length === 1);
// manual-scanned token (history incomplete) can never pass on buyer counts
e = evaluate(base, { ...token, history_complete: false }, { unknownWalletRisk: "ignore" }, { solUsd: 150, now });
assert.equal(e.status, "REVIEW");
// migrated tokens get the pool liquidity rule, curve tokens do not
e = evaluate({ ...base, venue: "pumpswap", complete: true, liquidity_sol: 20 }, token, { unknownWalletRisk: "ignore" }, { solUsd: 150, now });
assert.equal(e.stage, "migrated"); assert.equal(e.rules.find((r) => r.key === "pool").result, "fail"); // 20 SOL*150 = $3k < $10k
assert.equal(evaluate(base, token, {}, { solUsd: 150, now }).rules.find((r) => r.key === "pool"), undefined);
// final stretch
assert.equal(evaluate({ ...base, progress_pct: 85 }, token, {}, { solUsd: 150, now }).stage, "final_stretch");
// no state => REVIEW, data incomplete
assert.equal(evaluate(null, token, {}, {}).status, "REVIEW");
// math parity with src/lib/pump/math.ts quoteExit (0.5 SOL on a fresh curve, 125 bps) ≈ 2.87%
const c = exitCostPct("30000000000", "1073000000000000", 125, 500_000_000);
assert.ok(Math.abs(c - 2.87) < 0.05, String(c));
const g = solToGraduate("30000000000", "1073000000000000", "793100000000000");
assert.ok(g > 80 && g < 90, String(g)); // ~85 SOL to fill the curve
console.log("engine tests passed", DEFAULT_SETTINGS.minIndependentBuyers);
