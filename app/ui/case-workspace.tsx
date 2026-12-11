"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SourceRecord } from "@/lib/apex-systems";
import type { AssessmentRun, CaseState, Finding } from "@/lib/case";
import { daysUntil, displayDate, shortName, statusLabel, type SupplierChange } from "@/lib/case";
import type { CustomerNotice } from "@/lib/notices";
import { reviewOrder, type ReviewRole, type User } from "@/lib/users";
import { NextStep, stamp, type View } from "@/app/ui/case-next-step";
import { readCase, sendCaseAction } from "@/app/ui/case-action";
import { whatMaterialDoes, whatProductIs } from "@/lib/catalogue";
import { useDemoScenario } from "@/app/ui/demo-scenario";
import { scenarioLabel } from "@/lib/demo-scenario";

// The case page reads top to bottom in three blocks: where the case is (process), which final products the
// raw-material change touches (impact check), and what you should do now (next step, in case-next-step.tsx).

type Command = { type: "assess" } | { type: "sign"; role: ReviewRole; note: string } | { type: "sendBack"; role: ReviewRole; reason: string } | { type: "route"; notices?: CustomerNotice[] };

const viewLabel: Record<View, string> = { unassessed: "Not assessed", review: "In review", ready: "To send", routed: "Plan sent", blocked: "Blocked" };
// Evidence grid columns: the three systems of record.
const evSystems = ["ERP", "QMS", "Regulatory"] as const;
const evLabel: Record<(typeof evSystems)[number], string> = { ERP: "SAP", QMS: "Veeva", Regulatory: "Regulatory" };
const marketTag = (market: string) => (market === "EU" ? "EU" : "US");
const fullStamp = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const changeLabel: Record<SupplierChange["changeType"], string> = { FORMULATION: "Formulation change", SITE: "Site change", PACKAGING: "Packaging change" };

// The case lives in a durable workflow on the server. This hook reads its latest snapshot and, after each
// action, polls until the workflow has published a newer version.
function useCase(caseId: string) {
  const [state, setState] = useState<CaseState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = useRef<CaseState | null>(null);

  const load = useCallback(async () => {
    const next = await readCase(caseId);
    latest.current = next;
    setState(next);
    return next;
  }, [caseId]);

  // Keep the page current. Until the first snapshot arrives (a case may still be starting), retry quietly
  // every 2 s; after that, refresh every 15 s so a sign-off by someone else appears without a reload.
  useEffect(() => {
    let failures = 0;
    const tick = () => load().then(() => { failures = 0; setError(""); }).catch(reason => { if (++failures >= 8) setError(reason.message); });
    tick();
    const retry = setInterval(() => { if (!latest.current) tick(); }, 2000);
    const refresh = setInterval(() => { if (latest.current && !document.hidden) tick(); }, 15000);
    return () => { clearInterval(retry); clearInterval(refresh); };
  }, [load]);

  const send = useCallback(async (command: Command) => {
    setBusy(true); setError("");
    const before = state;
    try {
      const { rejected, failed } = await sendCaseAction(caseId, command, before, next => { latest.current = next; setState(next); });
      if (rejected) setError(`Not accepted: ${rejected}.`);
      else if (failed) setError(failed);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That action didn't go through. Try again.");
    } finally {
      setBusy(false);
    }
  }, [caseId, state]);

  return { state, error, busy, send };
}

export function CaseWorkspace({ change, user, directory }: { change: SupplierChange; user: User; directory: User[] }) {
  const { state, error, busy, send } = useCase(change.id);
  const [open, setOpen] = useState<string | null>(null);
  const [demoScenario] = useDemoScenario();

  // Each case has its own Product Manager and reviewers.
  const byId = (id: string) => directory.find(entry => entry.id === id)!;
  const person = (who: ReviewRole | "Product Manager") => byId(who === "Technical" ? change.team.lab : who === "Quality" ? change.team.quality : who === "Regulatory" ? change.team.regulatory : change.team.lead);
  const lead = person("Product Manager");
  const signOffs = state?.signOffs;
  const allSigned = reviewOrder.every(review => signOffs?.[review]);
  const run = state?.assessment ?? null;
  const findings = run?.assessment.findings ?? [];
  const uncertain = findings.filter(f => f.disposition === "uncertain");
  const retest = findings.filter(f => f.disposition === "requalification_required");
  const qualified = findings.filter(f => f.disposition === "qualified");
  const unaffected = findings.filter(f => f.disposition === "unaffected");
  const assessing = Boolean(state?.assessing) || (busy && !run);
  const view: View = !run ? "unassessed" : uncertain.length ? "blocked" : state?.routed ? "routed" : allSigned ? "ready" : "review";
  const questions = run?.assessment.openQuestions ?? [];
  const sources = run?.sources ?? change.documents;
  const sourceById = new Map(sources.map(s => [s.id, s]));
  const selected = findings.find(f => f.finishedGood === open) ?? null;
  const returnedTo = state?.routed ? undefined : state?.returned?.to;

  // 1. Where the case is: six stages, each owned by a person. The three assessments are signed in order.
  const stagesView: { label: string; sub: string; done: boolean; blocked?: boolean; person?: User }[] = [
    { label: "Notice", sub: displayDate(change.received), done: true },
    { label: "Impact check", sub: returnedTo === "Product Manager" ? "Sent back" : run ? (run.mode === "ai-gateway" ? "AI, checked by policy" : "Policy rules") : assessing ? "Running…" : "Not run", done: Boolean(run) && returnedTo !== "Product Manager", person: lead },
    ...reviewOrder.map(review => {
      const signed = signOffs?.[review];
      const blocked = review === "Regulatory" && uncertain.length > 0 && !signed;
      return { label: review, sub: signed ? `Signed ${stamp(signed.at)}` : returnedTo === review ? "Sent back" : blocked ? "Blocked" : person(review).name, done: Boolean(signed), blocked, person: person(review) };
    }),
    { label: "Plan sent", sub: state?.routed ? stamp(state.routed.at) : "To Purchasing", done: Boolean(state?.routed), person: lead },
  ];
  const current = stagesView.findIndex(s => !s.done);

  return <>
    <header className="topbar">
      <nav className="breadcrumb" aria-label="Breadcrumb"><Link href="/cases">Supplier changes</Link><span aria-hidden="true">/</span><span aria-current="page">{change.id}</span></nav>
    </header>

    <main className="page cw">
      <header className="cw-head">
        <div>
          <p className="cw-meta">{change.id} | Raw material from {change.supplier} | {changeLabel[change.changeType]}</p>
          <h1>
            <span className="cw-name">{change.materialName}</span>
            <span className="cw-becomes">
              <span className="cw-arrow" role="img" aria-label="becomes" />
              <span className="cw-name">{change.becomes}</span>
            </span>
          </h1>
          {whatMaterialDoes(change.material) && <p className="cw-plain"><strong>Raw material:</strong> {whatMaterialDoes(change.material)}. {change.change}</p>}
        </div>
        <div className="cw-head-side">
          {!state?.routed && <span className="cw-days"><strong>{Math.max(0, daysUntil(change.deadline))}</strong> days until the change</span>}
          <span className={`pill pill-${view}`}>{viewLabel[view]}</span>
        </div>
      </header>

      <ol className="cw-process" aria-label="Case progress">
        {stagesView.map((stage, i) => <li key={stage.label} className={stage.done ? "is-done" : stage.blocked ? "is-blocked" : i === current ? "is-current" : undefined}>
          {stage.person
            ? <span className={`avatar small tone-${stage.person.id}`} aria-hidden="true">{stage.person.initials}</span>
            : <span className="avatar small tone-supplier" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 16 16"><path d="M3.5 2.5h6l3 3v8h-9z M9.5 2.5v3h3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg></span>}
          <span className="cw-process-text"><strong>{stage.label}</strong><span>{stage.sub}</span></span>
          {stage.done && <span className="cw-process-check" aria-label="Done"><svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true"><path d="m2 5.2 2 2L8 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></span>}
        </li>)}
      </ol>

      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="cw-grid">
        {/* 3. What to do now: first in reading order, beside the impact check on wide screens. */}
        <NextStep key={`${user.id}:${run?.completedAt ?? "pending"}`} change={change} view={view} state={state} user={user} lead={lead} person={person} questions={questions} busy={busy} assessing={assessing} canRerun={user.id === lead.id && Boolean(run)}
          onAssess={() => send({ type: "assess" })} onRoute={notices => send({ type: "route", notices })} onSign={(role, note) => send({ type: "sign", role, note })} onSendBack={(role, reason) => send({ type: "sendBack", role, reason })} />

        {/* 2. The impact check: every final product the raw-material change could touch, its status, notice and records. */}
        <section className={`cw-assess is-${view}`} aria-labelledby="assess-h" aria-busy={assessing}>
          <header>
            <h2 id="assess-h">Impact check</h2>
            {run && !assessing && <span className="cw-map-summary">
              {retest.length > 0 && <span className="pill pill-requalification_required">{retest.length} re-test</span>}
              {qualified.length > 0 && <span className="pill pill-qualified">{qualified.length} still qualified</span>}
              {uncertain.length > 0 && <span className="pill pill-uncertain">{uncertain.length} can't decide</span>}
              {unaffected.length > 0 && <span className="pill pill-unaffected">{unaffected.length} not affected</span>}
            </span>}
          </header>

          {assessing ? <ol className="cw-progress" aria-label="Lookups so far">
            <li className="is-head">Checking Apex's systems, one saved step at a time. You can leave this page: the check keeps running, and the case updates when it's done.</li>
            {(state?.progress ?? []).map((item, i) => <li key={i} className={item.ok ? undefined : "is-bad"}>
              <span className="cw-progress-system">{item.system === "ERP" ? "SAP" : item.system === "QMS" ? "Veeva" : item.system}</span>
              <span>{item.label}</span>
              {item.ms !== undefined && <em>{item.ms} ms</em>}
            </li>)}
          </ol> : <div className="as-table" role="table" aria-label="Final products the change could touch">
            <div className="as-row is-head" role="row"><span role="columnheader">Final product</span><span role="columnheader">Status</span><span role="columnheader">Notice</span><span role="columnheader">Records</span></div>
            {run ? findings.map(f => <button key={f.finishedGood} className={`as-row is-${f.disposition}`} role="row" onClick={() => setOpen(f.finishedGood)} title="Open the reasoning">
              <span role="cell" className="as-product"><span className="as-name"><span><strong>{shortName(f.product)}</strong><em>{marketTag(f.market)}</em></span>{whatProductIs(f.finishedGood) && <small>{whatProductIs(f.finishedGood)}</small>}</span></span>
              <span role="cell"><span className={`pill pill-${f.disposition}`}>{statusLabel[f.disposition]}</span></span>
              <span role="cell" className="as-notice">{f.disposition === "unaffected" || f.noticeDays === 0 ? "None" : f.noticeDays ? `${f.noticeDays} days` : "Unknown"}</span>
              <span role="cell" className="as-records">
                {f.evidenceIds.map(id => { const rec = sourceById.get(id); return <code key={id} className={`ev-chip is-${rec?.system === "Supplier notice" ? "SUP" : rec?.system ?? "SUP"}`} title={rec ? `${rec.title.split(" | ")[1] ?? rec.title}: ${rec.detail}` : id}>{id}</code>; })}
                {f.disposition === "uncertain" && <span className="ev-chip is-gap">Missing</span>}
              </span>
            </button>) : change.candidates.map(id => <div key={id} className="as-row is-pending" role="row">
              <span role="cell" className="as-product"><span className="as-name"><span><strong>{id}</strong></span>{whatProductIs(id) && <small>{whatProductIs(id)}</small>}</span></span>
              <span role="cell"><span className="pill">Not checked</span></span>
              <span role="cell" className="as-notice">–</span>
              <span role="cell" className="as-records"><span className="ev-none">Flagged by Purchasing</span></span>
            </div>)}
          </div>}

          {/* The demo scenario changed since this result: say so, and that running again uses it. */}
          {run && !assessing && state && state.scenario !== demoScenario && <p className="as-stale">
            This result is from <strong>{scenarioLabel[state.scenario]}</strong>. Run the impact check again to use <strong>{scenarioLabel[demoScenario]}</strong>.
          </p>}

          {/* How it was checked: one line, details on demand. */}
          {run && !assessing && <details className="as-how">
            <summary>
              <span>{run.mode === "ai-gateway" ? "AI, checked by policy" : "Policy rules"}</span>
              <span>{(run.latencyMs / 1000).toFixed(1)} s</span>
              {run.costUsd ? <span>${run.costUsd.toFixed(4)}</span> : null}
              {run.mode === "ai-gateway" && <span>{run.corrections.length} fixed by policy</span>}
            </summary>
            <div className="as-how-body">
              <div><h3 className="cw-label">Lookups in Apex's systems</h3><CallTimeline calls={run.calls} /></div>
              {run.mode === "ai-gateway" && run.corrections.length > 0 && <div><h3 className="cw-label">What the policy check corrected</h3><ul className="as-fixes">{run.corrections.map(c => <li key={c}>{c}</li>)}</ul></div>}
              <p className="act-run">Model {run.model} | Workflow run <code>{state?.runId}</code></p>
            </div>
          </details>}
        </section>

      </div>

      {/* The full record of the case, newest first. It survives resets, which show as a marked line. */}
      {state && <details className="cw-history">
        <summary>Case history <span>{state.log.length} {state.log.length === 1 ? "entry" : "entries"}</span></summary>
        <ol>{state.log.map((entry, i) => ({ entry, i })).reverse().map(({ entry, i }) =>
          <li key={i} className={entry.kind === "reset" || entry.kind === "mango" || entry.kind === "returned" ? `is-${entry.kind}` : undefined}><time dateTime={entry.at}>{fullStamp(entry.at)}</time><span>{entry.text}</span></li>)}</ol>
      </details>}
    </main>

    {selected && <ProductPanel finding={selected} sourceById={sourceById} onClose={() => setOpen(null)} />}
  </>;
}

function ProductPanel({ finding: f, sourceById, onClose }: { finding: Finding; sourceById: Map<string, SourceRecord>; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return <div className="cw-panel-backdrop" onClick={onClose}>
    <aside className="cw-panel" role="dialog" aria-modal="true" aria-labelledby="panel-h" onClick={event => event.stopPropagation()}>
      <header>
        <div><p className="cw-meta">{f.finishedGood} | {marketTag(f.market)}</p><h2 id="panel-h">{shortName(f.product)}</h2></div>
        <button className="cw-close" onClick={onClose} aria-label="Close">×</button>
      </header>
      {whatProductIs(f.finishedGood) && <p className="cw-plain">Final product: {whatProductIs(f.finishedGood)}.</p>}
      <span className={`pill pill-${f.disposition}`}>{statusLabel[f.disposition]}</span>
      <p className="cw-panel-why">{f.rationale}</p>
      {f.noticeDays && f.disposition !== "unaffected" ? <p className="cw-panel-notice"><strong>{f.noticeDays} days</strong> customer notice before the change</p> : null}
      <h3 className="cw-label">Sources</h3>
      <ul className="cw-panel-sources">
        {f.evidenceIds.map(id => { const s = sourceById.get(id); return <li key={id}><code>{id}</code><div><strong>{s ? s.title.split(" | ")[1] ?? s.title : "Record"}</strong>{s && <p>{s.system === "Supplier notice" ? "Supplier document" : s.system} | {s.detail}</p>}</div></li>; })}
      </ul>
    </aside>
  </div>;
}

// Each lookup as a block on one timeline, in the order the workflow made them, one lane per system.
// Width is how long the call took. A failed call is red. Hover for the endpoint and status.
function CallTimeline({ calls }: { calls: AssessmentRun["calls"] }) {
  const total = Math.max(1, calls.reduce((n, c) => n + c.ms, 0));
  let offset = 0;
  const placed = calls.map(call => { const at = offset; offset += call.ms; return { ...call, at }; });
  return <div className="act-lanes">
    {evSystems.map(sys => <div key={sys} className="act-lane">
      <span className="act-lane-name">{evLabel[sys]}</span>
      <div className="act-track">
        {placed.filter(c => c.system === sys).map((c, i) => <i key={i} className={`act-call is-${sys} ${c.status >= 400 ? "is-error" : ""}`}
          style={{ left: `${(c.at / total) * 100}%`, width: `max(4px, ${(c.ms / total) * 100}%)` }}
          title={`${c.endpoint.split("?")[0]} | ${c.status} | ${c.ms} ms`} />)}
      </div>
    </div>)}
    <div className="act-axis"><span>0</span><span>{total} ms of lookups</span></div>
  </div>;
}

