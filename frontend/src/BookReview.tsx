import { useState } from "react";
import { request } from "./auth";
import { useBook, type Book } from "./operatorModel";
// Catch accidental selection of unrelated files before a request leaves the device.
// The service separately checks the complete workbook and the allowed vocabulary.
async function trainingFile(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    const { Unzip, UnzipInflate } = await import("fflate");
    let xml = "",
      size = 0;
    const zip = new Unzip((entry) => {
      if (!/^xl\/(?:sharedStrings|worksheets\/sheet[1-7])\.xml$/.test(entry.name)) return;
      const decoder = new TextDecoder();
      entry.ondata = (err, data, final) => {
        if (err) throw err;
        size += data.length;
        if (size > 512000) throw Error();
        xml += decoder.decode(data, { stream: !final });
      };
      entry.start();
    });
    zip.register(UnzipInflate);
    for (let i = 0; i < bytes.length; i += 512) zip.push(bytes.subarray(i, i + 512), i + 512 >= bytes.length);
    if (
      xml.includes("Synthetic rehearsal only") &&
      xml.includes("Training draft") &&
      xml.includes("Demo evidence")
    )
      return btoa(String.fromCharCode(...bytes));
  } catch {
    /* Give the user the same local error for every unrecognized file. */
  }
  throw Error("Use the synthetic training template. No file was sent.");
}
export function Index({ book }: { book: Book }) {
  return (
    <div className="bk-index">
      {Object.values(book.mappings).map((m) => (
        <details key={m.tag + m.channel}>
          <summary>
            {m.tag} · Channel {m.channel} · {m.priority} · {m.actions.length} hypotheses
          </summary>
          {m.actions.map((id) => {
            const a = book.actions[id];
            return (
              <p key={id}>
                <b>
                  {id} · {a.component} · {a.hypothesis}
                </b>
                <br />
                {a.inspection} {a.action} {a.verification}
              </p>
            );
          })}
        </details>
      ))}
      {(["pairs", "events", "rules", "parameters"] as const).map((k) => (
        <details key={k}>
          <summary>
            {
              {
                pairs: "Combined defects",
                events: "Event signals",
                rules: "Review rules",
                parameters: "Evidence fields",
              }[k]
            }
          </summary>
          {Object.entries(book[k]).map(([name, d]) => (
            <p key={name}>
              <b>{name}</b> · {d.join(" · ")}
            </p>
          ))}
        </details>
      ))}
    </div>
  );
}
export function BookReview({ id, role, enabled }: { id: string; role: string; enabled: boolean }) {
  const { result, failure, reload } = useBook(id, role);
  const [accepted, accept] = useState<Record<number, boolean>>({});
  const [file, pick] = useState<File>(),
    [note, tell] = useState(""),
    [busy, lock] = useState(false);
  async function act(operation: string, version: number, fingerprint?: string) {
    lock(true);
    tell("");
    try {
      let workbook: string | undefined;
      if (operation === "stage") {
        if (!file || file.size > 48000 || !file.name.toLowerCase().endsWith(".xlsx"))
          throw Error("Choose a training .xlsx up to 48 KB.");
        workbook = await trainingFile(file);
      }
      await request("/demo/studio/revisions", {
        operation,
        role,
        equipment_id: id,
        version,
        workbook,
        fingerprint,
        accept_removals: accepted[version] || false,
      });
      tell("Revision updated. Check the history below.");
      reload();
    } catch (e) {
      tell((e as Error).message);
    } finally {
      lock(false);
    }
  }
  if (!result) return <p>{failure || "Loading revisions…"}</p>;
  return (
    <section className="book-review" aria-label="Training library">
      <h2>Technical action library</h2>
      <p>
        Selected equipment only ·{" "}
        {result.book
          ? result.edition
            ? "Published v" + result.edition
            : "Built-in training edition"
          : "Withdrawn · guidance suspended"}
      </p>
      <p>
        Use only the{" "}
        <a href="/api/v1/studio/sample.xlsx" download>
          synthetic Excel template
        </a>
        or the{" "}
        <a href="/api/v1/studio/sample.xlsx?revision=true" download>
          practice revision
        </a>
        or the{" "}
        <a href="/api/v1/studio/sample.xlsx?guided=true" download>
          guided revision
        </a>{" "}
        with editable synthetic sample index bands (0–100), comparison checks and independent review
        references. Never upload private files. Reorder linked test IDs, add a test ID using an existing
        evidence row, or change a priority. Keep the training vocabulary. No machine instructions.
      </p>
      {result.book && (
        <details>
          <summary>Explore active paths</summary>
          <Index book={result.book} />
        </details>
      )}
      {enabled && role === "manager" && (
        <div className="bk-actions">
          <label>
            Training workbook
            <input type="file" accept=".xlsx" onChange={(e) => pick(e.target.files?.[0])} />
          </label>
          <button disabled={busy || !file} onClick={() => act("stage", result.edition)}>
            Stage revision
          </button>
        </div>
      )}
      <p role="status">{note}</p>
      {result.revisions.map((r) => (
        <article key={r.id}>
          <h3>
            Version {r.version} · {r.status}
          </h3>
          <small>
            {r.actor} · {r.payload.reviewer || "Awaiting independent review"} · file{" "}
            {r.payload.source.slice(0, 12)}
          </small>
          {r.payload.preview && (
            <details>
              <summary>Historical impact at staging · {r.payload.preview.reports} reports</summary>
              <p>
                {r.payload.preview.comparisons} mapped comparisons · {r.payload.preview.changed} reordered ·{" "}
                {r.payload.preview.added} added · {r.payload.preview.removed} removed ·{" "}
                {r.payload.preview.skipped} skipped reports
              </p>
              <p>
                {r.payload.preview.parameter_changes} changed parameter rules ·{" "}
                {r.payload.preview.affected_sessions} sessions with affected paths or readings
              </p>
              <p>
                Unmapped observations · {r.payload.preview.unknown.join(", ") || "None"} ·{" "}
                {r.payload.preview.conflicts.length} conflicts · {r.payload.preview.duplicates.length}{" "}
                duplicate groups
              </p>
              {r.payload.preview.examples.map((e) => (
                <p key={e.at + e.channel + e.tag}>
                  {e.at} · {e.tag} / {e.channel} · {e.before.join(" → ") || "Unmapped"} ⇒{" "}
                  {e.after.join(" → ") || "Unmapped"}
                </p>
              ))}
              <small>
                Replay uses recorded tags and checklist order before event input. Active sessions retain their
                editions.
              </small>
            </details>
          )}
          {r.payload.rehearsal && (
            <p>
              {r.payload.rehearsal.scenarios} path checks passed · based on edition {r.payload.base}
            </p>
          )}
          {["pending", "approved"].includes(r.status) && r.payload.base !== result.edition && (
            <p role="alert">A newer version was published. Stage a new comparison before proceeding.</p>
          )}
          {!!r.payload.rehearsal?.removed.length && (
            <>
              <p>Removed links · {r.payload.rehearsal.removed.join(", ")}</p>
              {r.status === "pending" && role === "reviewer" && enabled && (
                <label>
                  <input
                    type="checkbox"
                    checked={!!accepted[r.version]}
                    onChange={(e) => accept({ ...accepted, [r.version]: e.target.checked })}
                  />{" "}
                  I reviewed the removed links
                </label>
              )}
            </>
          )}
          {Object.entries(r.payload.delta).map(([group, delta]) =>
            Object.entries(delta).map(
              ([change, keys]) =>
                keys.length > 0 && (
                  <p key={group + change}>
                    {group} {change} · {keys.join(", ")}
                  </p>
                ),
            ),
          )}
          <details>
            <summary>Inspect proposed paths</summary>
            <Index book={r.payload.sections} />
          </details>
          <div className="bk-actions">
            {enabled &&
              (role === "reviewer" && r.status === "pending"
                ? ["approve", "reject"]
                : role === "manager" && r.status === "approved"
                  ? ["publish"]
                  : role === "manager" && r.status === "published"
                    ? ["withdraw"]
                    : []
              ).map((op) => (
                <button
                  key={op}
                  disabled={
                    busy ||
                    (["approve", "publish"].includes(op) && result.edition !== r.payload.base) ||
                    (op === "approve" && !!r.payload.rehearsal?.removed.length && !accepted[r.version])
                  }
                  onClick={() => act(op, r.version, r.payload.fingerprint)}
                >
                  {op} v{r.version}
                </button>
              ))}
          </div>
        </article>
      ))}
    </section>
  );
}
