/** Daily-candle history helper for the all-time-high feature. */
/** Highest candle high from GeckoTerminal daily OHLCV, as a USD price. */
export async function fetchPeakPriceUsd(pool: string, signal?: AbortSignal): Promise<number | null> {
  try {
    const res = await fetch(
      `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/day?aggregate=1&limit=1000&currency=usd`,
      { headers: { accept: "application/json" }, ...(signal ? { signal } : {}) },
    );
    if (!res.ok) return null;
    const j = (await res.json()) as { data?: { attributes?: { ohlcv_list?: unknown } } };
    const list = j.data?.attributes?.ohlcv_list;
    if (!Array.isArray(list)) return null;
    let max = 0;
    for (const row of list) if (Array.isArray(row) && typeof row[2] === "number" && row[2] > max) max = row[2];
    return max > 0 ? max : null;
  } catch {
    return null;
  }
}
