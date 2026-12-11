"use client";

import { useRef, useState } from "react";
import { defaultNote, marketLabel, shortName, type CaseState, type Finding, type SupplierChange } from "@/lib/case";
import { noticeFacts, type CustomerNotice, type NoticeDrafts } from "@/lib/notices";
import { reviewOrder, type ReviewRole, type User } from "@/lib/users";
import { useMangoPage } from "@/app/ui/assistant";
import { postJson } from "@/app/ui/fetch-json";

// The case page's "next step" card: what the signed-in person does now, or who the case is waiting for,
// and sending the plan with its customer notices.

export type View = "unassessed" | "review" | "ready" | "routed" | "blocked";

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
// Today's events show the time; older ones the date.
export const stamp = (iso: string) => new Date(iso).toDateString() === new Date().toDateString() ? time(iso) : new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
// What each expert approves. Approving means agreeing the plan (which tests, which trial, which notices),
// not finishing the work: the lab tests and production trial still take as long as they take.
const approveLabel: Record<ReviewRole, string> = { Technical: "Approve the test plan", Quality: "Approve the trial plan", Regulatory: "Approve the notice plan" };
// What each expert does in their assessment, in plain words.
const reviewTask: Record<ReviewRole, string> = {
  Technical: "Technical assessment: plan the lab-scale performance tests for the final products marked Re-test.",
  Quality: "Quality assessment: plan the production trial and the QC tests that check its outcome.",
  Regulatory: "Regulatory assessment: confirm compliance and the customer notices for each market.",
};
const joinNames = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

// One card that tells the signed-in person exactly what to do, or who the case is waiting for.
export function NextStep({ change, view, state, user, lead, person, questions, busy, assessing, canRerun, onAssess, onRoute, onSign, onSendBack }: {
  change: SupplierChange; view: View; state: CaseState | null; user: User; lead: User; person: (who: ReviewRole | "Product Manager") => User;
  questions: { finishedGood: string; owner: ReviewRole | "Product Manager"; detail: string }[]; busy: boolean; assessing: boolean; canRerun: boolean;
  onAssess: () => void; onRoute: (notices?: CustomerNotice[]) => void; onSign: (role: ReviewRole, note: string) => void; onSendBack: (role: ReviewRole, reason: string) => void;
}) {
  const [note, setNote] = useState("");
  const [confirmingRerun, setConfirmingRerun] = useState(false);
  const [sendingBack, setSendingBack] = useState(false);
  const [reason, setReason] = useState("");
  const rerunTrigger = useRef<HTMLButtonElement>(null);
  const sendBackTrigger = useRef<HTMLButtonElement>(null);
  const returned = state?.returned ?? null;
  const backWithLead = view === "review" && returned?.to === "Product Manager";
  const signedNames = reviewOrder.filter(review => state?.signOffs[review]).map(review => person(review).name.split(" ")[0]);
  const rerunConsequence = [
    signedNames.length ? `${joinNames(signedNames)} will need to sign again.` : "Nobody has signed yet, so no sign-offs are cleared.",
    state?.routed ? "The plan sent to Purchasing and Customer Service will be withdrawn." : "",
  ].join(" ").trim();

  // Who the case is waiting for, and what they do.
  let owner: User = lead;
  let task = "";
  let action: React.ReactNode = null;
  let signRole: ReviewRole | null = null;

  if (!state) task = "Opening the case…";
  else if (assessing) { owner = lead; task = "The impact check is reading Apex's systems."; }
  else if (view === "unassessed") { owner = lead; task = "Run the impact check to see which final products and markets use this raw material."; action = <button className="btn btn-primary" onClick={onAssess} disabled={busy}>Run impact check</button>; }
  else if (view === "blocked") { owner = person(questions[0]?.owner ?? "Regulatory"); task = questions[0]?.detail ?? "Resolve the missing record."; }
  else if (backWithLead) { owner = lead; task = "The impact check was sent back. Resolve the issue below, then run the impact check again so the reviewers sign against fresh evidence."; action = <button className="btn btn-primary" onClick={onAssess} disabled={busy}>Run impact check again</button>; }
  else if (view === "review") { signRole = reviewOrder.find(review => !state.signOffs[review]) ?? null; owner = signRole ? person(signRole) : lead; task = signRole ? reviewTask[signRole] : ""; }
  else if (view === "ready") { owner = lead; task = "All three plans are approved. Send the testing and customer-notice plan to Purchasing and Customer Service."; action = <SendPlan change={change} findings={state.assessment?.assessment.findings ?? []} busy={busy} onSend={onRoute} />; }
  else { owner = lead; task = `Plan sent to Purchasing and Customer Service ${state.routed ? stamp(state.routed.at) : ""}. ${lead.name.split(" ")[0]} follows up on testing and notices.`; }

  const isMe = owner.id === user.id;
  // Not your turn: Mango offers to nudge the person or explain the hold-up on this case.
  const waiting = !isMe && state && !state.routed;
  // Once there is an impact check, Mango can explain it from the records: why the first re-test is a re-test.
  const retest = !assessing && state?.assessment?.assessment.findings.find(f => f.disposition === "requalification_required");
  useMangoPage({ caseId: change.id, suggestions: [
    ...(retest ? [{ label: `Why is ${shortName(retest.product)} (${retest.market}) a re-test?`, prompt: `Why is ${retest.product} (${marketLabel(retest.market)}) a re-test on this case?` }] : []),
    ...(waiting ? [
      { label: `What's the hold-up on ${change.materialName}?`, prompt: `What is holding up ${change.materialName} (${change.id}), and what would move it forward?` },
      { label: `Nudge ${owner.name.split(" ")[0]}`, prompt: `Draft a friendly check-in to ${owner.name} about ${change.materialName} (${change.id}). What they need to do: ${task}` },
      ...(view === "blocked" ? [{ label: "Chase the missing record", prompt: `On ${change.materialName} (${change.id}) a record is missing. Who should recover it? Draft a short message to them.` }] : []),
    ] : []),
  ] });
  const suggested = signRole ? defaultNote(signRole, state?.assessment?.assessment.findings ?? [], change) : "";
  if (signRole && isMe) {
    const role = signRole;
    const target = reviewOrder[reviewOrder.indexOf(role) - 1];
    const targetName = person(target ?? "Product Manager").name.split(" ")[0];
    const sendBackConsequence = target
      ? `${targetName}'s ${target} sign-off will be withdrawn, and the case goes back to them with your reason.`
      : `The case goes back to ${targetName} with your reason, to re-run the impact check before anyone signs.`;
    const reasonOk = reason.trim().length >= 10;
    action = <div className="cw-sign">
      <label htmlFor="sign-note" className="visually-hidden">Plan note</label>
      <textarea id="sign-note" rows={3} value={note || suggested} onChange={event => setNote(event.target.value)} />
      <div className="cw-sign-actions">
        <button className="btn btn-primary" onClick={() => onSign(role, note || suggested)} disabled={busy || sendingBack}>{busy ? "Recording…" : approveLabel[role]}</button>
        <button ref={sendBackTrigger} className="btn btn-secondary" onClick={() => setSendingBack(open => !open)} aria-expanded={sendingBack} aria-controls="sendback-form" disabled={busy}>Send back to {targetName}</button>
      </div>
      {sendingBack && <form id="sendback-form" className="cw-confirm" aria-labelledby="sendback-msg" onSubmit={event => { event.preventDefault(); if (reasonOk) { setSendingBack(false); onSendBack(role, reason.trim()); setReason(""); } }}>
        <p id="sendback-msg">{sendBackConsequence}</p>
        <label htmlFor="sendback-reason" className="cw-label">Reason</label>
        <textarea id="sendback-reason" rows={3} value={reason} maxLength={600} autoFocus aria-describedby="sendback-hint" placeholder={target ? `What does ${targetName} need to change in the ${target.toLowerCase()} plan?` : "What is wrong or missing in the impact check?"} onChange={event => setReason(event.target.value)} />
        <p id="sendback-hint" className="cw-hint">{reasonOk ? `${reason.trim().length}/600` : "At least 10 characters, so the next person knows what to fix."}</p>
        <div className="cw-confirm-actions">
          <button type="button" className="btn btn-secondary" onClick={() => { setSendingBack(false); sendBackTrigger.current?.focus(); }}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !reasonOk}>Send back</button>
        </div>
      </form>}
    </div>;
  } else if (!isMe) {
    // Not your turn: no action here (switch people from the account menu). Show what happened lately instead.
    action = null;
  }

  return <aside className={`cw-next is-${view}`} aria-labelledby="next-h">
    <h2 id="next-h">{isMe ? "Your next step" : `Waiting for ${owner.name.split(" ")[0]}`}</h2>
    <div className="cw-next-who">
      <span className={`avatar tone-${owner.id}`} aria-hidden="true">{owner.initials}</span>
      <span><strong>{owner.name}</strong><span>{owner.title}</span></span>
    </div>
    <p className="cw-next-task">{task}</p>
    {returned && !state?.routed && <figure className="cw-returned">
      <figcaption>Sent back by {returned.by} <time dateTime={returned.at}>{stamp(returned.at)}</time></figcaption>
      <blockquote>{returned.reason}</blockquote>
    </figure>}
    {action}
    {state?.routed?.notices && <details className="cw-sent-notices">
      <summary>Customer notices sent ({state.routed.notices.length})</summary>
      {state.routed.notices.map(n => <article key={n.market}><h3>{marketLabel(n.market)}: {n.subject}</h3><p>{n.body}</p></article>)}
    </details>}
    {questions.length > 1 && <ul className="cw-next-more">{questions.slice(1).map(q => <li key={`${q.finishedGood}-${q.owner}`}><strong>{person(q.owner).name.split(" ")[0]}:</strong> {q.detail}</li>)}</ul>}
    {!isMe && state && <div className="cw-latest">
      <h3 className="cw-label">Latest</h3>
      <ol>{state.log.slice(-3).reverse().map((entry, i) => <li key={i}><time>{stamp(entry.at)}</time><span>{entry.text}</span></li>)}</ol>
    </div>}
    {canRerun && !assessing && !backWithLead && state && <div className="cw-rerun">
      <button ref={rerunTrigger} className="btn btn-secondary" onClick={() => setConfirmingRerun(open => !open)} aria-expanded={confirmingRerun} aria-controls="rerun-confirm" disabled={busy}>{state.routed ? "Reopen and check again" : "Run the impact check again"}</button>
      {confirmingRerun && <div id="rerun-confirm" className="cw-confirm" role="group" aria-labelledby="rerun-msg">
        <p id="rerun-msg">{rerunConsequence}</p>
        <div className="cw-confirm-actions">
          <button className="btn btn-secondary" autoFocus onClick={() => { setConfirmingRerun(false); rerunTrigger.current?.focus(); }}>Cancel</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => { setConfirmingRerun(false); onAssess(); }}>{state.routed ? "Yes, reopen and check again" : "Yes, run it again"}</button>
        </div>
      </div>}
    </div>}
  </aside>;
}

// Sending the plan, with the customer notices it needs. The AI drafts them from the signed impact check;
// the Product Manager reads and edits them, and they are recorded on the case with the plan.
function SendPlan({ change, findings, busy, onSend }: { change: SupplierChange; findings: Finding[]; busy: boolean; onSend: (notices?: CustomerNotice[]) => void }) {
  const markets = noticeFacts(change, findings);
  const [drafts, setDrafts] = useState<NoticeDrafts | null>(null);
  const [notices, setNotices] = useState<CustomerNotice[]>([]);
  const [drafting, setDrafting] = useState(false);
  const [problem, setProblem] = useState("");

  async function draft() {
    setDrafting(true); setProblem("");
    try {
      const result = await postJson<NoticeDrafts>(`/api/cases/${change.id}/notices`, undefined, { failed: "The notices couldn't be drafted. Try again." });
      setDrafts(result); setNotices(result.notices);
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : "The notices couldn't be drafted. Try again.");
    } finally {
      setDrafting(false);
    }
  }
  const update = (market: CustomerNotice["market"], part: Partial<CustomerNotice>) => setNotices(all => all.map(n => n.market === market ? { ...n, ...part } : n));

  if (!markets.length) return <div className="cw-notices">
    <p className="cw-notices-note">No customer notice is needed for this change.</p>
    <button className="btn btn-primary" onClick={() => onSend()} disabled={busy}>Send the plan</button>
  </div>;

  if (!drafts) return <div className="cw-notices">
    <p className="cw-notices-note">Customers in {markets.map(m => marketLabel(m.market)).join(" and ")} must be told. The AI drafts {markets.length === 1 ? "the notice" : "one notice per market"} from the impact check; you read and edit before sending.</p>
    <button className="btn btn-primary" onClick={draft} disabled={drafting}>{drafting ? "Drafting…" : markets.length === 1 ? "Draft the customer notice" : "Draft the customer notices"}</button>
    {problem && <p className="form-error" role="alert">{problem}</p>}
  </div>;

  const replaced = drafts.replaced.map(marketLabel).join(" and ");
  return <div className="cw-notices">
    <p className="cw-notices-note">{drafts.by === "ai"
      ? replaced ? `Drafted by AI. The ${replaced} draft left out a product, material or date, so it uses the standard wording.` : "Drafted by AI from the impact check, and checked for every product, material and date. Read before sending."
      : `Standard wording, filled in from the impact check. ${drafts.reason ?? ""}`}</p>
    {notices.map(n => <fieldset key={n.market} className="cw-notice">
      <legend>{marketLabel(n.market)} customers</legend>
      <label><span>Subject</span><input value={n.subject} maxLength={140} onChange={event => update(n.market, { subject: event.target.value })} /></label>
      <label><span>Notice</span><textarea rows={9} value={n.body} maxLength={2000} onChange={event => update(n.market, { body: event.target.value })} /></label>
    </fieldset>)}
    <button className="btn btn-primary" onClick={() => onSend(notices)} disabled={busy || notices.some(n => n.subject.trim().length < 3 || n.body.trim().length < 20)}>{busy ? "Sending…" : `Send the plan and ${notices.length === 1 ? "notice" : "notices"}`}</button>
  </div>;
}
