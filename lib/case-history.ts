import type { Scenario } from "./apex-systems";
import type { LogEntry } from "./case";
import { scenarioLabel } from "./demo-scenario";

// What a new run inherits when a case is reset: the history so far, and the line that records the reset.
export type Carried = { log: LogEntry[]; reset: LogEntry };

// The most history one case carries across resets, so a much-reset demo case can't grow without limit.
export const MAX_HISTORY = 300;

// The line that records a reset. actor is null for the demo reset, which no one person does.
export function resetEntry(at: string, scenario: Scenario, actor: { id: string; name: string } | null): LogEntry {
  const what = `back to its starting point${scenario === "normal" ? "" : ` (scenario: ${scenarioLabel[scenario]})`}. Anything done since then must be done again`;
  return actor
    ? { at, text: `Case reset by ${actor.name}: ${what}`, by: actor.id, kind: "reset" }
    : { at, text: `Demo reset: ${what}`, kind: "reset" };
}

// The history a reset case starts with. Everything is kept, in order, up to the cap; past it the first entry
// (when the case opened) stays, the oldest entries after it go, and a line says how many were trimmed.
export function carryHistory(log: LogEntry[], reset: LogEntry, max = MAX_HISTORY): Carried {
  if (log.length <= max) return { log, reset };
  const keep = max - 2; // room for the first entry and the "trimmed" line
  const trimmed = log.length - 1 - keep;
  const first = log[0];
  const note: LogEntry = { at: log[trimmed]?.at ?? first.at, text: `${trimmed} older ${trimmed === 1 ? "entry" : "entries"} trimmed to keep the case record small` };
  return { log: [first, note, ...log.slice(-keep)], reset };
}
