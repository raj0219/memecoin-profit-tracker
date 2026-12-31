// Stage 2: automatic discovery + token state + rolling metrics + holder snapshots.
// Runs inside the same long-lived worker. Holder/wallet work is asynchronous and never blocks trade ingestion.
import { parseTransaction } from "./parse.mjs";
import { PUMP, pda, curvePda, canonicalPoolPda, decodeCurve, decodePool, decodeGlobalInitialReal, tokenAmount } from "./solana.mjs";

const MAX_TRACKED = Number(process.env.MAX_TRACKED || 60);
const DISCOVERY = (process.env.DISCOVERY || "on") !== "off";
const FALLBACK_INITIAL_REAL = 793_100_000_000_000n; // used only if the Global account cannot be read (flagged in logs)

export function startStage2({ sb, rpc, log, storeEvents, refreshTracked, getTracked }) {
  // ---------- rolling aggregator (fed by live trades; rebuilt from the DB on start) ----------
  const agg = new Map(); // mint -> { trades: [{t, side, sol, wallet, price}], buyers:Set, wallets:Map, peak }
  const A = (mint) => {
    let a = agg.get(mint);
    if (!a) agg.set(mint, (a = { trades: [], buyers: new Set(), wallets: new Map(), peak: 0, firstSeen: Date.now() }));
    return a;
  };
  function addTrade(mint, t) {
    const a = A(mint);
    if (a.trades.some((x) => x.k === t.k)) return;
    a.trades.push(t);
    a.trades.sort((x, y) => x.t - y.t);
    if (a.trades.length > 4000) a.trades.splice(0, a.trades.length - 4000);
    const w = a.wallets.get(t.wallet) ?? { buys: 0, sells: 0, sellSol: 0 };
    if (t.side === "buy") { a.buyers.add(t.wallet); w.buys++; } else { w.sells++; w.sellSol += t.sol; }
    a.wallets.set(t.wallet, w);
    if (t.price > a.peak) a.peak = t.price;
  }
  const onTrade = (mint, sig, idx, ev) => addTrade(mint, { k: `${sig}:${idx}`, t: (ev.blockTime || Math.floor(Date.now() / 1000)) * 1000, side: ev.side, sol: Number(ev.solLamports) / 1e9, wallet: ev.wallet, price: Number(ev.tokenRaw) > 0 ? (Number(ev.solLamports) / 1e9) / (Number(ev.tokenRaw) / 1e6) : 0, fee: ev.feeBps });

  function metricsFor(mint, creator, trackedSince) {
    const a = agg.get(mint);
    const now = Date.now(), w5 = now - 300_000, w10 = now - 600_000;
    if (!a) return { observed_since: trackedSince, unique_buyers_total: 0, unique_buyers_5m: 0, unique_buyers_prev5m: 0, unique_sellers_5m: 0, buy_vol_sol_5m: 0, sell_vol_sol_5m: 0, trades_5m: 0, wallets_5m: 0, creator_sells: 0, creator_sold_sol: 0, creator_bought: false };
    const r5 = a.trades.filter((x) => x.t >= w5);
    const prev = a.trades.filter((x) => x.t >= w10 && x.t < w5);
    const set = (arr, side) => new Set(arr.filter((x) => x.side === side).map((x) => x.wallet));
    const cw = creator ? a.wallets.get(creator) : null;
    const last = a.trades[a.trades.length - 1];
    const old = [...a.trades].reverse().find((x) => x.t <= w5);
    return {
      observed_since: trackedSince,
      unique_buyers_total: a.buyers.size,
      unique_buyers_5m: set(r5, "buy").size,
      unique_buyers_prev5m: set(prev, "buy").size,
      unique_sellers_5m: set(r5, "sell").size,
      buy_vol_sol_5m: r5.filter((x) => x.side === "buy").reduce((s, x) => s + x.sol, 0),
      sell_vol_sol_5m: r5.filter((x) => x.side === "sell").reduce((s, x) => s + x.sol, 0),
      trades_5m: r5.length,
      wallets_5m: new Set(r5.map((x) => x.wallet)).size,
      creator_bought: !!cw && cw.buys > 0,
      creator_sells: cw?.sells ?? 0,
      creator_sold_sol: cw?.sellSol ?? 0,
      price_now: last?.price ?? null,
      price_5m_ago: old?.price ?? null,
      price_peak: a.peak || null,
      last_fee_bps: last?.fee ?? null,
    };
  }

  // ---------- discovery (global subscription is handled in index.mjs; it calls onGlobalLogs) ----------
  const seenCreate = new Set();
  const queue = [];
  let working = false;
  function onGlobalLogs(sig, logs) {
    if (!DISCOVERY || seenCreate.has(sig)) return;
    if (!logs?.some((l) => l.includes("Instruction: Create"))) return;
    seenCreate.add(sig);
    if (seenCreate.size > 20000) seenCreate.clear();
    queue.push(sig);
    void drain();
  }
  async function drain() {
    if (working) return;
    working = true;
    try {
      while (queue.length) {
        const sig = queue.shift();
        try { await handleCreate(sig); } catch (e) { log("discovery error", String(e.message || e)); }
        await new Promise((r) => setTimeout(r, 200)); // ≤5 tx fetches / second (free-plan RPC limit is 10 req/s)
      }
    } finally { working = false; }
  }
  async function handleCreate(sig) {
    let tx = null;
    for (let i = 0; i < 4 && !tx; i++) {
      tx = await rpc("getTransaction", [sig, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
      if (!tx) await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
    if (!tx?.meta || tx.meta.err) return;
    const events = parseTransaction(tx.meta.logMessages, tx.meta);
    const create = events.find((e) => e.venue === "create");
    if (!create) return;
    const mint = create.mint;
    const createdAt = new Date((create.blockTime || tx.blockTime || Math.floor(Date.now() / 1000)) * 1000).toISOString();
    await sb("tokens?on_conflict=mint", { method: "POST", headers: { prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify([{
      mint, name: create.name, symbol: create.symbol, uri: create.uri, creator: create.creator, curve_address: create.bondingCurve,
      pool_address: canonicalPoolPda(mint), created_at: createdAt, created_signature: sig, history_complete: true, discovered_via: "stream",
    }]) });
    await sb("tracked_tokens?on_conflict=mint", { method: "POST", headers: { prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify([{
      mint, curve_address: create.bondingCurve, pool_address: canonicalPoolPda(mint), active: true, source: "discovery",
    }]) });
    // the creator's own first buy sits in the same transaction
    const trades = events.filter((e) => e.venue === "pumpfun");
    if (trades.length) await storeEvents(sig, events, "confirmed", tx.slot);
    refreshTracked();
    log("discovered", create.symbol, mint);
  }

  // ---------- state loop ----------
  let initialReal = FALLBACK_INITIAL_REAL;
  (async () => {
    try {
      const g = await rpc("getAccountInfo", [globalPda(), { encoding: "base64", commitment: "confirmed" }]);
      if (g?.value) initialReal = decodeGlobalInitialReal(Buffer.from(g.value.data[0], "base64"));
      else log("WARN pump Global account unreadable; using fallback initial reserves");
    } catch (e) { log("WARN could not read pump Global", String(e.message || e)); }
  })();
  function globalPda() { return pda(["global"], PUMP); }

  async function multi(keys) {
    const out = [];
    for (let i = 0; i < keys.length; i += 100) {
      const res = await rpc("getMultipleAccounts", [keys.slice(i, i + 100), { encoding: "base64", commitment: "confirmed" }]);
      out.push(...res.value.map((v) => (v ? Buffer.from(v.data[0], "base64") : null)));
    }
    return out;
  }

  let trackedMeta = new Map(); // mint -> { creator, since }
  async function loadMeta() {
    const rows = await sb("tokens?select=mint,creator&order=created_at.desc&limit=500");
    const tr = await sb("tracked_tokens?select=mint,created_at&active=eq.true&limit=500");
    const creators = new Map((rows || []).map((r) => [r.mint, r.creator]));
    trackedMeta = new Map((tr || []).map((r) => [r.mint, { creator: creators.get(r.mint) ?? null, since: new Date(r.created_at).getTime() }]));
  }

  async function stateTick() {
    await loadMeta();
    const mints = [...trackedMeta.keys()].slice(0, 200);
    if (!mints.length) return;
    const curves = await multi(mints.map(curvePda));
    const rows = [];
    const needPool = [];
    mints.forEach((mint, i) => {
      const buf = curves[i];
      const c = buf ? safe(() => decodeCurve(buf)) : null;
      if (c && !c.complete) {
        const solQ = !c.quoteMint || c.quoteMint === "So11111111111111111111111111111111111111112" || c.quoteMint === "11111111111111111111111111111111";
        const meta = trackedMeta.get(mint);
        const progress = initialReal > 0n ? Math.min(100, Math.max(0, (1 - Number(c.realBase) / Number(initialReal)) * 100)) : null;
        const m = metricsFor(mint, meta?.creator || c.creator, meta?.since);
        rows.push({
          mint, venue: "bonding_curve", complete: false, quote_unsupported: !solQ, creator: c.creator,
          price_sol: Number(c.vt) ? (Number(c.vq) / 1e9) / (Number(c.vt) / 1e6) : null,
          mcap_sol: Number(c.vt) ? Number((c.vq * c.supply) / c.vt) / 1e9 : null,
          progress_pct: progress, remaining_tokens: c.realBase.toString(), liquidity_sol: Number(c.realQuote) / 1e9,
          vq: c.vq.toString(), vt: c.vt.toString(), supply: c.supply.toString(), fee_bps: m.last_fee_bps ?? 125, metrics: m, state_at: new Date().toISOString(),
        });
      } else needPool.push({ mint, curveCreator: c?.creator ?? null });
    });
    if (needPool.length) {
      const pools = await multi(needPool.map((x) => canonicalPoolPda(x.mint)));
      const live = [];
      needPool.forEach((x, i) => { if (pools[i]) { const p = safe(() => decodePool(pools[i])); if (p) live.push({ ...x, p }); } });
      if (live.length) {
        const vaults = await multi(live.flatMap((x) => [x.p.baseVault, x.p.quoteVault]));
        live.forEach((x, i) => {
          const b = vaults[i * 2], q = vaults[i * 2 + 1];
          if (!b || !q) return;
          const base = tokenAmount(b), quote = tokenAmount(q);
          const meta = trackedMeta.get(x.mint);
          const m = metricsFor(x.mint, meta?.creator || x.curveCreator, meta?.since);
          rows.push({
            mint: x.mint, venue: "pumpswap", complete: true, quote_unsupported: x.p.quoteMint !== "So11111111111111111111111111111111111111112", creator: meta?.creator || x.curveCreator,
            price_sol: base > 0n ? (Number(quote) / 1e9) / (Number(base) / 1e6) : null, mcap_sol: base > 0n ? ((Number(quote) / 1e9) / (Number(base) / 1e6)) * 1000 : null,
            progress_pct: 100, remaining_tokens: "0", liquidity_sol: Number(quote) / 1e9, vq: quote.toString(), vt: base.toString(), supply: "1000000000000000", fee_bps: 125,
            metrics: m, state_at: new Date().toISOString(),
          });
        });
      }
    }
    if (rows.length) await sb("token_state?on_conflict=mint", { method: "POST", headers: { prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(rows) });
  }

  // ---------- holder snapshots (async, rate-limited) ----------
  async function holdersTick() {
    const states = await sb("token_state?select=mint,holders_at,state_at,creator,supply,venue&order=holders_at.asc.nullsfirst&limit=3");
    for (const s of states || []) {
      try {
        const sup = Number(s.supply || 0);
        if (!sup) continue;
        const big = await rpc("getTokenLargestAccounts", [s.mint, { commitment: "confirmed" }]);
        const top = (big?.value ?? []).slice(0, 20);
        const accs = await rpc("getMultipleAccounts", [top.map((t) => t.address), { encoding: "jsonParsed", commitment: "confirmed" }]);
        const venueOwners = new Set([curvePda(s.mint), canonicalPoolPda(s.mint)]);
        let sum = 0, counted = 0;
        top.forEach((t, i) => {
          const owner = accs?.value?.[i]?.data?.parsed?.info?.owner;
          if (owner && venueOwners.has(owner)) return; // exclude the bonding-curve / pool vault
          if (counted < 10) { sum += Number(t.amount); counted++; }
        });
        let creatorPct = null;
        if (s.creator) {
          const ta = await rpc("getTokenAccountsByOwner", [s.creator, { mint: s.mint }, { encoding: "jsonParsed", commitment: "confirmed" }]);
          const amt = (ta?.value ?? []).reduce((a, v) => a + Number(v.account.data.parsed.info.tokenAmount.amount), 0);
          creatorPct = (amt / sup) * 100;
        }
        await sb(`token_state?mint=eq.${s.mint}`, { method: "PATCH", headers: { prefer: "return=minimal" }, body: JSON.stringify({ top10_pct: (sum / sup) * 100, creator_pct: creatorPct, holders_at: new Date().toISOString() }) });
      } catch (e) {
        log("holders failed", s.mint, String(e.message || e));
        await sb(`token_state?mint=eq.${s.mint}`, { method: "PATCH", headers: { prefer: "return=minimal" }, body: JSON.stringify({ holders_at: new Date().toISOString() }) }).catch(() => {});
      }
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  // ---------- eviction: keep the tracked set bounded (free-plan friendly) ----------
  async function evict() {
    const rows = await sb("tracked_tokens?select=mint,created_at&active=eq.true&source=eq.discovery&order=created_at.desc&limit=1000");
    if (!rows || rows.length <= MAX_TRACKED) return;
    const watch = new Set(((await sb("watchlist?select=mint&limit=2000")) || []).map((w) => w.mint));
    const drop = rows.slice(MAX_TRACKED).filter((r) => !watch.has(r.mint)).map((r) => r.mint);
    for (let i = 0; i < drop.length; i += 50) {
      const list = drop.slice(i, i + 50).map((m) => `"${m}"`).join(",");
      await sb(`tracked_tokens?mint=in.(${list})`, { method: "PATCH", headers: { prefer: "return=minimal" }, body: JSON.stringify({ active: false }) });
    }
    if (drop.length) log("evicted", drop.length, "old tokens (MAX_TRACKED=", MAX_TRACKED, ")");
  }

  // ---------- rebuild aggregator from the DB after a restart ----------
  async function rebuild() {
    try {
      await loadMeta();
      const mints = [...trackedMeta.keys()];
      for (let i = 0; i < mints.length; i += 20) {
        const list = mints.slice(i, i + 20).map((m) => `"${m}"`).join(",");
        const rows = await sb(`token_transactions?select=signature,event_index,mint,side,wallet,sol_amount,token_amount,block_time&mint=in.(${list})&order=block_time.desc&limit=5000`);
        for (const r of rows || []) addTrade(r.mint, { k: `${r.signature}:${r.event_index}`, t: new Date(r.block_time).getTime(), side: r.side, sol: Number(r.sol_amount), wallet: r.wallet, price: Number(r.token_amount) > 0 ? Number(r.sol_amount) / Number(r.token_amount) : 0 });
      }
      log("aggregator rebuilt for", mints.length, "tokens");
    } catch (e) { log("rebuild failed", String(e.message || e)); }
  }

  const every = (ms, fn, name) => setInterval(() => fn().catch((e) => log(name, "failed", String(e.message || e))), ms);
  rebuild().then(() => { every(8_000, stateTick, "state"); every(6_000, holdersTick, "holders"); every(60_000, evict, "evict"); });
  return { onGlobalLogs, onTrade, enabled: DISCOVERY };
}

function safe(fn) { try { return fn(); } catch { return null; } }
