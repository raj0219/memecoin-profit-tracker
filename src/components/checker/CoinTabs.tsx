import { Plus, X } from "lucide-react";
import type { KeyboardEvent } from "react";

import { MAX_TABS } from "@/lib/tabs";
import { cn } from "@/lib/utils";

export type TabMeta = { label: string | null; roi: number | null };
export type TabItem = { id: string; ca: string };

type Props = {
  tabs: TabItem[];
  activeId: string;
  meta: Record<string, TabMeta | undefined>;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onClose: (id: string) => void;
};

function labelFor(tab: TabItem, m?: TabMeta) {
  if (m?.label) return m.label;
  if (tab.ca) return `${tab.ca.slice(0, 4)}…${tab.ca.slice(-4)}`;
  return "New coin";
}

export function CoinTabs({ tabs, activeId, meta, onSelect, onAdd, onClose }: Props) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex((t) => t.id === activeId);
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const next = tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
      if (next) {
        onSelect(next.id);
        document.getElementById(`coin-tab-${next.id}`)?.focus();
      }
    }
  };

  return (
    <div className="flex items-center gap-2">
      <div
        role="tablist"
        aria-label="Coins"
        onKeyDown={onKeyDown}
        className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]"
      >
        {tabs.map((t) => {
          const m = meta[t.id];
          const active = t.id === activeId;
          const roi = m?.roi ?? null;
          return (
            <div
              key={t.id}
              className={cn(
                "group flex shrink-0 items-center rounded-full border text-sm transition-colors",
                active
                  ? "border-profit/40 bg-white/10 text-foreground"
                  : "border-border bg-white/[0.03] text-muted-foreground hover:bg-white/[0.06]",
              )}
            >
              <button
                type="button"
                role="tab"
                id={`coin-tab-${t.id}`}
                aria-selected={active}
                aria-controls={`coin-panel-${t.id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => onSelect(t.id)}
                className="flex items-center gap-2 rounded-full py-2 pl-4 pr-2 font-medium"
              >
                <span
                  className={cn(
                    "size-2 rounded-full",
                    roi === null ? "bg-muted-foreground/60" : roi >= 0 ? "bg-profit" : "bg-loss",
                  )}
                />
                <span className="max-w-[9rem] truncate">{labelFor(t, m)}</span>
                {roi !== null ? (
                  <span className={cn("num text-xs font-semibold", roi >= 0 ? "text-profit" : "text-loss")}>
                    {roi >= 0 ? "+" : ""}
                    {roi.toFixed(0)}%
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                onClick={() => onClose(t.id)}
                aria-label={`Close ${labelFor(t, m)} tab`}
                className="mr-1.5 rounded-full p-1.5 text-muted-foreground hover:bg-white/10 hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        onClick={onAdd}
        disabled={tabs.length >= MAX_TABS}
        aria-label="Add coin tab"
        title={tabs.length >= MAX_TABS ? `Up to ${MAX_TABS} tabs` : "Add a coin"}
        className="flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-white/[0.04] px-3.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Plus className="size-4" /> Add coin
      </button>
    </div>
  );
}
