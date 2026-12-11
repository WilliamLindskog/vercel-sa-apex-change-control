import { cache } from "react";
import { getHookByToken, getRun, resumeHook, start } from "workflow/api";
import { supplierChanges, type SupplierChange } from "./case";
import { caseRegister, REGISTER_TOKEN, type FiledChange, type RegisterOutcome, type RegisterSnapshot } from "@/workflows/case-register";

// Every supplier change the app knows: the demo's starting cases (lib/case.ts) plus the ones people filed
// from a supplier's letter (the case register workflow). Server only.

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function registerRunId() {
  try { return (await getHookByToken(REGISTER_TOKEN)).runId; } catch { return null; }
}

async function openRegister() {
  const existing = await registerRunId();
  if (existing) return existing;
  const run = await start(caseRegister, []);
  for (let i = 0; i < 40 && !(await registerRunId()); i++) await sleep(150);
  return (await registerRunId()) ?? run.runId;
}

async function snapshot(timeoutMs = 8000): Promise<RegisterSnapshot> {
  const reader = getRun(await openRegister()).getReadable({ startIndex: -1 }).getReader();
  const timeout = sleep(timeoutMs).then(() => ({ value: null, done: true as const }));
  const result = await Promise.race([reader.read(), timeout]);
  reader.cancel().catch(() => {});
  return (result.value as RegisterSnapshot | null) ?? { cases: [], outcomes: [] };
}

// Shared within one page load (see caseIndex in lib/board.ts), so the register stream is read once per request.
export const filedChanges = cache(async (): Promise<SupplierChange[]> => (await snapshot()).cases);

export async function allChanges(): Promise<SupplierChange[]> {
  return [...supplierChanges, ...(await filedChanges())];
}

export async function findChange(id: string): Promise<SupplierChange | null> {
  return supplierChanges.find(c => c.id === id) ?? (await filedChanges()).find(c => c.id === id) ?? null;
}

// File a new case. The register hands out the number; this waits until it has answered this request.
export async function fileChange(change: FiledChange, requestId: string, openMaterials: string[]): Promise<RegisterOutcome> {
  await openRegister();
  await resumeHook(REGISTER_TOKEN, { type: "file", change, requestId, takenIds: supplierChanges.map(c => c.id), openMaterials });
  for (let i = 0; i < 40; i++) {
    const outcome = (await snapshot(2000)).outcomes.find(o => o.requestId === requestId);
    if (outcome) return outcome;
    await sleep(250);
  }
  throw new Error("The case register didn't answer. Try again in a moment.");
}

// Demo reset: forget the filed cases. Their own case runs are closed by the caller.
export async function clearRegister() {
  if (!(await registerRunId())) return;
  await resumeHook(REGISTER_TOKEN, { type: "clear" });
}
