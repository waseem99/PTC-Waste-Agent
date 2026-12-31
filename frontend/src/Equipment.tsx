import {EquipmentViews, type Atlas} from "./EquipmentViews";
import { LayoutView } from "./LayoutView";
import type { Tracked } from "./coordination";
import type { Notes } from "./partnership";
import { StandardCheck, stationStatus } from "./ReviewFlow";
import { useState, useEffect } from "react";
import { ArrowRight, CheckCircle2, AlertTriangle, Mic } from "lucide-react";
import { useVoice } from "./Voice";

// Illustrative training references, deliberately independent of the approved case library.
export const stations = [
  {
    name: "Tube folders",
    label: "Drag torque",
    unit: "Nm",
    min: 2.6,
    max: 3.8,
    hint: "Does the sample record show buildup or drag?",
    review: "Check the recorded condition with the process lead.",
  },
  {
    name: "Traction belt",
    label: "Belt gap",
    unit: "mm",
    min: 0.6,
    max: 1,
    hint: "Does the recorded gap match this sample?",
    review: "Ask maintenance to verify the gap reading and sample ID.",
  },
  {
    name: "Knife unit",
    label: "Channel 2 cut offset",
    unit: "mm",
    min: 0,
    max: 0.25,
    hint: "Use the absolute cut offset on the channel 2 sample.",
    review: "Refer the sample for an independent cut alignment check.",
  },
  {
    name: "Weld station",
    label: "Weld width",
    unit: "mm",
    min: 5.5,
    max: 6.5,
    hint: "Use the measured width of the sample seal.",
    review: "Refer the sample to Quality for a seal-width check.",
  },
];
export type Reading = {
  index: number;
  value: number | null;
  state: "Within range" | "Outside range" | "Unknown";
  at: string;
};
export function parseReading(raw: string) {
  const s = raw.trim();
  if (!/^(?:0|[1-9]\d{0,2})(?:\.\d{1,3})?$/.test(s)) return null;
  return Number(s);
}
function Schematic({ index, choose, notes }: { notes: Notes; index: number; choose: (i: number) => void }) {
  return (
    <svg
      role="group"
      aria-label="Four-station training schematic"
      className="ah-machine"
      viewBox="0 0 720 318"
    >
      <defs>
        <linearGradient id="ah-steel" x2="0" y2="1">
          <stop stopColor="#d9eaf6" />
          <stop offset=".18" stopColor="#7795ab" />
          <stop offset=".46" stopColor="#263e56" />
          <stop offset=".67" stopColor="#a8c2d0" />
          <stop offset="1" stopColor="#30495e" />
        </linearGradient>
        <pattern id="ah-grid" width="22" height="22" patternUnits="userSpaceOnUse">
          <path d="M22 0H0V22" stroke="#365670" fill="none" opacity=".32" />
        </pattern>
      </defs>
      <rect width="720" height="318" fill="url(#ah-grid)" />
      <g stroke="#5f8198" strokeWidth="2" fill="#132739">
        <path d="M28 246H692V265H28ZM45 266H104V282H45ZM616 266H675V282H616Z" />
        <path d="M45 234V120H68V109H650V120H674V234Z" fill="#0c1926" />
        <path d="M45 132H674M45 219H674" strokeWidth="6" />
        <path d="M7 174H706" stroke="#52e6e0" strokeWidth="10" />
        <path d="M7 174H706" stroke="#102736" strokeDasharray="9 12" className="ah-flow" />
      </g>
      {stations.map((s, i) => (
        <g
          key={s.name}
          role="button"
          aria-label={"Select " + s.name}
          aria-pressed={i === index}
          tabIndex={0}
          transform={"translate(" + (101 + 172 * i) + " 0)"}
          onClick={() => choose(i)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              choose(i);
            }
          }}
          data-result={stationStatus(notes, i)}
          style={{
            color:
              stationStatus(notes, i) === "Not checked"
                ? index === i
                  ? "#ffc066"
                  : "#8daec7"
                : "var(--signal)",
            cursor: "pointer",
          }}
        >
          <rect
            x="-80"
            y="8"
            width="160"
            height="290"
            rx="12"
            fill="currentColor"
            opacity={index === i ? 0.15 : stationStatus(notes, i) !== "Not checked" ? 0.06 : 0}
          />
          <text x="0" y="32" textAnchor="middle" fontSize="16" fill="currentColor" fontWeight="600">
            {s.name}
          </text>
          <path d="M0 71V100" stroke="currentColor" strokeDasharray="3 3" strokeWidth="2" />
          <circle cy="59" r="14" fill={index === i ? "currentColor" : "#142237"} stroke="currentColor" />
          <text
            y="65"
            textAnchor="middle"
            fontWeight="700"
            fontSize="16"
            fill={index === i ? "#0d1b2d" : "white"}
          >
            {i + 1}
          </text>
          <g stroke="currentColor" strokeWidth="2" fill="url(#ah-steel)">
            {i === 0 ? (
              <>
                <path d="M-58 128L34 151H60V168H-58ZM-58 222L34 197H60V181H-58Z" />
                <path d="M-40 137V166M-26 141V166M-40 213V183M-26 211V183" />
                {[-1, 1].map((n) => (
                  <circle key={n} cx="39" cy={174 + n * 33} r="14" />
                ))}
              </>
            ) : i === 1 ? (
              <>
                {[151, 197].map((y) => (
                  <g key={y}>
                    <rect x="-67" y={y - 16} width="134" height="32" rx="16" fill="#213a4d" />
                    {[-49, 0, 49].map((x) => (
                      <g key={x}>
                        <circle cx={x} cy={y} r="12" />
                        <circle cx={x} cy={y} r="4" fill="#14283a" />
                      </g>
                    ))}
                    <path d={"M-42 " + (y - 12) + "h84"} strokeDasharray="4 4" />
                  </g>
                ))}
              </>
            ) : i === 2 ? (
              <>
                <circle cy="156" r="48" />
                <circle cy="156" r="34" fill="#233b52" />
                {[0, 90, 180, 270].map((a) => (
                  <path key={a} transform={"rotate(" + a + " 0 156)"} d="M0 156L-8 116L12 120Z" />
                ))}
                <circle cy="156" r="10" />
                <path d="M-47 219H47L35 208H-35Z" />
              </>
            ) : (
              <>
                {[1, -1].map((n) => (
                  <g key={n} transform={"translate(0 174) scale(1 " + n + ")"}>
                    <rect x="-43" y="28" width="86" height="35" rx="4" />
                    <path d="M-54 7H54V28H-54Z" />
                    <path d="M-45 13H45" strokeDasharray="4 3" stroke="#593f28" strokeWidth="7" />
                  </g>
                ))}
              </>
            )}
          </g>
          {index === i && (
            <rect
              x="-73"
              y="96"
              width="146"
              height="148"
              rx="9"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeDasharray="7 4"
            />
          )}
        </g>
      ))}
    </svg>
  );
}
export function Equipment({
  name,
  history,
  notes,
  edit: change,
  linked,
  record, atlas,library,
}: {
  atlas:Atlas;library?:()=>void;
  name: string;
  history: Reading[];
  notes: Notes;
  edit: (patch: Partial<Notes>) => void;
  linked?: Tracked;
  record: (r: Reading) => void;
}) {
  const index = notes.station;
  const [solid,showSolid]=useState(false);
  const [training,diagram]=useState(false);
  const [raw, set] = useState(""),
    [editing, edit] = useState(false);
  const voice = useVoice();
  useEffect(() => {
    const stopHidden = () => {
      if (document.hidden) voice.stop();
    };
    document.addEventListener("visibilitychange", stopHidden);
    return () => document.removeEventListener("visibilitychange", stopHidden);
  }, []);
  const s = stations[index],
    value = parseReading(raw);
  const latest = stations.map((_, i) => history.filter((r) => r.index === i).at(-1));
  const result = latest[index];
  const all = latest.every((r) => r?.state === "Within range");
  function reset(i: number) {
    voice.stop();
    change({ station: i });
    set("");
    edit(false);
  }
  function check(n: number | null) {
    voice.stop();
    record({
      index,
      value: n,
      state: n === null ? "Unknown" : n < s.min || n > s.max ? "Outside range" : "Within range",
      at: new Date().toISOString(),
    });
    set("");
    edit(false);
  }
  const target = (s.min === 0 ? "≤ " + s.max : s.min.toFixed(1) + " – " + s.max.toFixed(1)) + " " + s.unit;
  const prompt = s.label + " · " + target + ". " + s.hint;
  const advice =
    result?.state === "Unknown"
      ? "Escalate for an independent reading."
      : result?.state === "Outside range"
        ? s.review + " Recheck before proceeding."
        : "Continue to the next sample check.";
  return (
    <div className="ah-repair">
      <div>
        <div className="ah-kicker">{name} / Process schematic</div>
        <div className="layout123">
          {atlas.current&&<><button type="button" aria-pressed={!solid&&!training} onClick={()=>{showSolid(false);diagram(false)}}>Machine views</button>
          <button type="button" aria-pressed={!solid&&training} onClick={()=>{showSolid(false);diagram(true)}}>Training schematic</button></>}
          <button type="button" aria-pressed={solid} onClick={()=>showSolid(!solid)}>{solid ? "Show schematic" : "Explore 3D layout"}</button></div>
        {atlas.current&&!training&&!solid ? <EquipmentViews atlas={atlas} machine={name} library={library} stations={stations.map(s=>s.name)} index={index} choose={reset}/> : solid ? <LayoutView stations={stations.map(s=>s.name)} selected={index} choose={reset}/> : <Schematic notes={notes} index={index} choose={reset} />}
        <div className="joint-detail" data-result={stationStatus(notes, index)}>
          <svg viewBox="0 0 140 68" role="img" aria-label={s.name + " sample detail"}>
            <rect x="1" y="1" width="138" height="66" rx="9" fill="#07131f" />
            {index === 0 ? (
              <>
                <path d="M12 12L108 25V43L12 56Z" stroke="#8babc4" fill="#25415a" />
                <circle cx="28" cy="34" r="14" stroke="currentColor" strokeWidth="4" fill="#07131f" />
                <path d="M57 34H131" stroke="currentColor" strokeWidth="5" />
              </>
            ) : index === 1 ? (
              <>
                <rect x="10" y="8" width="120" height="16" rx="8" fill="#526e86" />
                <rect x="10" y="44" width="120" height="16" rx="8" fill="#526e86" />
                <path
                  d="M69 24V44M62 27L69 24L76 27M62 41L69 44L76 41"
                  stroke="currentColor"
                  fill="none"
                  strokeWidth="2"
                />
              </>
            ) : index === 2 ? (
              <>
                <path d="M12 46H129V56H12ZM65 9H89L69 42H65Z" fill="#7993a9" />
                <path d="M67 8V61M79 8V61" stroke="currentColor" strokeDasharray="3 2" strokeWidth="2" />
              </>
            ) : (
              <>
                <rect x="13" y="12" width="112" height="44" rx="5" fill="#2c455f" />
                <path d="M55 12V56M77 12V56" stroke="currentColor" strokeWidth="3" />
                <path d="M55 33H77" stroke="currentColor" strokeDasharray="3 2" />
              </>
            )}
          </svg>
          <div>
            <b>{s.label}</b>
            <small>
              {stationStatus(notes, index)} · {target}
            </small>
          </div>
        </div>
        <div className="ah-parts" role="group" aria-label="Training station heat map">
          {stations.map((x, i) => (
            <button
              data-result={stationStatus(notes, i)}
              key={x.name}
              aria-pressed={i === index}
              onClick={() => reset(i)}
            >
              <b>
                {i + 1} · {x.name}
              </b>
              <span>{x.label}</span>
              <small>{stationStatus(notes, i)}</small>
              <strong className={latest[i] && latest[i]?.state !== "Within range" ? "ah-hot" : ""}>
                {latest[i]?.value != null ? latest[i]?.value + " " + x.unit : latest[i]?.state || "Pending"}
              </strong>
            </button>
          ))}
        </div>
      </div>
      <div className="ah-instrument">
        <div className="ah-kicker">Forge / Check {index + 1} of 4</div>
        <h2>{s.label}</h2>
        {atlas.current&&<p><b>{s.name}</b> · Training check. The inspection point on the machine is unconfirmed.</p>}
        <small>Training reference · Verify locally</small>
        <br />
        <strong className="ah-ref">{target}</strong>
        <p>{s.hint}</p>
        <StandardCheck task={linked} n={notes} i={index} edit={change} next={() => reset((index + 1) % 4)} />
        {result && !editing ? (
          <>
            <div role="status" className={"ah-verdict " + (result.state === "Within range" ? "" : "ah-warn")}>
              {result.state === "Within range" ? <CheckCircle2 /> : <AlertTriangle />}
              <b>
                {result.value !== null && result.value + " " + s.unit + " · "}
                {result.state}
              </b>
            </div>
            <p>
              {all
                ? "Independent review required. Compare two subsequent reports before assessing improvement."
                : advice}
            </p>
            <div className="ah-controls">
              <button
                onClick={() => {
                  voice.stop();
                  edit(true);
                }}
              >
                Recheck
              </button>
              {result.state === "Within range" && !all && (
                <button
                  className="ah-primary"
                  onClick={() =>
                    reset(
                      stations
                        .map((_, i) => (i + index + 1) % 4)
                        .find((i) => latest[i]?.state !== "Within range")!,
                    )
                  }
                >
                  Next check
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (value !== null) check(value);
            }}
          >
            <div className="ah-entry">
              <input
                aria-label="Training reading"
                autoComplete="off"
                inputMode="decimal"
                placeholder={"Value in " + s.unit}
                value={raw}
                onChange={(e) => {
                  voice.stop();
                  set(e.target.value);
                }}
              />
              <button
                type="button"
                aria-label="Dictate reading"
                onClick={() => (voice.listening ? voice.stop() : voice.dictate(set))}
              >
                <Mic size={17} />
              </button>
            </div>
            {raw && value === null && (
              <p role="alert">Use a positive number or zero, up to three decimal places. Omit units.</p>
            )}
            <button className="ah-primary" disabled={value === null}>
              Check reading
            </button>
          </form>
        )}
        <div className="ah-controls">
          <button onClick={() => check(null)}>Reading unavailable</button>
          <button
            onClick={() =>
              voice.playing
                ? voice.stop()
                : voice.speak(
                    prompt +
                      " " +
                      (result && !editing ? (all ? "Independent review required." : advice) : ""),
                    true,
                  )
            }
          >
            {voice.playing ? "Stop audio" : "Read check"}
          </button>
        </div>
        <small role="status">{voice.listening ? "Listening locally…" : voice.notice}</small>
      </div>
    </div>
  );
}
