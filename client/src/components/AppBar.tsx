import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router";
import { api } from "../api/http";
import { useAuth } from "../store/auth";

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Bonus: opt in to wicket notifications (shown only when the server has VAPID keys). */
function PushButton() {
  const [key, setKey] = useState<string | null>(null);
  const [state, setState] = useState<"off" | "on" | "busy" | "denied">("off");
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    api<{ publicKey: string | null }>("/push/key")
      .then((r) => setKey(r.publicKey))
      .catch(() => {});
    navigator.serviceWorker.ready.then((reg) => reg.pushManager.getSubscription()).then((s) => s && setState("on")).catch(() => {});
  }, []);
  if (!key) return null;

  async function toggle() {
    if (state === "on") {
      const reg = await navigator.serviceWorker.ready;
      await (await reg.pushManager.getSubscription())?.unsubscribe();
      setState("off");
      return;
    }
    setState("busy");
    try {
      if ((await Notification.requestPermission()) !== "granted") return setState("denied");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key!) });
      await api("/push/subscribe", { body: sub.toJSON() });
      setState("on");
    } catch {
      setState("off");
    }
  }

  return (
    <button
      onClick={toggle}
      aria-pressed={state === "on"}
      disabled={state === "busy" || state === "denied"}
      title={state === "denied" ? "Notifications are blocked in your browser settings" : "Wicket alerts"}
      className={`grid h-9 w-9 place-items-center rounded-full border border-line ${state === "on" ? "bg-amber text-amber-ink" : "text-muted hover:text-ink"} disabled:opacity-50`}
    >
      <span className="sr-only">{state === "on" ? "Turn off wicket alerts" : "Turn on wicket alerts"}</span>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
    </button>
  );
}

export function AppBar({ back }: { back?: string }) {
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-ground/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4">
        {back && (
          <Link to={back} className="-ml-2 grid h-9 w-9 place-items-center rounded-full text-muted hover:text-ink" aria-label="Back to home">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </Link>
        )}
        <Link to="/" className="font-display text-xl font-bold tracking-wide">
          KRIKBUZZ <span className="text-amber">LIVE</span>
        </Link>
        <nav aria-label="Main" className="ml-4 hidden items-center gap-1 text-sm sm:flex">
          {[
            { to: "/", label: "Live scores", end: true },
            { to: "/match/demo/live", label: "Match centre" },
            { to: "/results", label: "Results" },
          ].map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              className={({ isActive }) => `rounded-full px-3 py-1.5 font-medium ${isActive ? "bg-surface-2 text-ink" : "text-muted hover:text-ink"}`}
            >
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <PushButton />
          {user ? (
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-surface-2 font-semibold text-amber" aria-hidden="true">
                {user.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="hidden text-sm sm:inline">
                {user.name}
                {user.role === "admin" && <span className="ml-1 rounded bg-amber/15 px-1.5 py-0.5 text-[10px] font-bold text-amber">ADMIN</span>}
              </span>
              <button onClick={logout} className="rounded-full px-3 py-1.5 text-sm text-muted hover:text-ink">
                Log out
              </button>
            </div>
          ) : (
            <Link to="/login" className="rounded-full bg-amber px-4 py-1.5 text-sm font-semibold text-amber-ink hover:brightness-110">
              Log in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
