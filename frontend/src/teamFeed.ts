import { useEffect, useRef, useState } from "react";
import { request } from "./auth";
import type { Team } from "./Team";
export function useTeam(role: string, enabled: boolean) {
  const check = useRef<() => void>(() => {});
  const initial = useRef<Promise<Team | undefined> | undefined>(undefined);
  const [version, refresh] = useState(0),
    [data, set] = useState<Team>(),
    [error, fail] = useState(false),
    [notice, alert] = useState("");
  useEffect(() => {
    if (!enabled) return;
    let live = true,
      busy = false,
      last: Team | undefined;
    async function run() {
      if (!live || busy || document.hidden) return;
      busy = true;
      try {
        const next = await request<Team>(
          "/studio/team?" + new URLSearchParams({ role }),
        );
        if (!live) return;
        if (Object.keys(next.lines).length !== 4) throw Error();
        const changed =
          last &&
          Object.entries(next.lines).filter(
            ([id, line]) =>
              JSON.stringify(last?.lines[id]) !== JSON.stringify(line),
          );
        if (changed?.length)
          alert(
            "New evidence on " +
              changed.length +
              " " +
              (changed.length === 1 ? "line" : "lines") +
              ". Check the updated handoff.",
          );
        last = next;
        set(next);
        fail(false);
        return next;
      } catch {
        if (live) {
          // Keep an in-progress observation mounted. The provider flags the feed as stale.
          fail(true);
          alert("");
        }
      } finally {
        busy = false;
      }
    }
    check.current = run;
    initial.current = run();
    const timer = setInterval(run, 30000);
    document.addEventListener("visibilitychange", run);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
    };
  }, [role, version, enabled]);
  return {
    data,
    error,
    notice,
    initial,
    check: () => check.current(),
    clear: () => alert(""),
    reload: () => {
      alert("");
      set(undefined);
      fail(false);
      refresh((v) => v + 1);
    },
  };
}
