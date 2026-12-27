import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { PublicUser } from "../../../shared/types";
import { api, ApiError } from "../api/http";
import { AppBar } from "../components/AppBar";
import { useAuth } from "../store/auth";

export function AuthPage({ mode }: { mode: "login" | "signup" }) {
  const nav = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/match/demo/live";
  const login = useAuth((s) => s.login);
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isSignup = mode === "signup";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = isSignup ? form : { email: form.email, password: form.password };
      const r = await api<{ token: string; user: PublicUser }>(`/auth/${mode}`, { body });
      login(r.token, r.user);
      nav(from, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const field = "w-full rounded-xl border border-line bg-surface-2 px-4 py-3 placeholder:text-muted focus:border-amber focus:outline-none";
  return (
    <>
      <AppBar back="/" />
      <main id="main" className="mx-auto max-w-sm px-4 py-10">
        <h1 className="font-display text-3xl font-bold">{isSignup ? "Join the match" : "Welcome back"}</h1>
        <p className="mt-1 text-sm text-muted">{isSignup ? "Create a fan account to predict and chat." : "Log in to predict overs and chat with fans."}</p>
        <form onSubmit={submit} className="mt-6 space-y-3" noValidate>
          {isSignup && (
            <div>
              <label htmlFor="name" className="mb-1 block text-sm">Name</label>
              <input id="name" required maxLength={40} autoComplete="nickname" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={field} />
            </div>
          )}
          <div>
            <label htmlFor="email" className="mb-1 block text-sm">Email</label>
            <input id="email" type="email" required autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={field} />
          </div>
          <div>
            <label htmlFor="password" className="mb-1 block text-sm">Password</label>
            <input
              id="password"
              type="password"
              required
              minLength={6}
              autoComplete={isSignup ? "new-password" : "current-password"}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className={field}
              aria-describedby={isSignup ? "pw-hint" : undefined}
            />
            {isSignup && <p id="pw-hint" className="mt-1 text-xs text-muted">At least 6 characters.</p>}
          </div>
          {error && (
            <p role="alert" className="rounded-lg bg-live/10 px-3 py-2 text-sm text-live">
              {error}
            </p>
          )}
          <button disabled={busy} className="w-full rounded-full bg-amber py-3 font-semibold text-amber-ink disabled:opacity-60">
            {busy ? "Please wait…" : isSignup ? "Create account" : "Log in"}
          </button>
        </form>
        {!isSignup && (
          <button
            type="button"
            onClick={() => setForm({ ...form, email: "fan@krikbuzz.test", password: "fan12345" })}
            className="mt-3 w-full rounded-full border border-line py-2.5 text-sm text-muted hover:text-ink"
          >
            Fill in the demo fan account
          </button>
        )}
        <p className="mt-6 text-center text-sm text-muted">
          {isSignup ? "Already have an account? " : "New here? "}
          <Link to={isSignup ? "/login" : "/signup"} state={{ from }} className="font-semibold text-amber hover:underline">
            {isSignup ? "Log in" : "Create an account"}
          </Link>
        </p>
      </main>
    </>
  );
}
