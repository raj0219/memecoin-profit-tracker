import { Check, Copy, ExternalLink, Trophy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { TokenData } from "@/lib/market-data-types";
import { formatCompactUsd, formatCurrency, type ProfitResult } from "@/lib/profit";

type Props = {
  token: TokenData | null;
  ca: string;
  currency: string;
  fxRates: Record<string, number>;
  athMc: number | null;
  athResult: ProfitResult | null;
  buyMarketCap: number | null;
};

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** Coin name, copyable contract address and all-time-high profit — shown above everything else. */
export function TokenHeader({ token, ca, currency, fxRates, athMc, athResult, buyMarketCap }: Props) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const address = token?.address ?? ca.trim();
  if (!token || !address) return null;

  const onCopy = async () => {
    if (await copyText(address)) {
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1500);
    }
  };
  const short = `${address.slice(0, 6)}…${address.slice(-6)}`;
  const reachedAth = athResult && buyMarketCap !== null && athMc !== null && athMc > buyMarketCap;

  return (
    <div className="glass mb-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4">
      <div className="flex min-w-0 items-center gap-3">
        {token.imageUrl ? (
          <img src={token.imageUrl} alt="" className="size-12 shrink-0 rounded-full border border-white/10 object-cover" />
        ) : (
          <div className="font-display grid size-12 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-lg text-emerald-300">
            {token.symbol.slice(0, 1)}
          </div>
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-2">
            <h2 className="font-display truncate text-2xl font-bold leading-tight">{token.name}</h2>
            <span className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold">${token.symbol}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <button
              type="button"
              onClick={() => void onCopy()}
              title={`Copy ${address}`}
              aria-label="Copy contract address"
              className="inline-flex items-center gap-1.5 rounded-md border border-white/10 px-2 py-1 font-mono hover:bg-white/10"
            >
              {short}
              {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
              <span className="sr-only" aria-live="polite">{copied ? "Copied" : ""}</span>
            </button>
            {token.pairAddress ? (
              <a
                href={`https://axiom.trade/meme/${token.pairAddress}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:text-foreground"
              >
                Axiom <ExternalLink className="size-3" />
              </a>
            ) : null}
            <a href={token.pairUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-foreground">
              DexScreener <ExternalLink className="size-3" />
            </a>
          </div>
        </div>
      </div>

      {athMc !== null ? (
        <div className="flex items-center gap-3 rounded-xl border border-amber-300/20 bg-amber-300/5 px-4 py-2.5">
          <Trophy className="size-5 text-amber-300" aria-hidden />
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-200/70">All-time high</div>
            <div className="font-display text-lg font-bold leading-tight">{formatCompactUsd(athMc)} MC</div>
          </div>
          <div className="border-l border-white/10 pl-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-200/70">Peak profit</div>
            {reachedAth && athResult ? (
              <div className="font-display text-lg font-bold leading-tight text-emerald-300">
                {formatCurrency(athResult.profitUsd, currency, fxRates, { sign: true })}{" "}
                <span className="text-xs font-semibold text-emerald-300/80">
                  ({athResult.multiplier.toFixed(1)}x)
                </span>
              </div>
            ) : (
              <div className="text-sm text-muted-foreground">{athResult ? "Not above your entry" : "Enter your position"}</div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
