import { createHook, getWorkflowMetadata, getWritable, sleep } from "workflow";
import { ApexConnectionError, type Scenario } from "@/lib/apex-systems";
import { scenarioLabel } from "@/lib/demo-scenario";
import { defaultNote, getChange, type CaseState, type LogEntry, type SendBack, type SignOff, type SupplierChange } from "@/lib/case";
import { findUser, reviewOrder, type ReviewRole } from "@/lib/users";
import type { Carried } from "@/lib/case-history";
import { invalidateAssessment, recordAcceptance, recordRejection, rejectionFor, sendBackTarget } from "@/lib/case-rules";
import { deadlineWatch, type Reminder } from "@/lib/deadline-watch";
import { durableAssessment } from "./assessment";

// One durable workflow run is one supplier-change case. It holds the case until people act on it:
// the impact check, then three assessments signed off in order (Technical by the Lab Manager, Quality by
// Production & QC, Regulatory by the Regulatory Expert), then the Product Manager sends the plan. It can wait days between steps, and
// survives crashes and deploys, because its state is the event history Workflows records, not server memory.
//
// Commands arrive through a single hook with a token derived from the case ID, so any server instance
// can find the case without storing a run ID anywhere.

// by / reviewer is the person's name, as shown in the history; actor is their user ID, kept on every entry.
// requestId is chosen by the browser, so it can find out what happened to its own action.
export type CaseCommand =
  | { type: "assess"; by: string; actor?: string; requestId?: string; at: string; rulesOnly?: boolean; scenario?: Scenario }
  | { type: "sign"; runId?: string; version?: number; role: SignOff["role"]; reviewer: string; actor?: string; requestId?: string; note: string; at: string }
  | { type: "route"; runId?: string; version?: number; by: string; actor?: string; requestId?: string; to: string; at: string; notices?: NonNullable<CaseState["routed"]>["notices"] }
  | { type: "sendBack"; runId?: string; version?: number; role: SignOff["role"]; reviewer: string; actor?: string; requestId?: string; reason: string; at: string }
  | { type: "close"; by: string; at: string };


export const caseToken = (caseId: string) => `apex-case:${caseId}`;

// Who acts on a signed plan: Purchasing orders requalification lots, Customer Service sends the notices.
export const PLAN_RECIPIENTS = "Purchasing and Customer Service";

// change: the case itself. A case filed from a supplier's letter brings it along; runs started before that
// existed carry only the ID, and the demo's starting cases are looked up by it.
export async function supplierChangeCase(input: { caseId: string; scenario: Scenario; carried?: Carried; change?: SupplierChange }) {
  "use workflow";

  const commands = createHook<CaseCommand>({ token: caseToken(input.caseId) });
  // A second start for the same case would race the first. The token is the lock.
  const conflict = await commands.getConflict();
  if (conflict) return { dedupedTo: conflict.runId };

  const change = input.change ?? getChange(input.caseId);
  // A case loaded part-way through starts from the day its notice arrived, so its history reads in order.
  const opened = change.start.stage === "new" ? new Date().toISOString() : at(change.received, 0, 9);
  let state: CaseState = {
    caseId: input.caseId,
    runId: getWorkflowMetadata().workflowRunId,
    scenario: input.scenario,
    version: 1,
    assessing: false,
    assessment: null,
    signOffs: noSignOffs(),
    routed: null,
    aiRuns: { day: new Date().toISOString().slice(0, 10), count: 0 },
    progress: [],
    outcomes: [],
    log: [{ at: opened, text: `Case opened${input.scenario === "normal" ? "" : ` (scenario: ${input.scenario})`}` }],
  };
  await publish(state);

  // Replay the steps this case had already taken, through exactly the same rules as live commands.
  for (const command of history(change)) {
    const note = command.type === "sign" && state.assessment ? defaultNote(command.role, state.assessment.assessment.findings, change) : "";
    state = await apply(state, command.type === "sign" ? { ...command, note } : command, change);
  }

  // After a reset, the replayed steps are already in the earlier history: keep that, and mark the reset.
  if (input.carried) {
    state = { ...state, version: state.version + 1, log: [...input.carried.log, input.carried.reset] };
    await publish(state);
  }

  // Wait for people, and for Mango's deadline watch: the run sleeps until the next customer-notice reminder
  // (lib/deadline-watch.ts) and wakes on its own, or on the next command, whichever comes first. A sleep costs nothing.
  const inbox = commands[Symbol.asyncIterator]();
  let next = inbox.next();
  let timer = null as { at: string; fired: Promise<"timer"> } | null;
  while (true) {
    const watch = deadlineWatch(state, change, Date.now());
    if (watch.due) {
      state = await remind(state, watch.due);
      continue;
    }
    // One durable sleep per reminder time: a new one only when the time to wake changes.
    if (watch.next && timer?.at !== watch.next.at) timer = { at: watch.next.at, fired: sleep(new Date(watch.next.at)).then(() => "timer" as const) };
    if (!watch.next) timer = null;
    const woke = timer ? await Promise.race([next, timer.fired]) : await next;
    if (woke === "timer") { timer = null; continue; }
    if (woke.done || woke.value.type === "close") break;
    next = inbox.next();
    state = await apply(state, woke.value, change);
  }

  return state;
}

// One command applied to the case: checked against the rules, then recorded. Live commands and replayed
// history both come through here, so a case that starts part-way can never be in a state the rules forbid.
async function apply(state: CaseState, command: Exclude<CaseCommand, { type: "close" }>, change: SupplierChange): Promise<CaseState> {
  const next = await applyRules(state, command, change);
  // Replayed history has no request ID: only what a person did gets a log line.
  if (command.requestId) await logAction(next, command);
  return next;
}

async function applyRules(state: CaseState, command: Exclude<CaseCommand, { type: "close" }>, change: SupplierChange): Promise<CaseState> {
  const rejection = rejectionFor(state, command);
  if (rejection) {
    state = recordRejection(state, command, rejection);
    await publish(state);
    return state;
  }
  state = recordAcceptance(state, command);

  if (command.type === "assess") {
    // The demo scenario is chosen when the assessment is run (the state of Apex's systems right now).
    const scenario = command.scenario ?? state.scenario;
    const switched = scenario !== state.scenario;
    const reopened: LogEntry[] = state.routed ? [{ at: command.at, text: `Case reopened by ${command.by}: sent plan withdrawn, sign-offs to be confirmed again`, by: command.actor }] : [];
    const hadSignOffs = reviewOrder.some(review => state.signOffs[review]);
    state = { ...invalidateAssessment(state), scenario, version: state.version + 1, assessing: true, progress: [], log: [...state.log, ...reopened, ...(switched ? [{ at: command.at, text: `Demo scenario: ${scenarioLabel[scenario]}`, by: command.actor }] : [])] };
    await publish(state);
    try {
      // AI runs are counted per case per day in the durable state, so the limit holds across servers and restarts.
      const today = command.at.slice(0, 10);
      const runsToday = state.aiRuns.day === today ? state.aiRuns.count : 0;
      // Each lookup is its own durable step; after each one the page gets a new snapshot with the progress so far.
      const assessment = await durableAssessment({ caseId: state.caseId, change, scenario: state.scenario, requestedBy: command.by, aiRunsToday: runsToday, rulesOnly: command.rulesOnly }, async item => {
        state = { ...state, version: state.version + 1, progress: [...state.progress, item] };
        await publish(state);
      });
      // A new assessment replaces the evidence the sign-offs were based on, so earlier sign-offs no longer count.
      const completedAt = command.rulesOnly ? command.at : assessment.completedAt;
      state = {
        ...state, assessing: false, assessment: { ...assessment, completedAt }, signOffs: noSignOffs(),
        aiRuns: command.rulesOnly ? state.aiRuns : { day: today, count: runsToday + (assessment.mode === "ai-gateway" ? 1 : 0) },
        log: [...state.log, { at: completedAt, text: `Impact check completed by ${assessment.mode === "ai-gateway" ? assessment.model : "policy rules"} for ${command.by}${hadSignOffs ? ". Earlier sign-offs cleared" : ""}`, by: command.actor }],
      };
    } catch (error) {
      // Nothing is recorded as a finding: the case keeps no result, says why, and the action is marked as failed.
      const why = error instanceof ApexConnectionError ? error.message : "Apex's systems didn't answer after several tries";
      const text = `The impact check didn't run: ${why}. No findings were recorded. Try again once the connection is fixed.`;
      state = {
        ...state, assessing: false,
        outcomes: (state.outcomes ?? []).map(o => o.requestId && o.requestId === command.requestId ? { ...o, failed: text } : o),
        log: [...state.log, { at: command.at, text, by: command.actor, kind: "failed" }],
      };
    }
  }

  if (command.type === "sign") {
    const signOff: SignOff = { role: command.role, reviewer: command.reviewer, note: command.note, at: command.at };
    await recordAudit(state.caseId, { event: "sign_off", actor: command.actor, ...signOff });
    // Re-signing the step that was sent back answers the send-back.
    const returned = state.returned?.to === command.role ? null : state.returned;
    state = { ...state, returned, signOffs: { ...state.signOffs, [command.role]: signOff }, log: [...state.log, { at: command.at, text: `${planName[command.role]} approved by ${command.reviewer}`, by: command.actor }] };
  }

  if (command.type === "sendBack") {
    const to = sendBackTarget(command.role);
    const sendBack: SendBack = { from: command.role, to, by: command.reviewer, reason: command.reason, at: command.at };
    await recordAudit(state.caseId, { event: "sent_back", actor: command.actor, ...sendBack });
    // Sending back to a reviewer withdraws their sign-off, so they confirm again with the reason in hand.
    const signOffs = to === "Product Manager" ? state.signOffs : { ...state.signOffs, [to]: null };
    const who = to === "Product Manager" ? "the Product Manager" : `${to} (${planName[to].toLowerCase()})`;
    state = { ...state, returned: sendBack, signOffs, log: [...state.log, { at: command.at, text: `Sent back to ${who} by ${command.reviewer}: ${command.reason}`, by: command.actor, kind: "returned" }] };
  }

  if (command.type === "route") {
    const notices = command.notices?.length ? command.notices : undefined;
    await recordAudit(state.caseId, { event: "routed", by: command.by, actor: command.actor, to: command.to, at: command.at, notices });
    const with_ = notices ? `, with ${notices.length === 1 ? "a customer notice" : `${notices.length} customer notices`}` : "";
    state = { ...state, routed: { by: command.by, to: command.to, at: command.at, notices }, log: [...state.log, { at: command.at, text: `Plan routed to ${command.to} by ${command.by}${with_}`, by: command.actor }] };
  }

  state = { ...state, version: state.version + 1 };
  await publish(state);
  return state;
}

// A reminder from the deadline watch goes into the case history, where the board, the briefing and the case page
// all see it, and into the logs. It changes nothing else: Mango reminds, people decide.
async function remind(state: CaseState, reminder: Reminder): Promise<CaseState> {
  state = { ...state, version: state.version + 1, log: [...state.log, { at: new Date().toISOString(), text: reminder.text, kind: "mango", key: reminder.key }] };
  await logReminder(state.caseId, reminder);
  await publish(state);
  return state;
}

// ISO time a number of days after a date, at a given hour (UTC). Deterministic, so replays match.
function at(isoDate: string, days: number, hour: number) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

// The commands a case had already been through, for a case that starts part-way. The impact check is replayed
// with the policy rules (no model, no spend); sign-off notes are drafted from its findings.
function* history(change: SupplierChange): Generator<Exclude<CaseCommand, { type: "close" }>> {
  const { stage } = change.start;
  if (stage === "new") return;
  const name = (id: string) => findUser(id)?.name ?? id;
  const reviewer: Record<ReviewRole, string> = { Technical: change.team.lab, Quality: change.team.quality, Regulatory: change.team.regulatory };
  yield { type: "assess", by: name(change.team.lead), actor: change.team.lead, at: at(change.received, 1, 10), rulesOnly: true };
  // The notes need the findings, which only exist once the impact check has run; they are filled in on replay.
  const signed = stage === "review" ? (change.start.signed ?? 0) : reviewOrder.length;
  for (const [i, review] of reviewOrder.slice(0, signed).entries()) {
    yield { type: "sign", role: review, reviewer: name(reviewer[review]), actor: reviewer[review], note: "", at: at(change.received, 2 + i, 11 + i) };
  }
  if (stage !== "done") return;
  yield { type: "route", by: name(change.team.lead), actor: change.team.lead, to: PLAN_RECIPIENTS, at: at(change.received, 5, 9) };
}

const planName: Record<ReviewRole, string> = { Technical: "Test plan", Quality: "Trial plan", Regulatory: "Notice plan" };
const noSignOffs = (): CaseState["signOffs"] => ({ Technical: null, Quality: null, Regulatory: null });

async function publish(state: CaseState) {
  "use step";
  // Each snapshot goes to the run's durable stream. The UI reads the latest one.
  const writer = getWritable<CaseState>().getWriter();
  await writer.write(state);
  writer.releaseLock();
}

// One log line per action, searchable in Vercel's logs by caseId, runId, person or outcome.
// durationMs runs from the click to the result, so it includes the impact check for an assess.
async function logAction(state: CaseState, command: Exclude<CaseCommand, { type: "close" }>) {
  "use step";
  const outcome = state.outcomes?.find(o => o.requestId === command.requestId);
  const result = !outcome ? "unknown" : !outcome.accepted ? "rejected" : outcome.failed ? "failed" : "done";
  console.info("apex_case_action", JSON.stringify({
    caseId: state.caseId, runId: state.runId, action: command.type, by: command.actor, requestId: command.requestId, outcome: result,
    reason: outcome?.reason ?? outcome?.failed,
    ...(command.type === "assess" && result === "done" ? { mode: state.assessment?.mode, model: state.assessment?.model, fallbackReason: state.assessment?.fallbackReason } : {}),
    durationMs: Date.now() - Date.parse(command.at),
  }));
}

async function recordAudit(caseId: string, entry: Record<string, unknown>) {
  "use step";
  // Stand-in for Apex's audit store. In production this posts to the QMS change record over Secure Compute;
  // the step's retries make that write at-least-once, so the receiver should de-duplicate on caseId + event + at.
  console.info("apex_case_audit", JSON.stringify({ caseId, ...entry }));
}

async function logReminder(caseId: string, reminder: Reminder) {
  "use step";
  console.info("apex_mango_reminder", JSON.stringify({ caseId, key: reminder.key, due: reminder.at }));
}
