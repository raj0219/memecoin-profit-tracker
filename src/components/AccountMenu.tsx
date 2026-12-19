import { LogOut } from "lucide-react";
import { useAuth } from "@/lib/auth";

export function AccountMenu() {
  const { email, signOut } = useAuth();
  if (!email) return null;
  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-border bg-white/5 py-1 pl-3.5 pr-1 text-xs text-muted-foreground">
      <span className="max-w-[160px] truncate" title={email}>{email}</span>
      <button
        type="button"
        onClick={() => void signOut()}
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold text-foreground hover:bg-white/10"
      >
        <LogOut className="size-3.5" aria-hidden /> Sign out
      </button>
    </div>
  );
}
