import { getHookByToken, getRun, resumeHook, start } from "workflow/api";
import type { Scenario } from "./apex-systems";
import { getChange, type CaseState, type LogEntry } from "./case";
import { scenarioLabel } from "./demo-scenario";
import { caseToken, supplierChangeCase, type Carried, type CaseCommand } from "@/workflows/supplier-change-case";

// Server-side access to the durable case. There is no database: the workflow run is the record,
// found through its hook token, and its latest snapshot is the last chunk on its stream.

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function activeRunId(caseId: string) {
  try { return (await getHookByToken(caseToken(caseId))).runId; } catch { return null; }
}

// Open the case if no run holds it yet. Waits until the hook is registered, so the next command finds it.
// A case starts in its own scenario unless one is asked for (the demo control on the case page).
export async function openCase(caseId: string, scenario: Scenario = getChange(caseId).start.scenario ?? "normal", carried?: Carried) {
  const existing = await activeRunId(caseId);
  if (existing) return existing;
  const run = await start(supplierChangeCase, [{ caseId, scenario, ...(carried ? { carried } : {}) }]);
  for (let i = 0; i < 40 && !(await activeRunId(caseId)); i++) await sleep(150);
  return (await activeRunId(caseId)) ?? run.runId;
}

export async function latestState(runId: string, timeoutMs = 8000): Promise<CaseState | null> {
  const reader = getRun(runId).getReadable({ startIndex: -1 }).getReader();
  const timeout = sleep(timeoutMs).then(() => ({ value: null, done: true as const }));
  const result = await Promise.race([reader.read(), timeout]);
  reader.cancel().catch(() => {});
  return (result.value as CaseState | null) ?? null;
}

export async function sendCommand(caseId: string, command: CaseCommand) {
  await openCase(caseId);
  await resumeHook(caseToken(caseId), command);
}

// The most history one case carries across resets, so a much-reset demo case can't grow without limit.
const MAX_HISTORY = 300;

// Reset a case: close its run and open a fresh one from the case's starting point, under the given scenario.
// The history is not lost: the new run starts with every earlier entry plus a line saying who reset it and when.
// actor is null for the demo reset, which no one person does.
export async function restartCase(caseId: string, scenario: Scenario, actor: { id: string; name: string } | null) {
  const at = new Date().toISOString();
  const runId = await activeRunId(caseId);
  let carried: Carried | undefined;
  if (runId) {
    const earlier: LogEntry[] = (await latestState(runId))?.log ?? [];
    const what = `back to its starting point${scenario === "normal" ? "" : ` (scenario: ${scenarioLabel[scenario]})`}. Anything done since then must be done again`;
    const reset: LogEntry = actor
      ? { at, text: `Case reset by ${actor.name}: ${what}`, by: actor.id, kind: "reset" }
      : { at, text: `Demo reset: ${what}`, kind: "reset" };
    carried = { log: earlier.slice(-MAX_HISTORY), reset };
    await resumeHook(caseToken(caseId), { type: "close", by: actor?.name ?? "Demo reset", at } satisfies CaseCommand);
    for (let i = 0; i < 40 && (await activeRunId(caseId)); i++) await sleep(150);
  }
  return openCase(caseId, scenario, carried);
}
