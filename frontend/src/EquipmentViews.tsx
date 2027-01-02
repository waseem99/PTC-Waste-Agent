import { useEffect, useState } from "react";
import { ArrowRight, ZoomIn, ZoomOut, Crosshair, Download } from "lucide-react";
import "./equipment-views.css";

import {
  areaTransform,
  cleanName,
  componentFor,
  describe,
  inspectionMap,
  type Area,
  type Point,
  type View,
} from "./inspectionMap";
export { cleanName } from "./inspectionMap";

const base = "/api/v1/studio/equipment-views";
export function AreaBox({ area }: { area: Area & { name: string } }) {
  return (
    <div
      aria-label={"Illustrative area for " + area.name}
      role="img"
      className="eqv-area"
      style={{
        left: area.x * 100 + "%",
        top: area.y * 100 + "%",
        width: area.width * 100 + "%",
        height: area.height * 100 + "%",
      }}
    />
  );
}
type Markers = Record<string, Record<string, Point>>;
export function useEquipmentCatalog() {
  const [views, load] = useState<View[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    fetch(base, {
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!controller.signal.aborted && data?.views?.length === 7)
          load(data.views);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return views;
}
export function useEquipmentViews(machine: string, views: View[]) {
  const [key, view] = useState("front");
  const [focus, select] = useState("");
  const [marks, mark] = useState<Markers>({});
  useEffect(() => {
    view("front");
    select("");
    mark({});
  }, [machine]);
  const current = views.find((v) => v.key === key);
  const map = inspectionMap(views, machine);
  function locate(name: string, inspection = false) {
    const component = map.component(name);
    if (component && map.drawing) {
      view(map.drawing.key);
      select(component.name);
      return true;
    }
    if (map.mapped && (inspection || componentFor(map.mapped, name)))
      return false;
    const match = (f: { name: string }) =>
      cleanName(f.name) === cleanName(name);
    const v = [current, ...views].find((item) => item?.features.some(match));
    if (v) {
      view(v.key);
      select(v.features.find(match)!.name);
      return true;
    }
    const area = views
      .find((v) => v.key === "wireframe")
      ?.reviewAreas?.find(match);
    if (!area || map.mapped) return false;
    view("wireframe");
    select(area.name);
    return true;
  }
  function change(v: View) {
    view(v.key);
    if (
      map.component(focus) ||
      (!v.features.some((f) => f.name === focus) &&
        !v.reviewAreas?.some((a) => a.name === focus))
    )
      select("");
  }
  function command(text: string) {
    if (!current) return false;
    const q = cleanName(text)
      .replace(/[?!.]+$/, "")
      .replace(
        /^(?:please )?(?:(?:show|open|display|find|locate|view|inspect)(?: me)?|where is)(?: the)? /,
        "",
      );
    const v = views.find((v) =>
      [
        cleanName(v.key),
        cleanName(v.title),
        cleanName(v.key) + " view",
        cleanName(v.title) + " view",
      ].includes(q),
    );
    if (v) {
      change(v);
      return true;
    }
    return (
      [
        "machine schematic",
        "machine views",
        "equipment views",
        "equipment schematic",
        "machine layout",
      ].includes(q) || locate(q)
    );
  }
  return {
    views,
    current,
    change,
    focus,
    select,
    locate,
    map,
    command,
    marks,
    mark,
  };
}
export type Atlas = ReturnType<typeof useEquipmentViews>;
type Options = {
  atlas: Atlas;
  machine: string;
  library?: () => void;
  stations?: string[];
  index?: number;
  choose?: (n: number) => void;
};
export function EquipmentViews({
  atlas: a,
  machine,
  library,
  stations,
  index = 0,
  choose,
}: Options) {
  const [failed, fail] = useState("");
  const [zoom, enlarge] = useState(false);
  const [mode, setMode] = useState<"explore" | "clean" | "mark">("explore");
  const v = a.current;
  if (!v) return null;
  const marking = mode === "mark" && !!stations;
  const plain = mode === "clean";
  const components =
    v === a.map.drawing ? v.componentMap?.components : undefined;
  const component =
    (!marking && components?.find((c) => c.name === a.focus)) || undefined;
  const selected = marking
    ? index
    : component
      ? -1
      : v.features.findIndex((f) => f.name === a.focus);
  const name = marking ? stations[index] : a.focus;
  const marks = a.marks[v.key] || {};
  const points = marking ? stations.map((n) => marks[n]) : v.features;
  const area = marking
    ? undefined
    : component
      ? component.area
        ? { ...component.area, name }
        : undefined
      : v.reviewAreas?.find((item) => item.name === name);
  const point = area
    ? { x: area.x + area.width / 2, y: area.y + area.height / 2 }
    : points[selected];
  const title = machine + " · " + v.title;
  const broken = failed === v.key;
  const pick = (i: number) => {
    if (marking) choose?.(i);
    else a.locate(v.features[i].name);
  };
  function mark(p?: Point) {
    const next = { ...marks };
    if (p) next[name] = p;
    else delete next[name];
    a.mark({ ...a.marks, [v!.key]: next });
  }
  function download() {
    const points = Object.fromEntries(
      Object.entries(a.marks).map(([k, values]) => [
        k,
        Object.fromEntries(
          Object.entries(values).map(([n, p]) => [
            n,
            [Math.round(p.x * 1254), Math.round(p.y * 1254)],
          ]),
        ),
      ]),
    );
    const data = {
      machine,
      status: "Draft only. Requires equipment owner review.",
      units: "1254 square pixels from top left",
      points,
    };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    link.download = "station-review-" + machine + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  }
  const zoomed = zoom && !marking && !plain && !!point;
  return (
    <section className="eqv" aria-label="Machine views">
      <div className="eqv-heading">
        <strong>{title}</strong>
        <span>
          Illustrative · {a.views.indexOf(v) + 1} / {a.views.length}
        </span>
      </div>
      <div className="eqv-toolbar">
        <button
          type="button"
          aria-pressed={mode === "explore"}
          onClick={() => setMode("explore")}
        >
          Features
        </button>
        {stations && (
          <button
            type="button"
            aria-pressed={marking}
            onClick={() => {
              setMode("mark");
              enlarge(false);
            }}
          >
            <Crosshair size={14} /> Mark stations
          </button>
        )}
        <button
          type="button"
          aria-pressed={plain}
          onClick={() => setMode("clean")}
        >
          Image only
        </button>
        {!marking && !plain && (
          <button
            type="button"
            disabled={!point || broken}
            onClick={() => enlarge(!zoomed)}
          >
            {zoomed ? <ZoomOut size={15} /> : <ZoomIn size={15} />}
            {zoomed ? "Fit" : "Zoom"}
          </button>
        )}
      </div>
      {!plain && (
        <div
          className="eqv-features"
          role="group"
          aria-label={marking ? "Draft station positions" : "Visible features"}
        >
          {(marking ? stations : v.features.map((f) => f.name)).map((s, i) => (
            <button
              type="button"
              disabled={
                !marking &&
                !!componentFor(a.map.mapped, s) &&
                !a.map.component(s)
              }
              key={s}
              aria-pressed={i === selected}
              onClick={() => pick(i)}
            >
              {s}
            </button>
          ))}
        </div>
      )}
      {!marking && !plain && components && (
        <label className="eqv-areas">
          Inspection component
          <select
            aria-label="Inspection component"
            value={component?.name ?? ""}
            onChange={(e) => {
              enlarge(false);
              a.select(e.target.value);
            }}
          >
            <option value="">Overview</option>
            {components.map((item) => (
              <option key={item.name}>{item.name}</option>
            ))}
          </select>
          {component && describe[component.status]}
        </label>
      )}
      {!marking && !plain && !components && v.reviewAreas && (
        <label className="eqv-areas">
          Illustrative area
          <select
            aria-label="Illustrative area"
            value={area?.name || ""}
            onChange={(e) => {
              enlarge(false);
              a.select(e.target.value);
            }}
          >
            <option value="">Select component</option>
            {v.reviewAreas.map((item) => (
              <option key={item.name}>{item.name}</option>
            ))}
          </select>{" "}
          · Confirm location on site
        </label>
      )}
      <div className="eqv-field">
        {broken ? (
          <div className="eqv-error" role="alert">
            Illustration unavailable. Select another view or the training
            schematic.
          </div>
        ) : (
          <div className="eqv-square">
            <div
              className="eqv-canvas"
              style={
                zoomed
                  ? area
                    ? areaTransform(area)
                    : {
                        transformOrigin:
                          100 * point.x + "% " + 100 * point.y + "%",
                        transform: "scale(1.85)",
                      }
                  : undefined
              }
            >
              <img
                key={v.key}
                src={base + "/" + v.key}
                alt={title + " illustration"}
                draggable={false}
                onError={() => fail(v.key)}
              />
              {marking && (
                <button
                  type="button"
                  className="eqv-place"
                  aria-label={"Place draft point for " + name}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    const clamp = (v: number) =>
                      Math.min(1253 / 1254, Math.max(0, v));
                    mark(
                      e.detail
                        ? {
                            x: clamp((e.clientX - r.left) / r.width),
                            y: clamp((e.clientY - r.top) / r.height),
                          }
                        : { x: 0.5, y: 0.5 },
                    );
                  }}
                />
              )}
              {!plain && area && <AreaBox area={area} />}
              {!plain && !area && point && (
                <svg
                  viewBox="0 0 100 100"
                  className="eqv-line"
                  aria-hidden="true"
                >
                  <path
                    d={`M${12.5 + 25 * selected} 0 V3 H${100 * point.x} V${Math.max(3, 100 * point.y - 3.6)}`}
                    fill="none"
                    stroke="#ffbc46"
                    strokeWidth=".32"
                  />
                </svg>
              )}
              {!plain &&
                !area &&
                !component &&
                points.map(
                  (p, i) =>
                    p &&
                    (marking ||
                      !componentFor(a.map.mapped, v.features[i].name)) &&
                    (!zoomed || i === selected) && (
                      <button
                        type="button"
                        key={i}
                        className="eqv-dot"
                        aria-pressed={i === selected}
                        style={{ left: p.x * 100 + "%", top: p.y * 100 + "%" }}
                        aria-label={
                          "Highlight " +
                          (marking ? stations[i] : v.features[i].name)
                        }
                        onClick={() => pick(i)}
                      />
                    ),
                )}
            </div>
          </div>
        )}
      </div>
      <div className="eqv-angles" role="group" aria-label="Choose machine view">
        {a.views.map((item) => (
          <button
            type="button"
            key={item.key}
            aria-pressed={v.key === item.key}
            onClick={() => {
              a.change(item);
              fail("");
              enlarge(false);
            }}
          >
            {item.title}
          </button>
        ))}
      </div>
      {!plain && (
        <div className="eqv-caption" aria-live="polite">
          {marking ? (
            <>
              <span>
                <b>{name}</b> ·{" "}
                {point
                  ? "Draft marker. Select another spot to move it."
                  : "Select a point on the drawing."}{" "}
                Save the draft before leaving this line. No effect on readings
                or actions.
              </span>
              <button type="button" onClick={() => mark()} disabled={!point}>
                Clear point
              </button>
              <button
                type="button"
                disabled={
                  !Object.values(a.marks).some((m) => Object.keys(m).length)
                }
                onClick={download}
              >
                <Download size={14} />
                Save draft
              </button>
            </>
          ) : (
            <>
              <span>
                {name ? (
                  <>
                    <b>{name}</b> selected.{" "}
                  </>
                ) : (
                  "Select a visible feature. "
                )}
                {component
                  ? describe[component.status] +
                    ". Confirm the component before checking."
                  : "Inspection positions require site confirmation."}
              </span>
              {library && (
                <button type="button" onClick={library}>
                  Check Action library <ArrowRight size={14} />
                </button>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
