import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import type { Equipment } from "./main";
import { useTeam } from "./teamFeed";
import { useFloor } from "./floor";
import { observe, type History, type Incident } from "./incidents";
import "./shift-watch.css";

const idle = { lines: {}, warning: 0, aligned: false };
const empty: Equipment[] = [];
function useShift(role: string, enabled: boolean, items: Equipment[]) {
  const team = useTeam(role, enabled);
  const [cut, reduce] = useState(20);
  const floor = useFloor(team.data || idle, team.data ? items : empty, cut);
  const [history, setHistory] = useState<History>({});
  const live = observe(
    history,
    floor,
    team.data?.warning || 0,
    team.data?.critical || Infinity,
  );
  const stamp = JSON.stringify(live.next);
  useEffect(() => {
    if (stamp !== JSON.stringify(history)) setHistory(live.next);
  }, [stamp]);
  const [request, jump] = useState("");
  const [handled, acknowledge] = useState("");
  const dismissed = useRef<string[]>([]);
  const identity = live.alerts
    .map((a) => a.id)
    .sort()
    .join("|");
  const missing =
    team.error || !!live.held.length || (!live.complete && floor.ready);
  return {
    team,
    floor,
    cut,
    reduce,
    ...live,
    request,
    jump,
    handled,
    acknowledge,
    dismissed,
    identity,
    missing,
  };
}
type Shift = ReturnType<typeof useShift>;
const Context = createContext<Shift | null>(null);
export function useWatch() {
  const value = useContext(Context);
  if (!value) throw Error("Missing shift context");
  return value;
}

export function ShiftWatch({
  children,
  role,
  enabled,
  items,
  go,
  operator,
}: {
  children: ReactNode;
  role: string;
  enabled: boolean;
  items: Equipment[];
  go: () => void;
  operator: boolean;
}) {
  const watch = useShift(role, enabled, items);
  const top = watch.team.error ? undefined : watch.alerts[0];
  return (
    <Context.Provider value={watch}>
      {children}
      {enabled &&
        operator &&
        (top || watch.missing || watch.checking.length > 0) && (
          <aside className="floor-badge" aria-live="polite">
            {top ? (
              <button
                type="button"
                aria-label={"Open shift alerts · " + top.label}
                onClick={() => {
                  watch.jump(top.id);
                  go();
                }}
              >
                {top.label}
                {watch.alerts.length > 1
                  ? " · +" + (watch.alerts.length - 1)
                  : ""}{" "}
                →
              </button>
            ) : (
              <span>
                {watch.missing ? "Shift data incomplete" : "Recovery · 1 of 2"}
              </span>
            )}
          </aside>
        )}
    </Context.Provider>
  );
}

export function WatchStrip({
  open,
  locked,
  compact = false,
}: {
  open: (a: Incident) => void;
  locked: boolean;
  compact?: boolean;
}) {
  const { team, alerts, missing, checking, resolved, recovered } = useWatch();
  const [more, setMore] = useState(false);
  const first = alerts[0];
  const notices = compact || team.error ? [] : alerts;
  const quality = notices.find((a) => a.quality);
  if (!notices.length && !missing && !checking.length && !resolved.length)
    return null;
  return (
    <div
      className="shift-strip"
      role="region"
      aria-label="Shift watch"
      data-recovery={recovered && !missing}
    >
      <div aria-live="polite" aria-atomic="true" className="shift-line">
        {notices.length > 0 && (
          <>
            <button
              type="button"
              aria-expanded={more}
              onClick={() => setMore(!more)}
            >
              {first.label}
              {notices.length > 1 ? " · +" + (notices.length - 1) : ""}{" "}
              {more ? "▴" : "▾"}
            </button>
            {quality && !first.quality && (
              <span className="quality-signal">{quality.label}</span>
            )}
          </>
        )}
        {team.error ? (
          <button onClick={team.check}>Showing last reports · Retry</button>
        ) : missing ? (
          <span>Coverage incomplete · Check reports</span>
        ) : checking.length ? (
          <span>{checking[0]} · Recovery 1/2</span>
        ) : resolved.length ? (
          <span>
            {recovered ? "Back on target" : resolved[0] + " back on target"} · 2
            reports
          </span>
        ) : null}
      </div>
      {more && notices.length > 0 && (
        <div className="shift-queue">
          {notices.map((a) => (
            <button
              type="button"
              key={a.id}
              disabled={locked}
              onClick={() => {
                setMore(false);
                open(a);
              }}
            >
              {a.label} → Technical
            </button>
          ))}
          {locked && (
            <small>Finish or leave the current check to switch.</small>
          )}
        </div>
      )}
    </div>
  );
}
