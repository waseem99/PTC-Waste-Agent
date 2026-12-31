import type { State } from "./ReferenceReview";
import type { Route } from "./incidents";

// Optional training exercise. Never infer a channel from row order or reject count.
// A pairing is invalidated when the scoped book changes. No library labels in the bundle.
export function practiceRoutes(
  setting: string | undefined,
  book: State["book"] | undefined,
  machine: string,
): Record<string, Route> {
  if (!book || !setting) return {};
  const parts = /^([0-9a-f]{14,64}):(\d+):(\d+)$/.exec(setting);
  if (!parts || !book.rev.startsWith(parts[1])) return {};
  const get = (id: string, channel: number) => {
    const rows = book.rows.filter(
      (r) =>
        r.id === Number(id) &&
        r.machines.includes(machine) &&
        r.channel === channel,
    );
    return rows.length === 1 ? rows[0].family : undefined;
  };
  const family = get(parts[2], 1);
  if (!family || family !== get(parts[3], 2)) return {};
  return { "D-A": { channel: 1, family }, "D-B": { channel: 2, family } };
}
