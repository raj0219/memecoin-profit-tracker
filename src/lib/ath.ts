/** Highest USD price a pool traded at since a given moment, from GeckoTerminal candles. */
export async function fetchPeakPriceSince(pool: string, sinceMs: number, signal?: AbortSignal): Promise<number | null> {
  const ageH = (Date.now() - sinceMs) / 3_600_000;
  // ~1000 candles per request: minutes cover ~16h, hours ~41 days, days beyond that.
  const [tf, bucket] = ageH <= 15 ? (["minute", 60] as const) : ageH <= 24 * 40 ? (["hour", 3600] as const) : (["day", 86400] as const);
  try {
    const res = await fetch(
      `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/${tf}?aggregate=1&limit=1000&currency=usd`,
      { headers: { accept: "application/json" }, ...(signal ? { signal } : {}) },
    );
    if (!res.ok) return null;
    const j = (await res.json()) as { data?: { attributes?: { ohlcv_list?: unknown } } };
    const list = j.data?.attributes?.ohlcv_list;
    if (!Array.isArray(list)) return null;
    const since = Math.floor(sinceMs / 1000);
    let max = 0;
    // Only candles that START after entry, so a pre-entry spike inside the entry candle is never counted.
    for (const row of list) {
      if (!Array.isArray(row) || typeof row[0] !== "number" || typeof row[2] !== "number") continue;
      if (row[0] >= since && row[0] + bucket > since && row[2] > max) max = row[2];
    }
    return max > 0 ? max : null;
  } catch {
    return null;
  }
}
