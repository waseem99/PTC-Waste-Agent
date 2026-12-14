import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

type Summary = { mode: "synthetic"; counts: Record<string, number> };
function App() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/demo-summary", { signal: controller.signal })
      .then(r => { if (!r.ok) throw new Error("API unavailable"); return r.json(); })
      .then((data: Summary) => { if (data.mode !== "synthetic") throw new Error("Invalid mode"); setSummary(data); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, []);
  return <main><p className="eyebrow">ENGINEERING FOUNDATION · SYNTHETIC ONLY</p><h1>Waste analytics</h1>
    <p>Local development workspace. No live data, metrics or agent decisions.</p>
    <section aria-live="polite">{error ? <p role="alert">API or database unavailable. Check local setup.</p> : !summary ? <p>Connecting…</p> :
      <><p>Connected to synthetic database.</p><div className="cards">{Object.entries(summary.counts).map(([key, value]) =>
        <article key={key}><h2>{key.replaceAll("_", " ")}</h2><strong>{value}</strong></article>)}</div></>}</section></main>;
}
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
