import Procedure from "./Procedure";
import { useEffect, useState } from "react";
import { request } from "./auth";
type Row = {
  id: string;
  defect_id: string;
  sha256: string;
  status: string;
  source_ref: string;
  actor: string;
  reviewer: string | null;
  review_note: string | null;
  payload: string;
  procedure_id: string | null;
};
const example = {
  schema_version: 1,
  source_ref: "DEMO-LIBRARY-001",
  defect_id: "D-A",
  title: "Synthetic evidence review",
  edges: {},
};
export default function LibraryPanel({
  equipment,
  role,
  onChange,
}: {
  equipment: string;
  role: string;
  onChange: () => void;
}) {
  const [rows, setRows] = useState<Row[]>([]),
    [input, setInput] = useState(example),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setRows([]);
    setError("");
    if (equipment)
      request<Row[]>("/library/imports?equipment_id=" + encodeURIComponent(equipment))
        .then((v) => {
          if (active) setRows(v);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [equipment, refresh]);
  async function mutate(row?: Row, operation?: string) {
    setBusy(true);
    setError("");
    try {
      if (row && operation)
        await request("/library/imports/" + row.id + "/commands", {
          equipment_id: equipment,
          operation,
          expected_hash: row.sha256,
          note: note.trim() || null,
        });
      else await request("/library/imports", { equipment_id: equipment, manifest: input });
      setRefresh((n) => n + 1);
      setNote("");
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>Troubleshooting library review</h2>
      <p className="muted">
        Synthetic manifests only. A separate reviewer approves the exact content hash before a manager
        publishes a new pinned version.
      </p>
      {error && <p role="alert">{error}</p>}
      {role === "manager" && (
        <div className="commands">
          <div className="fields">
            {(["source_ref", "defect_id", "title"] as const).map((k) => (
              <label key={k}>
                {k.replaceAll("_", " ")}
                <input value={input[k]} onChange={(e) => setInput({ ...input, [k]: e.target.value })} />
              </label>
            ))}
            <Procedure edges={input.edges} update={(edges) => setInput({ ...input, edges })} />
          </div>
          <button disabled={busy} onClick={() => mutate()}>
            Submit library for review
          </button>
        </div>
      )}
      <label>
        Review / withdrawal note
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={512} />
      </label>
      {rows.length ? (
        rows.map((row) => (
          <article className="event" key={row.id}>
            <b>
              {row.source_ref} · {row.defect_id} · {row.status}
            </b>
            <p className="mono">SHA-256 {row.sha256}</p>
            <details>
              <summary>Inspect manifest and approval</summary>
              <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {JSON.stringify(JSON.parse(row.payload), null, 2)}
              </pre>
              <p>
                Submitted by {row.actor} · Reviewed by {row.reviewer ?? "Pending"} · {row.review_note ?? ""}
              </p>
              <p>Procedure {row.procedure_id ?? "Not published"}</p>
            </details>
            <div className="buttons">
              {role === "reviewer" &&
                row.status === "pending_review" &&
                ["approve", "reject"].map((op) => (
                  <button key={op} disabled={busy || !note.trim()} onClick={() => mutate(row, op)}>
                    {op}
                  </button>
                ))}
              {role === "manager" && row.status === "approved" && (
                <button disabled={busy} onClick={() => mutate(row, "publish")}>
                  Publish reviewed library
                </button>
              )}
              {role === "manager" && row.status === "published" && (
                <button disabled={busy || !note.trim()} onClick={() => mutate(row, "withdraw")}>
                  Withdraw
                </button>
              )}
            </div>
          </article>
        ))
      ) : (
        <p>No library imports.</p>
      )}
    </section>
  );
}
