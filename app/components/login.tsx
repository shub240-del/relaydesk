"use client";
import { useState } from "react";
import { Layers3 } from "lucide-react";
export default function Login({ available }: { available: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="login">
      <form
        method="post"
        action="/api/session"
        className="panel"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!available || busy) return;
          setError("");
          setBusy(true);
          try {
            const response = await fetch("/api/session", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(
                Object.fromEntries(new FormData(e.currentTarget)),
              ),
            });
            if (response.ok) location.replace("/app");
            else setError((await response.json()).error);
          } catch {
            setError("Could not connect. Try again.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <a href="/" className="wordmark">
          <Layers3 />
          relaydesk.
        </a>
        <h1>District sign-in</h1>
        {!available ? (
          <p role="status">
            Staff sign-in is unavailable until Firebase is configured. You can
            still explore the demo with fictional records.
          </p>
        ) : (
          <>
            <p>Use your verified staff account.</p>
            <label>
              District email
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="button button-primary" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </>
        )}
        <a href="/demo">Explore demo</a>
      </form>
    </main>
  );
}
