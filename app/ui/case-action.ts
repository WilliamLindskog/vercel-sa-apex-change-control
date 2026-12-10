import type { CaseState } from "@/lib/case";
import { fetchJson, postJson } from "./fetch-json";

// Send one action to a case and wait until the case says what happened to it. Used by the case page and the board.
// Each action carries a request ID; the case records it as accepted or rejected (CaseState.outcomes), so the
// answer is about this action, not about whatever else happened on the case meanwhile.

type ActionResult = { state: CaseState; rejected?: string; failed?: string };

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// The case's latest snapshot, never from a cache.
export const readCase = (caseId: string) =>
  fetchJson<CaseState>(`/api/cases/${caseId}`, { cache: "no-store" }, { failed: "The case couldn't be loaded just now. Try again in a moment." });

export async function sendCaseAction(
  caseId: string,
  command: Record<string, unknown>,
  before: { runId?: string; version?: number } | null,
  onUpdate?: (state: CaseState) => void,
): Promise<ActionResult> {
  const requestId = crypto.randomUUID();
  await postJson(`/api/cases/${caseId}/commands`, { ...command, requestId, runId: before?.runId, version: before?.version },
    { offline: "No connection to Apex just now. Nothing was sent. Try again in a moment." });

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
