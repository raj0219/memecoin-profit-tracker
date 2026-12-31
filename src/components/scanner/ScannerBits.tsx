import { useState } from "react";
import { cn } from "@/lib/utils";
import { DEFAULT_SETTINGS, type Evaluation, type Settings } from "../../../worker/engine.mjs";

export const STATUS_TONE: Record<string, string> = {
  PASS: "border-profit/40 bg-profit/10 text-profit",
  REVIEW: "border-chart-4/40 bg-chart-4/10 text-chart-4",
  REJECT: "border-loss/40 bg-loss/10 text-loss",
};
export const FRESH_TONE: Record<string, string> = {
  LIVE: "text-profit",
  DELAYED: "text-chart-4",
  STALE: "text-loss",
  UNAVAILABLE: "text-muted-foreground",
};

export function StatusBadge({ s }: { s: string }) {
  return <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-semibold", STATUS_TONE[s])}>{s}</span>;
}

/** Full transparent report: score breakdown, rule-by-rule results, flags, missing data, timestamp. */
export function EvaluationDetails({ ev }: { ev: Evaluation }) {
  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge s={ev.status} />
        <b className="num text-base">{ev.score}/100</b>
        <span className="text-muted-foreground">{ev.band}</span>
        {ev.unavailablePoints > 0 ? <span className="text-chart-4">({ev.unavailablePoints} pts unavailable — missing data scores 0)</span> : null}
      </div>
      {ev.critical.length ? (
        <ul className="rounded-lg border border-loss/40 bg-loss/10 p-2 text-loss">
          {ev.critical.map((c) => (
            <li key={c}>⛔ {c}</li>
          ))}
        </ul>
      ) : null}
      <table className="w-full">
        <tbody>
          {ev.breakdown.map((b) => (
            <tr key={b.name} className="border-t border-border/40 align-top">
              <td className="py-1 pr-2 font-medium">{b.name}</td>
              <td className="num py-1 pr-2">{b.score}/{b.max}</td>
              <td className="py-1 text-muted-foreground">{b.notes.join(" · ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="space-y-0.5">
        {ev.rules.map((r) => (
          <li key={r.key} className={r.result === "pass" ? "text-profit" : r.result === "fail" ? "text-loss" : "text-muted-foreground"}>
            {r.result === "pass" ? "✓" : r.result === "fail" ? "✗" : "?"} {r.detail}
          </li>
        ))}
      </ul>
      {ev.positives.length ? <p className="text-profit">+ {ev.positives.join(" · ")}</p> : null}
      {ev.negatives.length ? <p className="text-loss">− {ev.negatives.join(" · ")}</p> : null}
      <p className="text-[11px] text-muted-foreground">
        Research score, not a probability of profit. Calculated {new Date(ev.calculatedAt).toLocaleTimeString()}.
      </p>
    </div>
  );
}

const FIELDS: { key: keyof Settings; label: string; step?: number }[] = [
  { key: "minIndependentBuyers", label: "Min independent buyers" },
  { key: "minUniqueBuyers5m", label: "Min unique buyers (5 min)" },
  { key: "maxTop10Pct", label: "Max top-10 holders %" },
  { key: "maxCreatorPct", label: "Max creator holdings %" },
  { key: "maxSniperPct", label: "Max sniper % (Stage 3)" },
  { key: "maxBundlerPct", label: "Max bundler % (Stage 3)" },
  { key: "maxRelatedPct", label: "Max related-wallet % (Stage 3)" },
  { key: "minPoolLiquidityUsd", label: "Min migrated pool liquidity $" },
  { key: "minVolume5mUsd", label: "Min 5-min volume $" },
  { key: "finalStretchPct", label: "Final stretch starts at curve %" },
  { key: "scoreExitSol", label: "Exit size used in score (SOL)", step: 0.1 },
];

export function SettingsPanel({ value, onSave, onReset }: { value: Settings; onSave: (s: Settings) => void; onReset: () => void }) {
  const [draft, setDraft] = useState(value);
  return (
    <div className="glass mt-4 rounded-2xl p-4">
      <h3 className="text-sm font-semibold">Screening thresholds</h3>
      <p className="mt-1 text-xs text-muted-foreground">Initial screening values, not proven profitable rules. Stored in this browser.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {FIELDS.map((f) => (
          <label key={f.key} className="text-xs text-muted-foreground">
            {f.label}
            <input
              type="number"
              step={f.step ?? 1}
              value={draft[f.key] as number}
              onChange={(e) => setDraft({ ...draft, [f.key]: Number(e.target.value) })}
              className="num mt-1 block h-9 w-full rounded-md border border-border bg-secondary/40 px-2 text-sm text-foreground"
            />
          </label>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-xs">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={draft.rejectOnCreatorSell} onChange={(e) => setDraft({ ...draft, rejectOnCreatorSell: e.target.checked })} />
          Reject if creator has sold
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={draft.unknownWalletRisk === "review"} onChange={(e) => setDraft({ ...draft, unknownWalletRisk: e.target.checked ? "review" : "ignore" })} />
          Unknown sniper/bundler data blocks PASS (recommended until Stage 3)
        </label>
      </div>
      <div className="mt-3 flex gap-2">
        <button className="rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground" onClick={() => onSave(draft)}>Save</button>
        <button className="rounded-full border border-border px-4 py-1.5 text-xs" onClick={() => { onReset(); setDraft({ ...DEFAULT_SETTINGS }); }}>Reset to defaults</button>
      </div>
    </div>
  );
}
