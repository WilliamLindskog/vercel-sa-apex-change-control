import { getHookByToken, getRun, resumeHook, start } from "workflow/api";
import type { Scenario } from "./apex-systems";
import type { CaseState } from "./case";
import { findChange } from "./changes";
import { carryHistory, resetEntry, type Carried } from "./case-history";
import { caseToken, supplierChangeCase, type CaseCommand } from "@/workflows/supplier-change-case";

// Server-side access to the durable case. There is no database: the workflow run is the record,
// found through its hook token, and its latest snapshot is the last chunk on its stream.

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function activeRunId(caseId: string) {
  try { return (await getHookByToken(caseToken(caseId))).runId; } catch { return null; }
}

// Open the case if no run holds it yet. Waits until the hook is registered, so the next command finds it.
// A case starts in its own scenario unless one is asked for (the demo control on the case page).
export async function openCase(caseId: string, scenario?: Scenario, carried?: Carried) {
  const existing = await activeRunId(caseId);
  if (existing) return existing;
  const change = await findChange(caseId);
  if (!change) throw new Error(`No case ${caseId}`);
  const run = await start(supplierChangeCase, [{ caseId, change, scenario: scenario ?? change.start.scenario ?? "normal", ...(carried ? { carried } : {}) }]);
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

// Close a case's run for good (demo reset of a case filed from a letter, which has no starting point to go back to).
export async function closeCase(caseId: string, by: string) {
  if (!(await activeRunId(caseId))) return;
  await resumeHook(caseToken(caseId), { type: "close", by, at: new Date().toISOString() } satisfies CaseCommand);
}

export class HistoryUnavailableError extends Error {
  constructor(caseId: string) { super(`Couldn't read the history of ${caseId}, so it was not reset. Try again in a moment.`); }
}

// Reset a case: close its run and open a fresh one from the case's starting point, under the given scenario.
// The history is not lost: the new run starts with every earlier entry plus a line saying who reset it and when.
// actor is null for the demo reset, which no one person does.
export async function restartCase(caseId: string, scenario: Scenario, actor: { id: string; name: string } | null) {
  const runId = await activeRunId(caseId);
  if (!runId) return openCase(caseId, scenario);

  // 1. Make sure the history can be read before touching anything. If it can't, refuse: nothing has changed.
  const before = await latestState(runId);
  if (!before) throw new HistoryUnavailableError(caseId);

  // 2. Close the run, then read its final history, so an action that lands during the reset is still in it.
  const at = new Date().toISOString();
  await resumeHook(caseToken(caseId), { type: "close", by: actor?.name ?? "Demo reset", at } satisfies CaseCommand);
  for (let i = 0; i < 40 && (await activeRunId(caseId)); i++) await sleep(150);
  const after = await latestState(runId, 4000);
  const log = after && after.log.length >= before.log.length ? after.log : before.log;

  const carried: Carried = carryHistory(log, resetEntry(at, scenario, actor));
  // One line per reset, so a lost or trimmed history would show up in the logs.
  console.info("apex_case_reset", JSON.stringify({ caseId, by: actor?.id ?? "demo-reset", scenario, fromRun: runId, entries: carried.log.length, readAfterClose: after !== null }));
  return openCase(caseId, scenario, carried);
}
