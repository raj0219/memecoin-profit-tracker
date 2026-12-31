# Pilot — Stage 2: discovery, strict filters, research score

## Deploy
1. Supabase → SQL Editor: run `supabase/stage2-discovery.sql` (after stage1). Adds `tokens`, `token_state`, `watchlist`, grants, realtime.
2. Copy `src/`, `worker/`, `supabase/`, `tests/`, docs into the repo and push. Cloudflare rebuilds the app; Railway redeploys the worker (same variables as Stage 1; optional `MAX_TRACKED`, `DISCOVERY`).
3. Open **📡 Scanner** (top of the main page). First launches appear within seconds; numbers fill in after ~10 s; holder data after a minute or two.

## How it works
- Worker subscribes (Solana WebSocket, `logsSubscribe`) to the Pump program, spots Create/CreateV2 transactions, reads the create event (name, symbol, creator, mint), stores it and starts following that token's curve/pool exactly like Stage 1 trades.
- Every 8 s the worker reads curve accounts (or the PumpSwap pool + vaults after graduation) → price, market cap, real SOL, curve progress (1 − real tokens left / initial real tokens, read from the pump Global account), tokens left, rolling buyer/seller/volume metrics.
- Every ~6 s it snapshots holders for up to 3 tokens (top-10 and creator share, excluding the curve/pool vault). Holder work never blocks trade ingestion.
- Filters + score live in `worker/engine.mjs` and run in your browser with YOUR thresholds (Scanner → Thresholds). Manual CA scans use the same engine (Research report in the token card).
- Stage buckets: **New launches** (curve below final-stretch %), **Final stretch** (curve ≥ 80% by default), **Migrated** (curve complete / PumpSwap pool). Rejected tokens are listed separately with the exact failed rules.

## Honest limits
- Snipers / bundlers / related wallets are Stage 3. Until then those rules are UNKNOWN, unknown never passes, so by default **nothing reaches PASS** (untick "Unknown sniper/bundler data blocks PASS" to preview PASS).
- "Independent buyers" = unique buying wallets excluding the creator. Counts are exact only for tokens the worker saw from creation; manual scans of older tokens show buyer counts as unavailable (→ REVIEW).
- Rejected log is computed live from current data (no history kept yet). Thresholds are stored per browser.
- Free Helius plan: the Pump-wide subscription streams all Pump logs; if the provider throttles or drops it, set `DISCOVERY=off` or upgrade. Exit-cost in the score uses fee bps from the latest observed trade (default 1.25%).
- NOT yet tested against live chain (sandbox has no RPC/WebSocket access): discovery, state loop, holders, create-event decoding. Offline tests only.
