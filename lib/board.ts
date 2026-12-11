import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { cache } from "react";
import { latestState, openCase } from "./case-store";
import { daysBefore, supplierChanges, REPLAYED_MODEL, type CaseState, type SupplierChange } from "./case";
import { filedChanges } from "./changes";
import { cases, summaryOf, type CaseSummary, type Stage } from "./cases";
import { reviewOrder, type ReviewRole } from "./users";

// noticeBy: the last day to send customer notices (change date minus the longest notice period that applies).
// waitingSince: when the case last moved (its latest history entry, Mango's own reminders aside), to spot a stalled case.
export type BoardCard = CaseSummary & { stage: Stage; blocked: boolean; step: number; version?: number; runId?: string; noticeBy?: string; noticeDays?: number; sentAt?: string; becomes?: string; waitingSince?: string };

// Where a case sits follows its durable workflow, never a stored column. It also says who the case is
// waiting for, using the case's own team and the same rules as the case page's next-step card.
function stageOf(change: SupplierChange, state: CaseState | null): { stage: Stage; blocked: boolean; step: number; waitingOn?: string; note?: string } {
  const { team } = change;
  if (!state) return { stage: "new", blocked: false, step: 1, waitingOn: team.lead };
  const run = state.assessment;
  const blocked = run?.assessment.findings.some(f => f.disposition === "uncertain") ?? false;
  const signed = reviewOrder.filter(review => state.signOffs[review]).length;
  const reviewer: Record<ReviewRole, string> = { Technical: team.lab, Quality: team.quality, Regulatory: team.regulatory };
  if (state.routed) return { stage: "done", blocked: false, step: 6, note: `Plan sent ${new Date(state.routed.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` };
  if (state.assessing) return { stage: "assessing", blocked: false, step: 1 };
  if (!run) return { stage: "new", blocked: false, step: 1, waitingOn: team.lead };
  if (signed === reviewOrder.length && !blocked) return { stage: "ready", blocked: false, step: 5, waitingOn: team.lead };
  if (state.returned?.to === "Product Manager") return { stage: "review", blocked: false, step: 2, waitingOn: team.lead, note: "Sent back" };
  const asked = run.assessment.openQuestions[0]?.owner;
  const owner = blocked ? (asked && asked !== "Product Manager" ? reviewer[asked] : team.lead) : reviewer[reviewOrder[signed]];
  return { stage: "review", blocked, step: 2 + signed, waitingOn: owner, note: blocked ? "Record missing" : state.returned ? "Sent back" : undefined };
}

// The case index: the demo's starting cases, which change rarely, so they are cached and tagged (Apex's case
// index would call revalidateTag("cases"), see app/api/revalidate), plus the cases filed from a supplier's
// letter, read from the register at request time.
async function startingCases(): Promise<CaseSummary[]> {
  "use cache";
  cacheTag("cases");
  cacheLife("hours");
  return cases;
}

// cache(): one page load can ask for the board several times (Analytics asks three). React's per-request
// cache makes them share one read of each case instead of opening a stream per ask. Nothing is kept between requests.
const caseIndex = cache(async (): Promise<{ summary: CaseSummary; change: SupplierChange }[]> => {
  const starting = await startingCases();
  await connection(); // the rest is request time, never prerendered
  const filed = await filedChanges();
  return [
    ...starting.map(summary => ({ summary, change: supplierChanges.find(c => c.id === summary.id)! })),
    ...filed.map(change => ({ summary: summaryOf(change), change })),
  ];
});

// Each case's live state is never cached. It lives in its workflow, changes on the workflow's own schedule
// (an assessment finishing, a sign-off), and a sign-off record must never be shown stale.
const caseState = cache(async (caseId: string) => latestState(await openCase(caseId)));

async function liveCard({ summary, change }: { summary: CaseSummary; change: SupplierChange }): Promise<BoardCard> {
  const state = await caseState(summary.id);
  const at = stageOf(change, state);
  const days = Math.max(0, ...(state?.assessment?.assessment.findings ?? []).filter(f => f.disposition !== "unaffected").map(f => f.noticeDays ?? 0));
  const noticeBy = days ? daysBefore(summary.deadline, days) : undefined;
  const waitingSince = state?.log.filter(entry => entry.kind !== "mango").at(-1)?.at;
  return { ...summary, ...at, becomes: change.becomes, noticeBy, noticeDays: days || undefined, version: state?.version ?? 0, runId: state?.runId ?? "", sentAt: state?.routed?.at, waitingSince };
}

// Every case as the board shows it. The board, analytics and Helper all read this, so they never disagree.
export const boardCards = cache(async (): Promise<BoardCard[]> => Promise.all((await caseIndex()).map(liveCard)));

// How the latest impact check on each case was made: by the AI model, or by the policy rules when the model
// was skipped or failed (and why). Replayed history from loading a case part-way is not a live check, so it is left out.
export async function aiActivity() {
  const index = await caseIndex();
  await connection();
  const states = await Promise.all(index.map(c => caseState(c.summary.id)));
  const live = states.flatMap(s => (s?.assessment && s.assessment.model !== REPLAYED_MODEL ? [s.assessment] : []));
  const fellBack = live.filter(r => r.mode === "rules-only");
  const reasons = [...new Set(fellBack.map(r => r.fallbackReason ?? "No reason recorded"))];
  return { checks: live.length, byModel: live.length - fellBack.length, fellBack: fellBack.length, reasons };
}

// What each of Apex's systems has answered lately, from the lookups the case assessments actually made.
// Read live from the case workflows, like the board: this is evidence of the connection, not a status flag.
export async function systemsActivity() {
  const index = await caseIndex();
  await connection();
  const states = await Promise.all(index.map(c => caseState(c.summary.id)));
  const runs = states.flatMap(s => (s?.assessment ? [s.assessment] : []));
  return (["ERP", "QMS", "Regulatory"] as const).map(system => {
    const calls = runs.flatMap(r => r.calls.filter(c => c.system === system).map(c => ({ ...c, at: r.completedAt })));
    const ok = calls.filter(c => c.status < 400);
    const last = calls.map(c => c.at).sort().at(-1) ?? null;
    return {
      system,
      lookups: calls.length,
      failures: calls.length - ok.length,
      avgMs: ok.length ? Math.round(ok.reduce((n, c) => n + c.ms, 0) / ok.length) : null,
      lastAt: last,
      cases: runs.filter(r => r.calls.some(c => c.system === system)).length,
    };
  });
}
