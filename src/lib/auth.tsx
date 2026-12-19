import type { User } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { clearLocal, flushPending, pullAll } from "@/lib/cloud";
import { setScope } from "@/lib/scope";
import { getSupabase, supabaseConfigured } from "@/lib/supabase";

type Status = "loading" | "out" | "in" | "unconfigured";
type Result = { ok: true; message?: string } | { ok: false; error: string };

type AuthValue = {
  status: Status;
  email: string | null;
  signIn: (email: string, password: string) => Promise<Result>;
  signUp: (email: string, password: string) => Promise<Result>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside <AuthProvider>");
  return v;
}

function friendly(message: string): string {
  if (/invalid login credentials/i.test(message)) return "Wrong email or password.";
  if (/already registered|already been registered/i.test(message)) return "That email already has an account. Sign in instead.";
  if (/email not confirmed/i.test(message)) return "Confirm your email first (check your inbox), then sign in.";
  if (/invalid path|invalid api key|failed to fetch|networkerror/i.test(message))
    return "Can't reach the account service. The site's Supabase URL or key is set up wrong — ask the site owner to check the two Supabase build variables.";
  if (/rate limit|too many/i.test(message)) return "Too many attempts. Wait a minute and try again.";
  if (/password/i.test(message) && /(least|short|weak)/i.test(message)) return "Password is too short or too weak.";
  return message || "Something went wrong. Try again.";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [email, setEmail] = useState<string | null>(null);
  const activeUid = useRef<string | null>(null);

  const activate = useCallback(async (user: User) => {
    if (activeUid.current === user.id) return;
    activeUid.current = user.id;
    setScope(user.id);
    try {
      await pullAll(user.id);
    } catch (e) {
      console.warn("[auth] could not load saved data; using this browser's copy", e);
    }
    setEmail(user.email ?? null);
    setStatus("in");
  }, []);

  const deactivate = useCallback(() => {
    activeUid.current = null;
    setScope(null);
    setEmail(null);
    setStatus("out");
  }, []);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) {
      setStatus(supabaseConfigured ? "out" : "unconfigured");
      return;
    }
    let off = false;
    void sb.auth.getSession().then(({ data }) => {
      if (off) return;
      if (data.session?.user) void activate(data.session.user);
      else deactivate();
    });
    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      // never await supabase calls inside this callback (it can deadlock): defer
      window.setTimeout(() => {
        if (off) return;
        if (event === "SIGNED_OUT") deactivate();
        else if (event === "SIGNED_IN" && session?.user) void activate(session.user);
      }, 0);
    });
    return () => {
      off = true;
      sub.subscription.unsubscribe();
    };
  }, [activate, deactivate]);

  const signIn = useCallback<AuthValue["signIn"]>(async (em, password) => {
    const sb = getSupabase();
    if (!sb) return { ok: false, error: "Accounts are not set up yet." };
    const { error } = await sb.auth.signInWithPassword({ email: em.trim(), password });
    return error ? { ok: false, error: friendly(error.message) } : { ok: true };
  }, []);

  const signUp = useCallback<AuthValue["signUp"]>(async (em, password) => {
    const sb = getSupabase();
    if (!sb) return { ok: false, error: "Accounts are not set up yet." };
    const { data, error } = await sb.auth.signUp({ email: em.trim(), password });
    if (error) return { ok: false, error: friendly(error.message) };
    if (!data.session) return { ok: true, message: "Account created. Check your email to confirm it, then sign in." };
    return { ok: true };
  }, []);

  const signOut = useCallback(async () => {
    try {
      await flushPending();
    } catch {
      /* best effort */
    }
    clearLocal();
    const sb = getSupabase();
    if (sb) await sb.auth.signOut();
    deactivate();
  }, [deactivate]);

  const value = useMemo(() => ({ status, email, signIn, signUp, signOut }), [status, email, signIn, signUp, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
