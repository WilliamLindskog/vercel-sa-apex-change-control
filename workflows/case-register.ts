import { createHook, getWritable } from "workflow";
import type { SupplierChange } from "@/lib/case";

// The register of cases filed in the app, from a supplier's letter. Like a case, it is one durable workflow
// run found through its hook token: no database. Filing goes through here one command at a time, so the
// register alone hands out case numbers (two people filing at once never get the same one) and refuses a
// second open case for the same raw material.

export type FiledChange = Omit<SupplierChange, "id">;
export type RegisterCommand =
  | { type: "file"; change: FiledChange; requestId: string; takenIds: string[]; openMaterials: string[] }
  | { type: "clear" };
export type RegisterOutcome = { requestId: string; id?: string; duplicateOf?: string };
export type RegisterSnapshot = { cases: SupplierChange[]; outcomes: RegisterOutcome[] };

export const REGISTER_TOKEN = "apex-case-register";

export async function caseRegister() {
  "use workflow";

  const commands = createHook<RegisterCommand>({ token: REGISTER_TOKEN });
  const conflict = await commands.getConflict();
  if (conflict) return { dedupedTo: conflict.runId };

  let snapshot: RegisterSnapshot = { cases: [], outcomes: [] };
  await publish(snapshot);

  for await (const command of commands) {
    snapshot = command.type === "clear" ? { cases: [], outcomes: [] } : file(snapshot, command);
    await publish(snapshot);
  }
}

// Pure, so it can be tested: the next free number, or the open case that already covers this material.
export function file(snapshot: RegisterSnapshot, command: Extract<RegisterCommand, { type: "file" }>): RegisterSnapshot {
  const outcomes = (outcome: RegisterOutcome) => [...snapshot.outcomes, outcome].slice(-50);
  const same = snapshot.cases.find(c => c.material === command.change.material);
  if (same) return { ...snapshot, outcomes: outcomes({ requestId: command.requestId, duplicateOf: same.id }) };
  if (command.openMaterials.includes(command.change.material)) {
    return { ...snapshot, outcomes: outcomes({ requestId: command.requestId, duplicateOf: "an open case" }) };
  }
  const year = command.change.received.slice(0, 4);
  const taken = [...command.takenIds, ...snapshot.cases.map(c => c.id)].map(id => Number(id.split("-")[2]) || 0);
  const id = `SCC-${year}-${String(Math.max(0, ...taken) + 1).padStart(3, "0")}`;
  return { cases: [...snapshot.cases, { ...command.change, id }], outcomes: outcomes({ requestId: command.requestId, id }) };
}

async function publish(snapshot: RegisterSnapshot) {
  "use step";
  const writer = getWritable<RegisterSnapshot>().getWriter();
  await writer.write(snapshot);
  writer.releaseLock();
}
