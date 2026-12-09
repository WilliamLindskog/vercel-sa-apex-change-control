import type { CaseState } from "@/lib/case";

// Send one action to a case and wait until the case says what happened to it. Used by the case page and the board.
// Each action carries a request ID; the case records it as accepted or rejected (CaseState.outcomes), so the
// answer is about this action, not about whatever else happened on the case meanwhile.

export type ActionResult = { state: CaseState; rejected?: string; failed?: string };

const newRequestId = () => crypto.randomUUID();
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function readCase(caseId: string): Promise<CaseState> {
  const response = await fetch(`/api/cases/${caseId}`, { cache: "no-store" });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? "The case couldn't be loaded just now. Try again in a moment.");
  return response.json();
}

export async function sendCaseAction(
  caseId: string,
  command: Record<string, unknown>,
  before: { runId?: string; version?: number } | null,
  onUpdate?: (state: CaseState) => void,
): Promise<ActionResult> {
  const requestId = newRequestId();
  let response: Response;
  try {
    response = await fetch(`/api/cases/${caseId}/commands`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...command, requestId, runId: before?.runId, version: before?.version }) });
  } catch {
    throw new Error("No connection to Apex just now. Nothing was sent. Try again in a moment.");
  }
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? "That didn't go through. Try again in a moment.");

  // An impact check takes a while; sign-offs and sends take a second or two.
  for (let i = 0; i < 180; i++) {
    await sleep(i < 10 ? 300 : 700);
    const state = await readCase(caseId).catch(() => null);
    if (!state) continue; // a missed read: keep waiting
    onUpdate?.(state);
    if (before?.runId && state.runId !== before.runId) return { state }; // the case was reset meanwhile
    if (state.outcomes) {
      const outcome = state.outcomes.find(o => o.requestId === requestId);
      if (outcome && !outcome.accepted) return { state, rejected: outcome.reason };
      if (outcome && !state.assessing) return { state, failed: outcome.failed };
    } else {
      // A case run started before outcomes existed: fall back to the version and the last history line.
      const moved = !before || state.version > (before.version ?? 0);
      const last = state.log.at(-1);
      if (moved && !state.assessing) return { state, rejected: last?.text.startsWith("Rejected: ") ? last.text.slice(10) : undefined };
    }
  }
  throw new Error("The case is taking longer than usual. It will update on its own; check back in a minute.");
}
