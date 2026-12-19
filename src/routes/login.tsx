import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";

import { Logo } from "@/components/Logo";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Sign in · Pilot" }, { name: "robots", content: "noindex" }] }),
  component: LoginPage,
});

function LoginPage() {
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter a valid email address.");
    if (mode === "up" && password.length < 8) return setError("Use at least 8 characters for your password.");
    if (!password) return setError("Enter your password.");
    setBusy(true);
    const res = mode === "in" ? await signIn(email, password) : await signUp(email, password);
    setBusy(false);
    if (!res.ok) setError(res.error);
    else if (res.message) {
      setNotice(res.message);
      setMode("in");
    }
  };

  return (
    <main className="mx-auto grid min-h-screen w-full max-w-md place-items-center px-4 py-10">
      <div className="glass w-full rounded-3xl p-7 sm:p-8">
        <div className="flex items-center gap-3">
          <Logo size={44} />
          <div>
            <h1 className="font-display text-2xl font-extrabold leading-tight">Pilot</h1>
            <p className="text-xs text-muted-foreground">Solana memecoin profit tracker</p>
          </div>
        </div>
        <h2 className="font-display mt-6 text-lg font-bold">{mode === "in" ? "Sign in to your account" : "Create your account"}</h2>
        <p className="mt-1 text-xs text-muted-foreground">Your trades are private. Only you can see them.</p>

        <form onSubmit={(e) => void submit(e)} className="mt-5 space-y-4" noValidate>
          <label className="block text-sm font-medium">
            Email
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 h-11 w-full rounded-xl border border-white/15 bg-black/30 px-3 text-sm outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block text-sm font-medium">
            Password
            <input
              type="password"
              autoComplete={mode === "in" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 h-11 w-full rounded-xl border border-white/15 bg-black/30 px-3 text-sm outline-none focus:border-emerald-400"
            />
          </label>
          {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
          {notice ? <p role="status" className="text-sm text-emerald-300">{notice}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="bg-gradient-brand h-12 w-full rounded-2xl text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {busy ? "Please wait…" : mode === "in" ? "Sign in" : "Create account"}
          </button>
        </form>

        <button
          type="button"
          onClick={() => {
            setMode(mode === "in" ? "up" : "in");
            setError(null);
            setNotice(null);
          }}
          className="mt-5 w-full text-center text-sm text-muted-foreground hover:text-foreground"
        >
          {mode === "in" ? "New here? Create an account" : "Already have an account? Sign in"}
        </button>
      </div>
    </main>
  );
}
