import type { Equipment } from "./main";
import { phrasing } from "./phrasing";

// Only accept a complete, read-only question. A compound instruction cannot
// silently inherit the current line or a different user's scope.
export function shiftIntent(raw: string, items: Equipment[]) {
  const q = phrasing(raw, items)
    .replace(/[?.!؟]+$/, "")
    .trim();
  const line = /\b(?:cyg\s*|demo-|machine\s*|line\s*|maker\s*|unmatched)(\d+)\b/g;
  const matches = [...q.matchAll(line)];
  const normalized = q.replace(line, "@");
  const forecast =
    /^(?:shift[ -]end forecast|forecast (?:the )?(?:waste rate|shift|shift end)|where will (?:we|this shift|@) (?:land|finish|end)(?: this shift| at shift end)?|how will (?:this|the) shift end|what (?:is|will be) (?:the )?(?:shift[ -]end|projected) (?:waste|waste rate)|shift end par waste)(?: (?:on |for )?@)?$/.test(
      normalized,
    );
  if (!forecast) return;
  if (!matches.length) return { kind: "current" as const };
  const target = items.filter(
    (m) => Number(m.id.match(/\d+$/)?.[0]) === Number(matches[0][1]) && !m.native_available,
  );
  if (
    matches.length !== 1 ||
    target.length !== 1 ||
    normalized.includes("unmatched") ||
    q.includes("unmatched")
  )
    return { kind: "unknown" as const };
  return { kind: "named" as const, id: target[0].id };
}

export function needsWorkbench(text: string) {
  return /\b(?:mtbf|mean time between failures|cyg\s*\d+|demo-\d+|(?:machine|maker|line)\s*\d+|target|threshold|guide me|guided inspection|inspection guide|technical handoff|inspection steps|start guided inspection|technical agent|quality agent|step by step|show all lines|across machines|shift briefing)\b/i.test(
    text,
  );
}
