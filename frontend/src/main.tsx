import {ShiftWatch} from "./ShiftWatch";
import { Startup } from "./Startup";
import { BookReview } from "./BookReview";
import Factory from "./Factory";
import { Drilldown, Review } from "./Review";
import type { Comparison } from "./analysis";
import StopWindows, { type StopReport } from "./StopWindows";
import { lazy, Suspense, StrictMode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import "./workspace.css";
import "./evidence.css";
import { Sparkles, RefreshCw } from "lucide-react";
import { Machines, ReportChart, Sidebar, screens, route, type Screen } from "./Workspace";
import Assistant from "./Assistant";
import IntervalReview, { withinDay, type Quarter } from "./IntervalReview";
import AgentPanel from "./AgentPanel";
import AdminPanel from "./AdminPanel";
const VerifiedOperator = lazy(() => import("./VerifiedOperator").then((m) => ({ default: m.VerifiedOperator })));
const Studio = lazy(() => import("./Studio").then((m) => ({ default: m.Studio })));
const AnalyticsPanel = lazy(() => import("./AnalyticsPanel"));
import LibraryPanel from "./LibraryPanel";
import NativeEvidencePanel from "./NativeEvidencePanel";
import { request as api, initialize, signIn, signOut, verified } from "./auth";

type Num = string | number | null;

// Only the scoped synthetic case view displays review notes. Never render raw audit JSON.
function ReviewOutcome({ entry }: { entry: Record<string, unknown> }) {
  if (
    verified() ||
    !["case_approve", "case_reject"].includes(String(entry.event_type)) ||
    typeof entry.detail !== "string"
  )
    return null;
  try {
    const detail = JSON.parse(entry.detail);
    if (typeof detail?.note !== "string" || !["closed", "investigating"].includes(detail.after)) return null;
    return (
      <span className="review-note">
        <b>{detail.after === "closed" ? "Closed after review" : "Returned to investigation"}</b> ·{" "}
        {detail.note}
      </span>
    );
  } catch {
    return null;
  }
}
export type Equipment = {
  id: string;
  code: string;
  name: string;
  first_report: string | null;
  last_report: string | null;
  native_available?: boolean;
};
export type Report = {
  report_id: string;
  source_id: string;
  starts_at: string;
  ends_at: string;
  production: number;
  waste: number;
  reported_rate: Num;
  computed_rate: Num;
  tag_minus_waste: number | null;
};
type Pareto = { defect_id: string; quantity: number; share_of_tag_counts: Num; cumulative_share: Num };
export type KPI = {
  valid_counts?: boolean;
  production: number | null;
  waste: number | null;
  waste_percent: Num;
  complete: boolean;
  warnings: string[];
  reports: Report[];
  pareto: Pareto[] | null;
  definition: string;
  source_ids: string[];
};
export type Case = {
  starts_at: string | null;
  ends_at: string | null;
  id: string;
  status: string;
  owner: string | null;
  row_version: number;
  origin: string;
  summary: string;
  severity: string | null;
  created_at: string;
  metric: string | null;
  recurrence_of: string | null;
};
export type Evaluation = {
  id: string;
  case_id: string | null;
  metric: string;
  status: string;
  threshold: Num;
  value: Num;
  reason: string;
  starts_at: string;
  ends_at: string;
  source_ids: string[];
};
export type Page<T> = { items: T[]; total: number; offset: number; limit: number };
type Source = {
  id: string;
  external_key: string;
  revision: string;
  finished_at: string | null;
  last_report: string | null;
  latest_attempt: { status: string; finished_at: string | null } | null;
};
export type Quality = {
  quality: {
    source_ids?: string[];
    intervals?: Quarter[];
    observations: number | null;
    compliance_percent: Num;
    scheduled_slots: number | null;
    observed_slots: number | null;
    reason: string;
    defect_quantities: Record<string, number> | null;
  };
  machine: {
    source_ids?: string[];
    stop_windows: StopReport;
    timeline?: {start:string;end:string;seconds:number;state:"RUN"|"PLANNED"|"UNPLANNED";sources:string[]}[]|null;
    mtbf_hours: Num;
    operating_hours: Num;
    planned_stop_hours: Num;
    failure_events: number | null;
    reason: string;
  };
};
type Detail = {
  verification_candidates: {
    report_id: string;
    starts_at: string;
    value: Num;
    threshold: Num;
    passed: boolean;
  }[];
  verifications: Record<string, unknown>[];
  case: Case;
  evidence: Record<string, unknown>[];
  audit: Record<string, unknown>[];
  actions: Record<string, unknown>[];
  reviews: Record<string, unknown>[];
  evaluations: Evaluation[];
};
type Role = "manager" | "operator" | "reviewer";
type Workspace = {
  assistant_azure?: boolean;
  operator_home?:boolean;
  operator_rehearsal?:boolean;
  mode: string;
  write_enabled: boolean;
  demo_write_origins?: string[];
  actors: Partial<Record<Role, string>>;
  role?: Role;
  owners?: { oid: string; actor: string; equipment_ids: string[] }[];
};
const fmt = (n: Num | undefined, percent = false) =>
  n == null ? "—" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }) + (percent ? "%" : "");
const date = (s: string | null | undefined) =>
  s ? new Date(s).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "—";
const words = (s: string) => s.replaceAll("_", " ");
const inputDate = (s: string | null) => (s ? new Date(s).toISOString().slice(0, 16) : "");
function App() {
  const [factoryCodes, selectionChanged] = useState("");
  const [comparison, compare] = useState<Comparison>();
  const [workspace, setWorkspace] = useState<Workspace | null>(null),
    [equipment, setEquipment] = useState<Equipment[]>([]),
    [selected, setSelected] = useState("");
  const [start, setStart] = useState(""),
    [end, setEnd] = useState(""),
    [range, setRange] = useState<{ start: string; end: string } | null>(null);
  const [kpi, setKpi] = useState<KPI | null>(null),
    [sources, setSources] = useState<Source[]>([]),
    [evaluations, setEvaluations] = useState<Page<Evaluation> | null>(null);
  const [cases, setCases] = useState<Page<Case> | null>(null),
    [filter, setFilter] = useState(""),
    [offset, setOffset] = useState(0),
    [evalOffset, setEvalOffset] = useState(0),
    [tab, changeTab] = useState<Screen>(route);
  const [drawer, setDrawer] = useState(false),
    [report, inspect] = useState<Report | null>(null);
  const [tag, setTag] = useState("");
  function setTab(next: Screen) {
    changeTab(next);
    setDrawer(false);
    if (next !== tab) setNotice("");
    if (next !== "native" && location.hash !== "#/" + next) history.pushState(null, "", "#/" + next);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    const back = () => {
      changeTab(route());
      setDrawer(false);
    };
    window.addEventListener("hashchange", back);
    return () => window.removeEventListener("hashchange", back);
  }, []);
  useEffect(() => {
    if (workspace) document.title = screens[tab][1] + " · Waste Agent";
  }, [tab, workspace]);
  const [caseId, setCaseId] = useState(""),
    [detail, setDetail] = useState<Detail | null>(null),
    [role, setRole] = useState<Role>("manager");
  const [note, setNote] = useState(""),
    [evidenceRef, setEvidenceRef] = useState(""),
    [summary, setSummary] = useState(""),
    [owner, setOwner] = useState("demo-operator");
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [refresh, setRefresh] = useState(0);
  const [boot, setBoot] = useState(0);
  const [quality, setQuality] = useState<Quality | null>(null);
  const [effectiveAt, setEffectiveAt] = useState("");
  const nativeSelected =
    verified() && equipment.some((e) => e.id === selected && e.native_available === true);
  const chat = workspace?.mode === "synthetic" && !nativeSelected && !!range;
  const signedConsole = chat && verified() && workspace?.operator_rehearsal===true && /^DEMO-0[1-4]$/.test(selected);
  useEffect(() => {
    inspect(null);
    setTag("");
  }, [range, refresh, selected]);
  useEffect(() => {
    if (nativeSelected) changeTab("native");
    else if (workspace)
      changeTab((t) =>
        t === "native" ||
        (t === "studio" && (!chat || (verified() && !signedConsole))) ||
        (!chat && (t === "assistant" || t === "factory"))
          ? "overview"
          : t,
      );
  }, [nativeSelected, workspace, chat, tab, signedConsole]);
  useEffect(() => {
    let active = true;
    setQuality(null);
    if (selected && range && !nativeSelected)
      api<Quality>(
        "/quality?equipment_id=" +
          encodeURIComponent(selected) +
          "&start=" +
          encodeURIComponent(range.start) +
          "&end=" +
          encodeURIComponent(range.end) +
          (!verified() && withinDay(range.start, range.end) ? "&quarter_hours=true" : ""),
      )
        .then((v) => {
          if (active) setQuality(v);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [selected, range, refresh, nativeSelected]);
  const [pending, setPending] = useState<{ signature: string; key: string } | null>(null);
  function keyFor(body: unknown) {
    const signature = JSON.stringify(body);
    if (pending?.signature === signature) return pending.key;
    const key = crypto.randomUUID();
    setPending({ signature, key });
    return key;
  }
  useEffect(() => {
    let active = true;
    setError("");
    Promise.all([api<Workspace>("/workspace"), api<Equipment[]>("/equipment")])
      .then(([w, e]) => {
        if (!active) return;
        if (
          w.mode !== "synthetic" &&
          !(verified() && ["private-dev", "partial-scope-review"].includes(w.mode) && !w.write_enabled)
        )
          throw new Error("Unexpected mode");
        setWorkspace(w);
        if(!location.hash && !verified() && w.mode==="synthetic" && w.operator_home && e.length===4){
          history.replaceState(null,"","#/studio");
          changeTab("studio");
        }
        if (w.role) setRole(w.role);
        if (verified()) setOwner("");
        setEquipment(e);
        if (e.length) {
          setSelected(e[0].id);
          setStart(inputDate(e[0].first_report));
          setEnd(inputDate(e[0].last_report));
          setRange(
            e[0].first_report && e[0].last_report
              ? { start: e[0].first_report, end: e[0].last_report }
              : null,
          );
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [boot]);
  function choose(id: string, keepWindow = false) {
    // A repeated click does not change the fetch keys. Keep the loaded queue,
    // applied window and any draft instead of clearing them without a refetch.
    if (id === selected) return;
    setQuality(null);
    setNote("");
    setEvidenceRef("");
    setEffectiveAt("");
    setSummary("");
    setPending(null);
    setError("");
    setNotice("");
    if (verified()) setOwner("");
    const item = equipment.find((e) => e.id === id);
    setSelected(id);
    setFilter("");
    setCaseId("");
    setDetail(null);
    setOffset(0);
    setEvalOffset(0);
    setKpi(null);
    setSources([]);
    setEvaluations(null);
    setCases(null);
    if (keepWindow) {
      setStart(inputDate(range?.start ?? null));
      setEnd(inputDate(range?.end ?? null));
      return;
    }
    setStart(inputDate(item?.first_report ?? null));
    setEnd(inputDate(item?.last_report ?? null));
    setRange(
      item?.first_report && item.last_report ? { start: item.first_report, end: item.last_report } : null,
    );
  }
  function apply() {
    if (!start || !end || end <= start) {
      setError("Select a valid UTC reporting window.");
      return;
    }
    setError("");
    setEvalOffset(0);
    setRange({ start: start + ":00Z", end: end + ":00Z" });
  }
  useEffect(() => {
    if (!selected || nativeSelected) return;
    let active = true;
    setLoading(true);
    setError("");
    setKpi(null);
    setSources([]);
    setEvaluations(null);
    const eq = encodeURIComponent(selected);
    const query = range
      ? "equipment_id=" +
        eq +
        "&start=" +
        encodeURIComponent(range.start) +
        "&end=" +
        encodeURIComponent(range.end)
      : "";
    Promise.all([
      range ? api<KPI>("/kpis?" + query) : Promise.resolve(null),
      api<{ sources: Source[] }>("/data-status?equipment_id=" + eq),
      range
        ? api<Page<Evaluation>>("/evaluations?" + query + "&offset=" + evalOffset)
        : Promise.resolve(null),
    ])
      .then(([k, s, e]) => {
        if (active) {
          setKpi(k);
          setSources(s.sources);
          setEvaluations(e);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selected, range, refresh, evalOffset, nativeSelected]);
  useEffect(() => {
    if (!selected || nativeSelected) return;
    let active = true;
    setCases(null);
    api<Page<Case>>(
      "/cases?equipment_id=" +
        encodeURIComponent(selected) +
        "&offset=" +
        offset +
        (filter ? "&status=" + encodeURIComponent(filter) : ""),
    )
      .then((c) => {
        if (active) setCases(c);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [selected, filter, offset, refresh, nativeSelected]);
  useEffect(() => {
    if (!caseId) {
      setDetail(null);
      return;
    }
    let active = true;
    setDetail(null);
    api<Detail>("/cases/" + encodeURIComponent(caseId))
      .then((d) => {
        if (active) setDetail(d);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [caseId, refresh]);
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const focusRequested = useRef(false);
  function focusHeading(heading: HTMLHeadingElement | null) {
    if (!heading) return;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: "nearest" });
    if (window.matchMedia("(max-width: 800px)").matches) heading.scrollIntoView({ block: "start" });
  }
  useLayoutEffect(() => {
    if (!caseId || tab !== "cases") {
      focusRequested.current = false;
      return;
    }
    if (focusRequested.current && detail?.case.id === caseId && cases) {
      focusRequested.current = false;
      focusHeading(detailHeading.current);
    }
  }, [caseId, tab, detail, cases]);
  function resetCaseDraft() {
    setNote("");
    setEvidenceRef("");
    setEffectiveAt("");
    setOwner(verified() ? "" : "demo-operator");
  }
  function open(id: string) {
    if (id === caseId && tab === "cases" && detail) {
      focusHeading(detailHeading.current);
      return;
    }
    focusRequested.current = true;
    setTab("cases");
    if (id === caseId) {
      if (!detail && error) setRefresh((r) => r + 1);
      return;
    }
    setCaseId(id);
    setDetail(null);
    resetCaseDraft();
    setNotice("");
  }
  async function action(operation: string) {
    if (!detail || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    const body = {
      role,
      expected_version: detail.case.row_version,
      operation,
      note: note.trim() || null,
      owner: operation === "assign" ? owner : null,
      evidence_ref: evidenceRef.trim() || null,
      effective_at: operation === "record_action" && effectiveAt ? effectiveAt + ":00Z" : null,
    };
    try {
      await api("/demo/cases/" + caseId + "/commands", { ...body, command_key: keyFor({ caseId, ...body }) });
      setPending(null);
      setNote("");
      setEvidenceRef("");
      setNotice("Case updated.");
      setRefresh((r) => r + 1);
    } catch (e) {
      setError((e as Error).message);
      setRefresh((r) => r + 1);
    } finally {
      setBusy(false);
    }
  }
  async function scan() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api<{ evaluated: number; breaches: number }>("/demo/scan", {
        equipment_id: selected,
      });
      setNotice(
        "Historical demo scan: " +
          result.evaluated +
          " evaluations, " +
          result.breaches +
          " breaches (replay-safe).",
      );
      setRefresh((r) => r + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function create(draft = summary) {
    if (!draft.trim() || busy || !canWrite || role === "reviewer") return;
    setBusy(true);
    setError("");
    const body = { equipment_id: selected, role, summary: draft.trim() };
    try {
      const result = await api<{ case_id: string }>("/demo/cases", { ...body, command_key: keyFor(body) });
      setPending(null);
      setSummary("");
      setFilter("");
      setOffset(0);
      open(result.case_id);
      setRefresh((r) => r + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  // The server checks Origin on every command. A GET can arrive through a
  // proxy with a different Host, so use the actual page origin for display.
  const addressBlocked =
    !verified() &&
    workspace?.write_enabled === true &&
    !workspace.demo_write_origins?.includes(window.location.origin);
  const canWrite = workspace?.write_enabled === true && !addressBlocked;
  const c = detail?.case;
  const assigned = role === "manager" || Boolean(c?.owner && c.owner === workspace?.actors[role]);
  const allowed: string[] =
    c && canWrite
      ? [
          ...(role === "manager" && c.status !== "closed" ? ["assign"] : []),
          ...(role !== "reviewer" && assigned && c.status === "open" && c.owner ? ["start"] : []),
          ...(role !== "reviewer" && assigned && c.status === "investigating" && c.owner
            ? ["record_action"]
            : []),
          ...(role !== "reviewer" && assigned && c.status === "action_recorded" ? ["submit_review"] : []),
          ...(role === "reviewer" &&
          c.status === "awaiting_verification" &&
          c.owner !== workspace?.actors.reviewer &&
          detail?.actions.at(-1)?.actor !== workspace?.actors.reviewer
            ? ["approve", "reject"]
            : []),
          ...((role !== "reviewer" && assigned && !["closed", "escalated"].includes(c.status)) ||
          (role === "reviewer" && c.status === "awaiting_verification")
            ? ["escalate"]
            : []),
          ...(role === "manager" && c.status === "escalated" ? ["resume"] : []),
        ]
      : [];
  const hourly =
    !verified() && evaluations?.total === evaluations?.items.length
      ? (evaluations?.items ?? []).filter(
          (e) => e.metric === "waste_percent" && Date.parse(e.ends_at) - Date.parse(e.starts_at) === 3600000,
        )
      : [];
  const uniqueHours = new Set(hourly.map((e) => e.starts_at)).size === hourly.length;
  const breaches = hourly
    .filter((e) => e.status === "breach" && e.case_id)
    .sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  const latest = breaches[0];
  const current = equipment.find((e) => e.id === selected);
  const metrics = tab === "overview" || tab === "waste" || tab === "reliability";
  const showFilters =
    metrics ||
    tab === "factory" ||
    tab === "native" ||
    tab === "machines" ||
    tab === "analytics" ||
    tab === "studio" ||
    tab === "assistant";
  if (!workspace) {
    return <Startup failure={error || undefined} retry={() => {
      setError("");
      setBoot((n) => n + 1);
    }} />;
  }
  const focused = !!workspace.operator_home && c?.origin !== "automatic";
  return (
    <ShiftWatch key={role} role={role} items={equipment} operator={!!workspace.operator_home}
      enabled={chat && !verified() && (!!workspace.operator_home || tab==="studio")}
      go={()=>{setCaseId("");setDetail(null);setTab("studio");}}>
    <div className="shell">
      <Sidebar
        studio={!!chat && (!verified() || signedConsole)}
        page={tab}
        go={(s) => {
          compare(undefined);
          setTab(s);
        }}
        count={cases?.total}
        native={nativeSelected}
        chat={chat}
      />
      <div className="surface">
        <header>
          <span className="demo">{nativeSelected ? "NATIVE REVIEW · NOT LIVE" : "SYNTHETIC · NOT LIVE"}</span>
          <div className="toptools">
            <div className="role">
              {verified() ? (
                <>
                  <b>Signed-in {role}</b>
                  <button onClick={() => signOut()}>Sign out</button>
                  <small>
                    {["private-dev", "partial-scope-review"].includes(workspace?.mode ?? "")
                      ? "Staging evidence; not approved for operational decisions"
                      : "Authenticated synthetic workspace"}
                  </small>
                </>
              ) : (
                <>
                  <label htmlFor="role">Demo persona</label>
                  <select
                    id="role"
                    value={role}
                    onChange={(e) => {
                      resetCaseDraft();
                      setSummary("");
                      setNotice("");
                      setRole(e.target.value as Role);
                    }}
                  >
                    <option value="manager">Manager</option>
                    <option value="operator">Operator</option>
                    <option value="reviewer">Reviewer</option>
                  </select>
                  <small>
                    {canWrite ? "Local demo writes enabled" : "Read-only mode"} · Not authenticated
                  </small>
                </>
              )}
            </div>
            {chat && tab !== "assistant" && (
              <button className="ask" onClick={() => setDrawer(true)}>
                <Sparkles size={16} />
                Ask Waste Agent
              </button>
            )}
          </div>
        </header>
        <main>
          <div className="pagehead">
            <div>
              <p className="eyebrow">
                {tab === "studio"
                  ? "Production · Operator"
                  : tab === "factory"
                    ? "Production · Factory"
                    : current?.code + " · " + current?.name}
              </p>
              <h1>{screens[tab][1]}</h1>
            </div>
            <button
              className="secondary refresh"
              disabled={busy}
              onClick={() => {
                setRefresh((n) => n + 1);
              }}
            >
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
          {addressBlocked && (
            <p className="coverage-warning" role="status">
              Read-only at this address. Use the approved local QA connection for scans, assignments and
              reviews.
            </p>
          )}
          {tab !== "assistant" &&
            tab !== "studio" &&
            tab !== "factory" &&
            workspace?.mode === "synthetic" &&
            !verified() &&
            equipment.length === 4 && (
              <div className="machines" role="group" aria-label="Synthetic machines">
                {equipment.map((e) => (
                  <button
                    key={e.id}
                    className={selected === e.id ? "" : "secondary"}
                    disabled={busy}
                    aria-pressed={selected === e.id}
                    onClick={() => choose(e.id)}
                  >
                    {e.name}
                    <span>{e.code}</span>
                  </button>
                ))}
              </div>
            )}
          <div className="filter">
            {(tab !== "studio" || signedConsole) && tab !== "factory" && (
              <label>
                Equipment
                <select
                  disabled={busy}
                  aria-label="Equipment"
                  value={selected}
                  onChange={(e) => choose(e.target.value)}
                >
                  {equipment.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.code} — {e.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {showFilters && (
              <>
                <label>
                  From (UTC)
                  <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
                </label>
                <label>
                  To (UTC)
                  <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
                </label>
                <button onClick={apply} disabled={!selected}>
                  Apply filters
                </button>
              </>
            )}
          </div>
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

          {workspace && !equipment.length && <p>No equipment configured.</p>}
          {nativeSelected && (
            <NativeEvidencePanel
              key={selected + "-" + (range?.start ?? "") + "-" + (range?.end ?? "")}
              equipment={selected}
              range={range}
              refresh={refresh}
            />
          )}
          {!nativeSelected && tab === "analytics" && (
            <Suspense fallback={<p role="status">Loading analytics…</p>}>
              <AnalyticsPanel
                key={selected}
                equipment={selected}
                range={range}
                refresh={refresh}
                onCase={open}
              />
            </Suspense>
          )}
          {tab === "studio" && signedConsole && current && range && (
            <Suspense fallback={<p>Opening signed-in review…</p>}>
              <VerifiedOperator key={[range.start, range.end, role, refresh, selected].join("/")}
                 current={current} items={equipment} end={range.end} role={role} open={open}/>
            </Suspense>
          )}
          {tab === "studio" && chat && current && range && !verified() && (
            <Suspense fallback={focused ? <Startup /> : <p>Opening operator console…</p>}>
              <Studio
                azure={workspace?.assistant_azure===true && canWrite}
                startFocused={workspace?.operator_home}
                key={[range.start, range.end, role, refresh, selected].join("/")}
                items={equipment}
                current={current}
                range={range}
                role={role}
                enabled={canWrite}
                active={c?.origin === "automatic" ? c : undefined}
                open={(eq, id) => {
                  if (eq !== selected) choose(eq, true);
                  open(id);
                }}
              />
            </Suspense>
          )}
          {tab === "factory" && chat && range && (
            <Factory
              onSelection={selectionChanged}
              key={JSON.stringify([comparison, range, role, refresh])}
              items={equipment}
              range={range}
              refresh={refresh}
              initial={comparison}
              inspect={(id) => {
                choose(id, true);
                setTab("overview");
              }}
            />
          )}
          {!nativeSelected && tab === "machines" && (
            <Machines
              key={JSON.stringify(comparison)}
              items={equipment}
              range={range}
              refresh={refresh}
              initial={comparison}
              synthetic={chat}
              select={(id, destination) => {
                choose(id, true);
                setTab(destination);
              }}
            />
          )}
          {!nativeSelected && workspace && (tab === "admin" || tab === "library") && (
            <>
              {tab === "library" && !verified() && (
                <BookReview key={selected + role + refresh} id={selected} role={role} enabled={canWrite} />
              )}
              <AdminPanel
                key={selected + role + tab}
                equipment={selected}
                role={role}
                library={tab === "library"}
                enabled={canWrite}
                onChange={() => setRefresh((r) => r + 1)}
              />
              {verified() && canWrite && tab === "library" && (
                <LibraryPanel equipment={selected} role={role} onChange={() => setRefresh((r) => r + 1)} />
              )}
            </>
          )}
          {!nativeSelected && metrics && (
            <>
              {loading ? (
                <p role="status">Loading reporting data…</p>
              ) : kpi ? (
                <>
                  {tab !== "reliability" && (
                    <div className="cards">
                      <article>
                        <h2>Production units</h2>
                        <strong>{fmt(kpi.production)}</strong>
                        <small>{kpi.complete ? "Complete window" : "Included reports only"}</small>
                      </article>
                      <article>
                        <h2>Reported waste units</h2>
                        <strong>{fmt(kpi.waste)}</strong>
                        <small>Active revisions only</small>
                      </article>
                      <article>
                        <h2>Weighted waste rate</h2>
                        <strong>{fmt(kpi.waste_percent, true)}</strong>
                        <small>Waste / production</small>
                      </article>
                      <article>
                        <h2>Reports</h2>
                        <strong>{kpi.reports.length}</strong>
                        <small>{kpi.source_ids.length} active source version(s)</small>
                      </article>
                    </div>
                  )}
                  {tab === "overview" && chat && current && range && (
                    <Review
                      item={current}
                      range={range}
                      role={role}
                      refresh={refresh}
                      k={kpi}
                      v={quality}
                      e={evaluations}
                      open={open}
                      queue={(status) => {
                        setFilter(status);
                        setOffset(0);
                        setCaseId("");
                        resetCaseDraft();
                        setTab("cases");
                      }}
                      inspect={(page, r) => {
                        inspect(r ?? null);
                        setTag("");
                        setTab(page === "overview" ? "waste" : page);
                      }}
                    />
                  )}
                  {tab === "overview" && uniqueHours && hourly.length > 0 && (
                    <section className="review-strip" aria-label="Sample hourly limits">
                      <div>
                        <p className="eyebrow">SYNTHETIC TARGETS · HISTORICAL DATA</p>
                        <h2>
                          {breaches.length} of {hourly.filter((e) => e.status !== "suppressed").length}{" "}
                          evaluated hours above target
                        </h2>
                        {latest && (
                          <span>
                            {date(latest.starts_at)} · {fmt(latest.value, true)} waste against a{" "}
                            {fmt(latest.threshold, true)} sample limit
                          </span>
                        )}
                        {!canWrite && (
                          <p className="muted">
                            Read-only demo. Interactive guidance is available in isolated write-enabled QA.
                          </p>
                        )}
                      </div>
                      {latest?.case_id && (
                        <button onClick={() => open(latest.case_id!)}>Review latest breach</button>
                      )}
                    </section>
                  )}

                  {!!kpi.warnings.length && (
                    <section className="panel">
                      <h2>Data quality</h2>
                      <p>{kpi.warnings.map(words).join(" · ")}</p>
                    </section>
                  )}
                  {tab !== "reliability" && (
                    <>
                      <div className="charts">
                        <ReportChart
                          reports={kpi.reports}
                          limits={evaluations?.items ?? []}
                          pick={(r) => {
                            setTag("");
                            inspect(r);
                            setTab("waste");
                          }}
                        />
                        <section className="panel">
                          <h2>Defect tag Pareto</h2>
                          <p className="muted">Share of tag counts, not unique rejected units</p>
                          {kpi.pareto === null ? (
                            <p>Tag breakdown unavailable.</p>
                          ) : !kpi.pareto.length ? (
                            <p>No recorded tags.</p>
                          ) : (
                            kpi.pareto.map((p) => (
                              <button
                                className="barrow"
                                title={
                                  p.defect_id +
                                  " · " +
                                  fmt(p.quantity) +
                                  " tags · " +
                                  fmt(p.share_of_tag_counts, true) +
                                  " of tag counts. Inspect source reports."
                                }
                                onClick={() => {
                                  inspect(null);
                                  setTag(p.defect_id);
                                  setTab("waste");
                                }}
                                key={p.defect_id}
                              >
                                <span>
                                  {p.defect_id} · {fmt(p.quantity)}
                                </span>
                                <div className="track">
                                  <div
                                    className="bar teal"
                                    style={{ width: Number(p.share_of_tag_counts ?? 0) + "%" }}
                                  />
                                </div>
                                <b>
                                  {fmt(p.share_of_tag_counts, true)}{" "}
                                  <small>cum. {fmt(p.cumulative_share, true)}</small>
                                </b>
                              </button>
                            ))
                          )}
                        </section>
                      </div>
                      {tab === "waste" && (
                        <>
                          {report && (
                            <section className="panel highlight">
                              <button className="secondary" onClick={() => inspect(null)}>
                                Clear report
                              </button>
                              <h2>Report · {date(report.starts_at)}</h2>
                              <p>
                                {fmt(report.waste)} waste units / {fmt(report.production)} produced ·{" "}
                                {fmt(report.computed_rate, true)} computed
                              </p>
                              <small>Source {report.source_id}</small>
                              {chat && current && range && (
                                <Drilldown
                                  item={current}
                                  range={range}
                                  tag=""
                                  r={report}
                                  limits={evaluations?.items ?? []}
                                />
                              )}
                            </section>
                          )}
                          {tag && (
                            <section className="panel highlight">
                              <button className="secondary" onClick={() => setTag("")}>
                                Clear tag
                              </button>
                              <h2>{tag} · Selected defect</h2>
                              <p>
                                {fmt(kpi.pareto?.find((p) => p.defect_id === tag)?.quantity)} rejection tags ·{" "}
                                {fmt(quality?.quality.defect_quantities?.[tag])} quality observations. The
                                counts come from separate records.
                              </p>
                              {chat && current && range && (
                                <Drilldown item={current} range={range} tag={tag} r={null} limits={[]} />
                              )}
                            </section>
                          )}
                          {!verified() && quality?.quality.intervals && range && (
                            <IntervalReview
                              key={selected + range.start + range.end}
                              slots={quality.quality.intervals}
                            />
                          )}
                          <section className="panel">
                            <h2>Report reconciliation</h2>
                            <div className="tablewrap">
                              <table>
                                <thead>
                                  <tr>
                                    {[
                                      "Start (UTC)",
                                      "Production",
                                      "Waste",
                                      "Reported %",
                                      "Computed %",
                                      "Tag minus waste",
                                      "Source version",
                                    ].map((h) => (
                                      <th key={h}>{h}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {kpi.reports.map((r) => (
                                    <tr key={r.report_id}>
                                      <td>{date(r.starts_at)}</td>
                                      <td>{fmt(r.production)}</td>
                                      <td>{fmt(r.waste)}</td>
                                      <td>{fmt(r.reported_rate, true)}</td>
                                      <td>{fmt(r.computed_rate, true)}</td>
                                      <td>{fmt(r.tag_minus_waste)}</td>
                                      <td className="mono">{r.source_id}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            {!kpi.reports.length && <p>No reports to reconcile.</p>}
                          </section>
                        </>
                      )}
                      <section className="panel limits">
                        <div className="heading">
                          <div>
                            <h2>Historical threshold evaluations</h2>
                            <p className="muted">
                              Recorded evaluations, not live alarms. Corrections preserve prior evidence.
                            </p>
                          </div>
                          {!verified() && canWrite && role === "manager" && (
                            <button disabled={busy || !selected} onClick={scan}>
                              Run demo breach scan
                            </button>
                          )}
                        </div>
                        {evaluations?.items.length ? (
                          <div className="tablewrap">
                            <table>
                              <thead>
                                <tr>
                                  {["Window", "Metric", "Threshold", "Value", "Result", "Case"].map((h) => (
                                    <th key={h}>{h}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {evaluations.items.map((e) => (
                                  <tr key={e.id}>
                                    <td>{date(e.starts_at)}</td>
                                    <td>{words(e.metric)}</td>
                                    <td>{fmt(e.threshold, e.metric !== "stop_count")}</td>
                                    <td>{fmt(e.value, e.metric !== "stop_count")}</td>
                                    <td>
                                      {words(e.status)} · {words(e.reason)}
                                    </td>
                                    <td>
                                      {e.case_id && (
                                        <button className="link" onClick={() => open(e.case_id!)}>
                                          Open case
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <p>No evaluations in the selected window.</p>
                        )}
                        {evaluations && (
                          <div className="pagination">
                            <button
                              className="secondary"
                              disabled={!evalOffset}
                              onClick={() => setEvalOffset((o) => Math.max(0, o - 25))}
                            >
                              Previous
                            </button>
                            <span>{evaluations.total} recorded</span>
                            <button
                              className="secondary"
                              disabled={evalOffset + 25 >= evaluations.total}
                              onClick={() => setEvalOffset((o) => o + 25)}
                            >
                              Next
                            </button>
                          </div>
                        )}
                      </section>{" "}
                    </>
                  )}
                  {tab === "reliability" && quality && <StopWindows report={quality.machine.stop_windows} />}
                  {tab !== "overview" && quality && (
                    <section className="panel">
                      <h2>Quality &amp; machine intelligence</h2>
                      <div className="cards">
                        <article>
                          <h2>Quality observations</h2>
                          <strong>{fmt(quality.quality.observations)}</strong>
                          <small>Recorded observations only</small>
                        </article>
                        <article>
                          <h2>VI compliance</h2>
                          <strong>{fmt(quality.quality.compliance_percent, true)}</strong>
                          <small>{words(quality.quality.reason)}</small>
                        </article>
                        <article>
                          <h2>MTBF (hours)</h2>
                          <strong>{fmt(quality.machine.mtbf_hours)}</strong>
                          <small>{words(quality.machine.reason)}</small>
                        </article>
                        <article>
                          <h2>Unplanned stops in selection</h2>
                          <strong>{fmt(quality.machine.failure_events)}</strong>
                          <small>
                            Operating: {fmt(quality.machine.operating_hours)} h · planned stop:{" "}
                            {fmt(quality.machine.planned_stop_hours)} h
                          </small>
                        </article>
                      </div>
                      {quality.quality.defect_quantities &&
                        Object.entries(quality.quality.defect_quantities).map(([d, n]) => (
                          <p key={d}>
                            {d}: {fmt(n)} recorded quantity
                          </p>
                        ))}
                    </section>
                  )}
                  {tab === "waste" && (
                    <section className="panel">
                      <h2>Source freshness and lineage</h2>
                      <p className="muted">
                        Historical report coverage is distinct from ingestion time. No live connection.
                      </p>
                      {sources.length ? (
                        sources.map((s) => (
                          <div className="source" key={s.id}>
                            <b>
                              {s.external_key} / revision {s.revision}
                            </b>
                            <span>Last report: {date(s.last_report)}</span>
                            <span>Ingested: {date(s.finished_at)}</span>
                            <span>Latest attempt: {s.latest_attempt?.status ?? "unknown"}</span>
                          </div>
                        ))
                      ) : (
                        <p>No active sources.</p>
                      )}
                    </section>
                  )}
                </>
              ) : (
                <p>No reporting window available.</p>
              )}
            </>
          )}
          {!nativeSelected && tab === "cases" && (
            <div className="investigations">
              <section className="panel">
                <h2 ref={queueHeading} tabIndex={-1}>
                  Case queue
                </h2>
                <label>
                  Status filter
                  <select
                    value={filter}
                    onChange={(e) => {
                      setFilter(e.target.value);
                      setOffset(0);
                    }}
                  >
                    <option value="">All statuses</option>
                    {[
                      "open",
                      "investigating",
                      "action_recorded",
                      "awaiting_verification",
                      "escalated",
                      "closed",
                    ].map((s) => (
                      <option key={s} value={s}>
                        {words(s)}
                      </option>
                    ))}
                  </select>
                </label>
                {cases === null ? (
                  <p>Loading cases…</p>
                ) : cases.items.length ? (
                  cases.items.map((item) => (
                    <button
                      key={item.id}
                      className={"caseitem " + (item.id === caseId ? "selected" : "")}
                      onClick={() => open(item.id)}
                    >
                      <b>{item.summary}</b>
                      {item.starts_at && <small>{date(item.starts_at)}</small>}
                      <span>
                        {words(item.status)} · {item.origin}
                      </span>
                      <small>{item.owner ?? "Unassigned"}</small>
                    </button>
                  ))
                ) : (
                  <p>No cases match this filter.</p>
                )}
                <div className="pagination">
                  <button
                    className="secondary"
                    disabled={!offset}
                    onClick={() => setOffset((o) => Math.max(0, o - 25))}
                  >
                    Previous
                  </button>
                  <span>{cases?.total ?? 0}</span>
                  <button
                    className="secondary"
                    disabled={!cases || offset + 25 >= cases.total}
                    onClick={() => setOffset((o) => o + 25)}
                  >
                    Next
                  </button>
                </div>
                {canWrite && role !== "reviewer" && (
                  <div className="manual">
                    <label>
                      Manual investigation summary
                      <input value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={2000} />
                    </label>
                    <button disabled={busy || !summary.trim()} onClick={() => create()}>
                      Create case
                    </button>
                  </div>
                )}
              </section>
              <section className="panel">
                <div className="case-heading">
                  <h2 ref={detailHeading} tabIndex={-1}>
                    Investigation detail
                  </h2>
                  {caseId && (
                    <button
                      className="secondary queue-return"
                      onClick={() => focusHeading(queueHeading.current)}
                    >
                      Back to case queue
                    </button>
                  )}
                </div>
                {!c ? (
                  <p>{caseId ? "Loading case…" : "Select a case to view evidence and actions."}</p>
                ) : (
                  <>
                    <div className="heading">
                      <h3>{c.summary}</h3>
                      {!!chat && !verified() && c.origin === "automatic" && c.status !== "closed" && (
                        <button onClick={() => setTab("studio")}>Review in operator mode</button>
                      )}
                      <span className="state">{words(c.status)}</span>
                    </div>
                    {c.starts_at && (
                      <p>
                        {date(c.starts_at)} – {date(c.ends_at)}
                      </p>
                    )}
                    {!verified() && detail?.evaluations.length === 1 && (
                      <p>
                        Recorded {words(detail.evaluations[0].metric)} ·{" "}
                        {fmt(detail.evaluations[0].value, c.metric !== "stop_count")} against a{" "}
                        {fmt(detail.evaluations[0].threshold, c.metric !== "stop_count")} sample limit
                      </p>
                    )}
                    <p>
                      Owner: {c.owner ?? "Unassigned"} · Version {c.row_version} · {c.origin}
                    </p>
                    {c.recurrence_of && (
                      <p>
                        Recurrence of{" "}
                        <button className="link" onClick={() => open(c.recurrence_of!)}>
                          {c.recurrence_of}
                        </button>
                      </p>
                    )}
                    {workspace?.mode !== "private-dev" && (
                      <AgentPanel
                        key={c.id + "-" + role + "-" + c.row_version}
                        caseId={c.id}
                        caseVersion={c.row_version}
                        caseStatus={c.status}
                        role={role}
                        owner={c.owner}
                        actor={workspace?.actors[role]}
                        writeEnabled={canWrite}
                        onCaseChange={() => setRefresh((r) => r + 1)}
                        onRecommendation={setNote}
                      />
                    )}
                    {canWrite &&
                      role === "operator" &&
                      c.owner !== workspace?.actors.operator &&
                      !["closed", "escalated"].includes(c.status) && (
                        <p className="muted">
                          Only the assigned operator or manager can update this investigation.
                        </p>
                      )}
                    {allowed.includes("approve") && !detail!.verification_candidates.length && (
                      <p className="coverage-warning" role="status">
                        {c.metric==="quality_defect_percent" || c.metric==="stop_count" ? "Waiting for two consecutive, verified windows after the action. Escalate if evidence is missing." : "No eligible post-action report. Add a note and escalate for human review."}
                      </p>
                    )}
                    {!!allowed.length && (
                      <div className="commands">
                        {allowed.includes("assign") && (
                          <label>
                            Assign owner
                            <select value={owner} onChange={(e) => setOwner(e.target.value)}>
                              {verified() ? (
                                <>
                                  <option value="">Select authorized owner</option>
                                  {workspace?.owners
                                    ?.filter((o) => o.equipment_ids.includes(selected))
                                    .map((o) => (
                                      <option key={o.oid} value={o.oid}>
                                        {o.actor}
                                      </option>
                                    ))}
                                </>
                              ) : (
                                <>
                                  <option value="demo-operator">Demo operator</option>
                                  <option value="demo-manager">Demo manager</option>
                                </>
                              )}
                            </select>
                          </label>
                        )}
                        <label>
                          Action / review note
                          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
                        </label>
                        {(allowed.includes("approve") || allowed.includes("reject")) && (
                          <label>
                            Post-action report
                            <select value={evidenceRef} onChange={(e) => setEvidenceRef(e.target.value)}>
                              <option value="">Select verified report</option>
                              {detail!.verification_candidates.map((v) => (
                                <option key={v.report_id} value={v.report_id}>
                                  {date(v.starts_at)} · {fmt(v.value, c.metric !== "stop_count")} / {fmt(v.threshold, c.metric !== "stop_count")} ·{" "}
                                  {v.passed ? "passes" : "fails"}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        {allowed.includes("record_action") && (
                          <label>
                            Action effective time (UTC, historical demo)
                            <input
                              type="datetime-local"
                              value={effectiveAt}
                              onChange={(e) => setEffectiveAt(e.target.value)}
                            />
                            <small>
                              {c.ends_at
                                ? "Defaults to the end of the original breach window."
                                : "Enter the action time before recording a manual case action."}
                            </small>
                          </label>
                        )}
                        <div className="buttons">
                          {allowed.map((op) => (
                            <button
                              key={op}
                              disabled={
                                busy ||
                                (op === "record_action" && !c.ends_at && !effectiveAt) ||
                                (op === "assign" && !owner) ||
                                (["record_action", "approve", "reject", "escalate", "resume"].includes(op) &&
                                  !note.trim()) ||
                                (["approve", "reject"].includes(op) && !evidenceRef.trim())
                              }
                              onClick={() => action(op)}
                            >
                              {words(op)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <h3>Evidence</h3>
                    {detail!.evidence.length ? (
                      detail!.evidence.map((e, i) => (
                        <p className="event" key={i}>
                          {String(e.metric)} · {fmt(e.value as Num, true)} · source{" "}
                          <span className="mono">{String(e.source_id)}</span>
                        </p>
                      ))
                    ) : (
                      <p>No metric evidence attached.</p>
                    )}
                    <h3>Corrective actions</h3>
                    {detail!.actions.length ? (
                      detail!.actions.map((a, i) => (
                        <p className="event" key={i}>
                          {String(a.description)} · {String(a.actor)}
                        </p>
                      ))
                    ) : (
                      <p>No actions recorded.</p>
                    )}
                    <h3>Measured verification</h3>
                    {detail!.verifications.length ? (
                      detail!.verifications.map((v, i) => (
                        <p key={i} className="event">
                          {fmt(v.value as Num, c.metric !== "stop_count")} versus {fmt(v.threshold as Num, c.metric !== "stop_count")} ·{" "}
                          {v.passed ? "passed" : "failed"} · {v.evaluations ? "two windows, last shown" : "report"} {String(v.report_id)}
                        </p>
                      ))
                    ) : (
                      <p>No measured verification recorded.</p>
                    )}
                    <h3>Audit history</h3>
                    {detail!.audit.map((a, i) => (
                      <p className="event" key={i}>
                        {words(String(a.event_type))} · {String(a.actor)} · {date(String(a.created_at))}
                        <ReviewOutcome entry={a} />
                      </p>
                    ))}
                  </>
                )}
              </section>
            </div>
          )}
          {tab !== "assistant" && (
            <footer>
              {nativeSelected
                ? "Native evidence review · No production control or operational actions"
                : "Synthetic data only · No live connection."}
            </footer>
          )}
        </main>
        {chat && current && range && (
          <Assistant
            azure={canWrite && !verified() && workspace?.assistant_azure === true}
            shiftRole={verified() ? undefined : role}
            key={[selected, range.start, range.end, role, refresh].join("/")}
            items={equipment}
            current={current}
            range={range}
            factoryCodes={tab === "factory" ? factoryCodes : undefined}
            drawer={drawer}
            full={tab === "assistant"}
            close={() => setDrawer(false)}
            navigate={setTab}
            jump={(id, page, selection) => {
              compare(selection);
              if (page !== "factory") choose(id, true);
              setTab(page);
            }}
            review={(id) => {
              setDrawer(false);
              open(id);
            }}
            activeCase={c}
            guidance={
              c &&
              tab === "assistant" && (
                <AgentPanel
                  key={c.id + "-" + role + "-" + c.row_version}
                  caseId={c.id}
                  caseVersion={c.row_version}
                  caseStatus={c.status}
                  role={role}
                  owner={c.owner}
                  actor={workspace?.actors[role]}
                  writeEnabled={canWrite}
                  onCaseChange={() => setRefresh((r) => r + 1)}
                  onRecommendation={(v) => {
                    setNote((n) => (n ? n + "\n" + v : v));
                    open(c.id);
                  }}
                />
              )
            }
            canDraft={canWrite && role !== "reviewer" && !busy && !summary.trim()}
            create={async (draft) => {
              setDrawer(false);
              await create(draft);
            }}
          />
        )}
      </div>
    </div>
    </ShiftWatch>
  );
}
function Gate() {
  const [ready, setReady] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    boot
      .then((ok) => {
        if (active) {
          setReady(ok);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setError("Authentication configuration unavailable");
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);
  if (ready) return <App />;
  if (loading && !verified()) return <Startup />;
  async function login() {
    setLoading(true);
    setError("");
    try {
      await signIn();
      setReady(true);
    } catch {
      setError("Sign-in failed. Verify your authorized account.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <main>
      <section className="panel">
        <h1>Waste intelligence</h1>
        <p>Authenticated workspace. Sign in with your authorized account.</p>
        {error && <p role="alert">{error}</p>}
        {loading ? (
          <p role="status">Preparing authentication…</p>
        ) : verified() ? (
          <button onClick={login}>Sign in with Microsoft</button>
        ) : (
          <p>Workspace unavailable.</p>
        )}
      </section>
    </main>
  );
}
const boot = initialize();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Gate />
  </StrictMode>,
);
