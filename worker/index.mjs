// Pilot streaming worker — long-running Node process (NOT a serverless function).
// Watches the bonding-curve / PumpSwap-pool accounts of the tokens in `tracked_tokens` over Solana WebSockets,
// decodes trade events, and upserts them into Supabase (provisional → confirmed). The web app reads via Realtime.
import WebSocket from "ws";
import { parseTransaction } from "./parse.mjs";
import { startStage2 } from "./stage2.mjs";
import { PUMP, pda } from "./solana.mjs";
const MINT_AUTHORITY = pda(["mint-authority"], PUMP); // only token-creation transactions mention this account

const env = process.env;
const SUPABASE_URL = (env.SUPABASE_URL || "").replace(/\/+$/, "");
const SERVICE_KEY = env.SUPABASE_SERVICE_ROLE_KEY || ""; // server-only secret. Never put this in the web app.
const HELIUS_KEY = env.HELIUS_API_KEY || "";
const RPC_URL = env.SOLANA_RPC_URL || (HELIUS_KEY ? `https://mainnet.helius-rpc.com/?api-key=${HELIUS_KEY}` : "https://api.mainnet-beta.solana.com");
const WS_URL = env.HELIUS_STREAM_ENDPOINT || env.SOLANA_WS_URL || (HELIUS_KEY ? `wss://mainnet.helius-rpc.com/?api-key=${HELIUS_KEY}` : "wss://api.mainnet-beta.solana.com");
if (!SUPABASE_URL || !SERVICE_KEY) { console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY"); process.exit(1); }

process.on("unhandledRejection", (e) => console.error("unhandledRejection", e));
process.on("uncaughtException", (e) => console.error("uncaughtException", e));
const log = (...a) => console.log(new Date().toISOString(), ...a);
const sbHeaders = { apikey: SERVICE_KEY, authorization: `Bearer ${SERVICE_KEY}`, "content-type": "application/json" };

async function sb(path, init = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...sbHeaders, ...(init.headers || {}) } });
  if (!res.ok) throw new Error(`Supabase ${path} -> ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json().catch(() => null);
}

// ---- rate-limited RPC (Helius free plan = 10 req/s; we stay under ~7/s and retry on 429) ----
const RPC_GAP_MS = Number(env.RPC_GAP_MS || 140);
let nextSlot = 0, pendingRpc = 0;
class ShedError extends Error { constructor() { super("shed"); } }
async function rpc(method, params, attempt = 0) {
  if (pendingRpc > 40 && method === "getTransaction") throw new ShedError();
  pendingRpc++;
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + RPC_GAP_MS;
  if (wait) await new Promise((r) => setTimeout(r, wait));
  pendingRpc--;
  const res = await fetch(RPC_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  if (res.status === 429) {
    if (attempt >= 4) throw new Error(`${method}: rate limited (HTTP 429) — slow down or upgrade the Helius plan`);
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    return rpc(method, params, attempt + 1);
  }
  const text = await res.text();
  let j;
  try { j = JSON.parse(text); } catch { throw new Error(`${method}: HTTP ${res.status} ${text.slice(0, 80)}`); }
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

// ---- tracked tokens ------------------------------------------------------------
/** address -> { mint } for both the bonding curve and the canonical pool address */
let byAddress = new Map();
const status = { received: 0, stored: 0, errors: 0, dropped: 0, lastEventAt: 0, lastError: "" };

async function loadTracked() {
  const rows = await sb("tracked_tokens?select=mint,curve_address,pool_address&active=eq.true&limit=200");
  const next = new Map();
  for (const r of rows || []) {
    if (r.curve_address) next.set(r.curve_address, r.mint);
    if (r.pool_address) next.set(r.pool_address, r.mint);
  }
  return next;
}

// ---- storing ------------------------------------------------------------------
const rank = { provisional: 0, confirmed: 1 };
const seen = new Map(); // key -> rank (dedupe within process)

async function store(sig, events, commitment, slot) {
  const rows = [];
  events.forEach((ev, i) => {
    if (ev.venue === "create") return;
    const mint = ev.mint || byAddress.get(ev.ref);
    if (!mint) return; // not one of ours
    const key = `${sig}:${i}`;
    const st = commitment === "processed" ? "provisional" : "confirmed";
    if ((seen.get(key) ?? -1) >= rank[st]) return;
    if (!seen.has(key) && stage2 && ev.venue !== "create") stage2.onTrade(mint, sig, i, ev); // aggregate each trade once
    seen.set(key, rank[st]);
    const sol = Number(ev.solLamports) / 1e9, tok = Number(ev.tokenRaw) / 1e6;
    rows.push({
      signature: sig, event_index: i, mint, venue: ev.venue, side: ev.side, wallet: ev.wallet,
      sol_amount: sol, token_amount: tok, price_sol: tok > 0 ? sol / tok : null,
      reserves_quote: ev.reservesQuote?.toString() ?? null, reserves_base: ev.reservesBase?.toString() ?? null,
      slot, block_time: ev.blockTime ? new Date(ev.blockTime * 1000).toISOString() : null,
      status: st, source: "solana-ws",
    });
  });
  if (!rows.length) return;
  if (seen.size > 50_000) seen.clear();
  await sb("token_transactions?on_conflict=signature,event_index", {
    method: "POST", headers: { prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(rows),
  });
  status.stored += rows.length; status.lastEventAt = Date.now();
}

const txCache = new Map(); // signature -> Promise<events> (processed + confirmed notifications share one fetch)
async function eventsForSignature(sig, commitment) {
  if (txCache.has(sig)) return txCache.get(sig);
  const p = (async () => {
    let events = [];
    let tx = null;
    for (let attempt = 0; attempt < 4 && !tx; attempt++) {
      tx = await rpc("getTransaction", [sig, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
      if (!tx) await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
    if (tx?.meta && !tx.meta.err) events = parseTransaction(tx.meta.logMessages, tx.meta);
    return events;
  })();
  txCache.set(sig, p);
  if (txCache.size > 3000) txCache.delete(txCache.keys().next().value);
  p.catch(() => txCache.delete(sig));
  return p;
}

const budget = new Map(); // address -> { n, at }  max ~3 transaction fetches/second per token so one hot token cannot starve the rest
function allow(address) {
  const now = Date.now();
  const b = budget.get(address) ?? { n: 0, at: now };
  if (now - b.at > 1000) { b.n = 0; b.at = now; }
  b.n++;
  budget.set(address, b);
  return b.n <= 3;
}

async function handleSignature(sig, commitment, slot, logs, address) {
  status.received++;
  try {
    if (!logs && address && !txCache.has(sig) && !allow(address)) { status.dropped++; return; }
    let events = parseTransaction(logs, null);
    if (!events.length) {
      events = await eventsForSignature(sig, commitment);
    }
    if (events.length) await store(sig, events, commitment, slot);
  } catch (e) {
    if (e instanceof ShedError) { status.dropped++; return; } // overloaded: skip this trade (counted, not an error)
    status.errors++; status.lastError = String(e.message || e);
    log("handleSignature error", sig, status.lastError);
  }
}

// ---- backfill after (re)connect ------------------------------------------------
const lastSig = new Map(); // address -> newest signature handled
async function backfill(address) {
  try {
    const opts = { limit: 15, commitment: "confirmed" };
    if (lastSig.get(address)) opts.until = lastSig.get(address);
    const sigs = await rpc("getSignaturesForAddress", [address, opts]);
    for (const s of (sigs || []).reverse()) if (!s.err) await handleSignature(s.signature, "confirmed", s.slot, null, null);
    if (sigs?.[0]) lastSig.set(address, sigs[0].signature);
  } catch (e) { log("backfill failed", address, String(e.message || e)); }
}

let stage2 = null;

// ---- websocket -----------------------------------------------------------------
let ws = null, nextId = 1, backoff = 1000, pingTimer = null;
const subs = new Map(); // requestId -> { address, commitment }
const active = new Map(); // subscriptionId -> { address, commitment }
const wanted = new Set(); // "commitment|address"

function send(obj) { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj)); }
function subscribe(address, commitment) {
  const id = nextId++;
  subs.set(id, { address, commitment });
  send({ jsonrpc: "2.0", id, method: "logsSubscribe", params: [{ mentions: [address] }, { commitment }] });
}
function subscribeGlobal() {
  if (!stage2?.enabled || wanted.has("processed|GLOBAL")) return;
  wanted.add("processed|GLOBAL");
  const id = nextId++;
  subs.set(id, { address: PUMP, commitment: "processed", global: true });
  send({ jsonrpc: "2.0", id, method: "logsSubscribe", params: [{ mentions: [MINT_AUTHORITY] }, { commitment: "processed" }] });
}
function syncSubscriptions() {
  subscribeGlobal();
  for (const address of byAddress.keys()) {
    for (const commitment of ["processed", "confirmed"]) {
      const k = `${commitment}|${address}`;
      if (!wanted.has(k)) { wanted.add(k); subscribe(address, commitment); }
    }
  }
}

function connect() {
  log("connecting", WS_URL.replace(/api-key=[^&]+/, "api-key=***"));
  ws = new WebSocket(WS_URL);
  ws.on("open", async () => {
    backoff = 1000; wanted.clear(); subs.clear(); active.clear();
    // Helius closes idle sockets after 10 minutes: ping every 45s.
    clearInterval(pingTimer);
    pingTimer = setInterval(() => { try { ws.ping(); } catch {} }, 45_000);
    byAddress = await loadTracked().catch(() => byAddress);
    syncSubscriptions();
    for (const address of byAddress.keys()) void backfill(address); // fill any gap while we were disconnected
  });
  ws.on("message", (raw) => {
    let m; try { m = JSON.parse(raw.toString()); } catch { return; }
    if (m.id && subs.has(m.id) && typeof m.result === "number") { active.set(m.result, subs.get(m.id)); return; }
    if (m.method === "logsNotification") {
      const info = active.get(m.params.subscription);
      const v = m.params.result.value;
      if (!info || v.err) return;
      if (info.global) { stage2?.onGlobalLogs(v.signature, v.logs); return; }
      void handleSignature(v.signature, info.commitment, m.params.result.context.slot, v.logs, info.address);
    }
  });
  ws.on("close", () => { clearInterval(pingTimer); log("ws closed; reconnecting in", backoff, "ms"); setTimeout(connect, backoff); backoff = Math.min(backoff * 2, 30_000); });
  ws.on("error", (e) => { status.lastError = String(e.message || e); log("ws error", status.lastError); });
}

// ---- health + refresh ----------------------------------------------------------
async function heartbeat() {
  const now = Date.now();
  const connected = ws?.readyState === WebSocket.OPEN;
  try {
    await sb("provider_health?on_conflict=provider", {
      method: "POST", headers: { prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{
        provider: "solana-ws", status: connected ? "LIVE" : "UNAVAILABLE",
        last_event_at: status.lastEventAt ? new Date(status.lastEventAt).toISOString() : null,
        details: { tracked: byAddress.size, received: status.received, stored: status.stored, errors: status.errors, dropped: status.dropped, lastError: status.lastError },
        updated_at: new Date(now).toISOString(),
      }]),
    });
  } catch (e) { log("heartbeat failed", String(e.message || e)); }
}
setInterval(async () => { try { byAddress = await loadTracked(); syncSubscriptions(); } catch (e) { log("refresh tracked failed", String(e.message || e)); } }, 15_000);
setInterval(heartbeat, 10_000);
let refreshTimer = null;
const refreshTracked = () => { clearTimeout(refreshTimer); refreshTimer = setTimeout(async () => { try { byAddress = await loadTracked(); syncSubscriptions(); } catch (e) { log("refresh failed", String(e.message || e)); } }, 300); };
stage2 = startStage2({ sb, rpc, log, storeEvents: store, refreshTracked, getTracked: () => byAddress });
connect();
