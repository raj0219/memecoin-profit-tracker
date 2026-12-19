import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Accept the URL however it was pasted: keep only the origin (no /rest/v1, no trailing slash). */
function cleanUrl(raw: string | undefined): string | undefined {
  const v = raw?.trim().replace(/^["']|["']$/g, "");
  if (!v) return undefined;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    // the dashboard address (supabase.com/dashboard/...) is not the project URL
    if (/(^|\.)supabase\.com$/i.test(u.hostname)) return undefined;
    return u.origin;
  } catch {
    return undefined;
  }
}

const url = cleanUrl(import.meta.env["VITE_SUPABASE_URL"] as string | undefined);
const anon = (import.meta.env["VITE_SUPABASE_ANON_KEY"] as string | undefined)?.trim().replace(/^["']|["']$/g, "");

export const supabaseConfigured = Boolean(url && anon);

let client: SupabaseClient | null = null;
/** Browser-only client. The anon key is public by design; row-level security protects the data. */
export function getSupabase(): SupabaseClient | null {
  if (!url || !anon) return null;
  client ??= createClient(url, anon, { auth: { persistSession: true, autoRefreshToken: true } });
  return client;
}
