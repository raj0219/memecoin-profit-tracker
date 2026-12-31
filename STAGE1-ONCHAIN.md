# Pilot — Stage 1: Pump.fun / PumpSwap on-chain data

## What changed
- Token data now comes from Solana accounts (pump bonding curve / PumpSwap canonical pool) via RPC. DexScreener is an optional fallback.
- Settings (in the market card): **Data source** = Auto (on-chain, fall back to DexScreener, clearly labelled) / On-chain only / DexScreener.
- Every card shows LIVE / DELAYED / STALE, the source, and the Solana slot. Fallback data is never shown as LIVE.
- **Exit calculator** (₹500 / 1,000 / 2,000 / 5,000 / custom): real curve or pool reserves + fee tiers read from the on-chain FeeConfig. Labelled a simulation, not an executable quote.
- **Live trades** feed via Supabase Realtime, written by the streaming worker (provisional → confirmed, deduplicated by signature + event index).

## Setup (in order)
1. **Supabase → SQL Editor**: run `supabase/stage1-onchain.sql`.
2. **Cloudflare** (optional): Worker → Settings → Variables and secrets (runtime, not VITE_): `HELIUS_API_KEY` (or `SOLANA_RPC_URL`). Without it the public RPC is used and may rate-limit. Redeploy.
3. **Worker host** (Railway/Render/Fly, Node 20+): deploy the `worker/` folder, start command `npm start`, env vars from `worker/.env.example`. `SUPABASE_SERVICE_ROLE_KEY` goes ONLY here — never into Cloudflare or the app.
4. Check a pump.fun token in the app: it is added to `tracked_tokens`; trades start streaming once the worker is up.

## Verified vs not verified
Verified (fixtures + parity tests, `tests/pump-onchain.test.ts`, `worker/test.mjs`): PDA derivation identical to @solana/web3.js, account decoders from the official IDLs, fee-tier selection, curve/pool buy-sell math, event decoders, app build.
NOT verified against live chain (sandbox cannot reach Solana RPC/WebSockets): live RPC reads, the stream worker, Realtime delivery, measured latency. Treat as unverified until you test with a real token.
Known limits: Helius free plan = standard WebSocket (logsSubscribe) only; one subscription per tracked token address. Token image/links not loaded on-chain (name/symbol are). Candle chart/ATH still use existing pump.fun stream + GeckoTerminal. Discovery, filters, scoring, holders, creator tracker, alerts = Stages 2–3.
