import {Scenarios} from "./Scenarios";
import Procedure from "./Procedure";
import { useEffect, useState } from "react";
type Role = "manager" | "operator" | "reviewer";
type Version = {
  id: string;
  kind: string;
  config_key: string;
  version: number;
  status: string;
  payload: Record<string, unknown>;
};
type Config = {
  versions: Version[];
  defects: Record<string, unknown>[];
  targets: Record<string, unknown>[];
  procedures: Record<string, unknown>[];
  schedules: Record<string, unknown>[];
};
type Kind = "target" | "defect" | "mapping" | "procedure" | "schedule";
const templates: Record<Kind, object> = {
  target: { metric: "waste_percent", threshold: 3, effective_from: "2020-01-02T00:00:00Z" },
  defect: { code: "DEMO-C", name: "Synthetic defect C" },
  mapping: {
    source_kind: "quality",
    category: "defect",
    external_code: "DEMO-EXT-C",
    canonical_id: "DEMO-C",
  },
  procedure: {
    defect_id: "D-A",
    title: "Synthetic evidence review v2",
    edges: {
      review_evidence: { yes: "record_observation", no: "collect_evidence", unknown: "human_review" },
    },
  },
  schedule: { start: "2020-01-01T00:00:00Z", end: "2020-01-01T02:00:00Z" },
};
import { request as call, verified } from "./auth";
export default function AdminPanel({
  equipment,
  role,
  enabled,
  onChange,
  library,
}: {
  equipment: string;
  library: boolean;
  role: Role;
  enabled: boolean;
  onChange: () => void;
}) {
  const [data, setData] = useState<Config | null>(null),
    [kind, setKind] = useState<Kind>("target"),
    [payload, setPayload] = useState<Record<string, unknown>>({ ...templates.target }),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setData(null);
    if (equipment)
      call<Config>("/admin/configuration?equipment_id=" + encodeURIComponent(equipment) + "&role=" + role)
        .then((v) => {
          if (active) setData(v);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [equipment, role, refresh]);
  const writable = enabled && role === "manager" && !!equipment;
  async function mutate(id?: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (id) await call("/demo/admin/drafts/" + id + "/publish", { equipment_id: equipment, role });
      else await call("/demo/admin/drafts", { equipment_id: equipment, role, kind, payload });
      setNotice(id ? "Version published." : "Draft saved.");
      setRefresh((n) => n + 1);
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const defects = data?.defects.map((d) => String(d.id)) ?? [];
  const field = (key: string, label: string, type = "text") => (
    <label>
      {label}
      <input
        type={type}
        step={type === "number" ? "any" : undefined}
        value={String(payload[key] ?? "").slice(0, type === "datetime-local" ? 16 : 256)}
        onChange={(e) => {
          const v = e.target.value;
          setPayload({ ...payload, [key]: type === "datetime-local" && v ? v + ":00Z" : v });
        }}
      />
    </label>
  );
  const pick = (key: string, label: string, options: string[]) => (
    <label>
      {label}
      <select
        value={String(payload[key] ?? "")}
        onChange={(e) => {
          const value = e.target.value;
          const next = { ...payload, [key]: value };
          if (key === "metric") next.defect_id = value === "defect_tag_percent" ? defects[0] : undefined;
          if (key === "source_kind") next.category = value === "states" ? "state" : "defect";
          setPayload(next);
        }}
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {o.replaceAll("_", " ")}
          </option>
        ))}
      </select>
    </label>
  );
  const [search, find] = useState("");
  if (library)
    return (
      <section className="panel">
        <h2>Defects &amp; procedures</h2>
        <p>
          Search the selected machine’s synthetic catalogue. Only a matching approved procedure can guide a
          case.
        </p>
        <label>
          Search library
          <input
            type="search"
            value={search}
            onChange={(e) => find(e.target.value)}
            placeholder="Filter by defect or procedure"
          />
        </label>
        {error && <p role="alert">{error}</p>}
        {data && (
          <div className="catalogue">
            {data.defects
              .filter((d) =>
                [d.code, d.name, ...data.procedures.filter((p) => p.defect_id === d.id).map((p) => p.title)]
                  .join(" ")
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )
              .map((d) => {
                const list = data.procedures.filter((p) => p.defect_id === d.id);
                return (
                  <article key={String(d.id)}>
                    <b>
                      {String(d.code)} · {String(d.name)}
                    </b>
                    {list.length ? (
                      list.map((p) => (
                        <p key={String(p.id)}>
                          {String(p.title)}
                          <small>
                            {" "}
                            v{String(p.version)} · {String(p.status).replaceAll("_", " ")}
                          </small>
                        </p>
                      ))
                    ) : (
                      <p>No matching procedure. Refer to a reviewer.</p>
                    )}
                  </article>
                );
              })}
          </div>
        )}
        {!verified() && <Scenarios />}
      </section>
    );
  return (
    <section className="panel">
      <h2>Configuration</h2>
      <p className="muted">
        Synthetic configuration only. Publishing changes future processing; previous facts and pinned
        procedures remain.
      </p>
      {!writable && <p>Read-only for this demo persona.</p>}
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {writable && (
        <div className="commands">
          <label>
            Configuration type
            <select
              value={kind}
              onChange={(e) => {
                const k = e.target.value as Kind;
                setKind(k);
                setPayload({ ...templates[k] });
              }}
            >
              {Object.keys(templates)
                .filter((k) => !verified() || k !== "procedure")
                .map((k) => (
                  <option key={k}>{k}</option>
                ))}
            </select>
          </label>
          <div className="fields">
            {kind === "target" && (
              <>
                {pick("metric", "Metric", ["waste_percent", "defect_tag_percent", "stop_count", "quality_defect_percent"])}
                {payload.metric === "defect_tag_percent" && pick("defect_id", "Defect", defects)}
                {payload.metric === "stop_count" || payload.metric === "quality_defect_percent" ? <>
                  {field("threshold", payload.metric === "stop_count" ? "Warning above (stops)" : "Warning above (%)", "number")}
                  {field("critical", payload.metric === "stop_count" ? "Critical above (stops)" : "Critical above (%)", "number")}
                  <p>Training only. Missing evidence suppresses alerts. Quality requires reviewed distinct and inspected counts for the exact window.</p>
                </> : field("threshold", "Limit (%)", "number")}
                {field("effective_from", "Effective from (UTC)", "datetime-local")}
                {field("effective_to", "Effective to (optional UTC)", "datetime-local")}
              </>
            )}
            {kind === "defect" && (
              <>
                {field("code", "Defect code (DEMO- prefix)")}
                {field("name", "Display name")}
              </>
            )}
            {kind === "mapping" && (
              <>
                {pick("source_kind", "Report", ["quality", "waste", "states"])}
                {pick("category", "Category", [
                  "equipment",
                  payload.source_kind === "states" ? "state" : "defect",
                ])}
                {field("external_code", "Source code (DEMO- prefix)")}
                {field("canonical_id", "Internal identifier")}
              </>
            )}
            {kind === "schedule" && (
              <>
                {field("start", "Start (UTC)", "datetime-local")}
                {field("end", "End (UTC)", "datetime-local")}
              </>
            )}
            {kind === "procedure" && (
              <>
                {pick("defect_id", "Defect", defects)}
                {field("title", "Procedure name")}
                <Procedure
                  edges={payload.edges as Record<string, Record<string, string>>}
                  update={(edges) => setPayload({ ...payload, edges })}
                />
              </>
            )}
          </div>
          <p className="muted">
            Use invented values and fixed evidence-review branches only. A new version is created rather than
            overwriting an approved procedure.
          </p>
          <div className="buttons">
            <button disabled={busy} onClick={() => mutate()}>
              Save draft
            </button>
          </div>
        </div>
      )}
      <h3>Version history</h3>
      {data?.versions.length ? (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Type</th>
                <th>Key</th>
                <th>Version</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {data.versions.map((v) => (
                <tr key={v.id}>
                  <td>{v.kind}</td>
                  <td>{v.config_key}</td>
                  <td>{v.version}</td>
                  <td>{v.status}</td>
                  <td>
                    <div className="buttons">
                      {writable && (!verified() || v.kind !== "procedure") && (
                        <button
                          className="secondary"
                          onClick={() => {
                            setKind(v.kind as Kind);
                            setPayload({ ...v.payload });
                          }}
                        >
                          Load draft values
                        </button>
                      )}
                      {writable && v.status === "draft" && (!verified() || v.kind !== "procedure") && (
                        <button disabled={busy} onClick={() => mutate(v.id)}>
                          Publish
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No configuration versions yet.</p>
      )}
      {data &&
        (["defects", "targets", "procedures", "schedules"] as const).map((key) => (
          <div key={key}>
            <h3>{key}</h3>
            {data[key].length ? (
              data[key].map((row, i) => (
                <p key={i} className="event">
                  {String(row.name ?? row.title ?? row.metric ?? row.kind)} ·{" "}
                  {String(row.code ?? row.defect_id ?? row.id)}{" "}
                  {row.version != null ? " · v" + row.version : ""}{" "}
                  {row.threshold != null ? " · " + row.threshold + (row.metric === "stop_count" ? " stops" : "%") + (row.critical != null ? " · critical above " + row.critical : "") : ""}{" "}
                  {row.status != null ? " · " + row.status : ""}{" "}
                  {row.starts_at != null ? " · " + row.starts_at : ""}
                </p>
              ))
            ) : (
              <p>None configured.</p>
            )}
          </div>
        ))}
    </section>
  );
}
