"use client";
import { useEffect, useState } from "react";

/** Shown instead of the white "Application error" screen. Tries once more by itself, then leaves it to a button. */
export default function PageError({ error }: { error: Error & { digest?: string } }) {
  const [trying, setTrying] = useState(true);
  useEffect(() => {
    const key = `retried:${location.pathname}`, last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last < 60000) return setTrying(false);
    sessionStorage.setItem(key, String(Date.now()));
    const t = setTimeout(() => location.reload(), 1200);
    return () => clearTimeout(t);
  }, []);
  return (
    <main className="page">
      <div className="card" style={{ maxWidth: 520, margin: "12vh auto" }}>
        <h1 style={{ fontSize: 24 }}>{trying ? "One moment, trying again" : "This page didn't load"}</h1>
        <p>{trying ? "The database didn't answer the first time." : "Nothing was lost or sent. Try again, and if it keeps happening, tell Claude this number."}</p>
        {!trying && (
          <div className="row gap wrap">
            <button className="btn primary" onClick={() => location.reload()}>Try again</button>
            {error.digest && <span className="muted small">{error.digest}</span>}
          </div>
        )}
      </div>
    </main>
  );
}
