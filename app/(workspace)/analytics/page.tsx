import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { aiActivity } from "@/lib/board";
import { analytics, periods, productLines, workspaceSince, type Period, type ProductLine } from "@/lib/analytics";
import { requireUser } from "@/lib/session";
import { FilterLink } from "./filter-link";
import "./analytics.css";

export const metadata: Metadata = { title: "Analytics" };

const usd = (n: number, digits = 0) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits, minimumFractionDigits: digits });
const pct = (share: number) => `${Math.round(share * 100)}%`;
const daysText = (n: number) => `${n} ${Math.abs(n) === 1 ? "day" : "days"}`;

// Plain operational numbers: how fast and how well decisions get made, what is due, what the checks caught,
// what AI cost. The frame prerenders. The numbers stream in: decided-case history is cached and tagged
// ("analytics"), open cases are read live from their workflows. Filters live in the URL, so a view is a link.
export default function AnalyticsPage({ searchParams }: { searchParams: Promise<{ period?: string; line?: string }> }) {
  return <>
    <header className="topbar"><nav className="breadcrumb" aria-label="Breadcrumb"><span aria-current="page">Analytics</span></nav></header>
    <Suspense fallback={<main className="page an" aria-busy="true"><div className="an-head"><h1>Analytics</h1></div><div className="sk-block" style={{ height: 110 }} /><div className="sk-block" style={{ height: 260 }} /></main>}>
      <Dashboard searchParams={searchParams} />
    </Suspense>
  </>;
}

async function Dashboard({ searchParams }: { searchParams: Promise<{ period?: string; line?: string }> }) {
  await requireUser();
  const params = await searchParams;
  const period = (params.period && params.period in periods ? params.period : "ytd") as Period;
  const line = productLines.includes(params.line as ProductLine) ? params.line as ProductLine : undefined;
  const [a, live] = await Promise.all([analytics({ period, line }), aiActivity()]);
  const href = (next: { period?: Period; line?: ProductLine | null }) => {
    const p = next.period ?? period, l = next.line === null ? undefined : next.line ?? line;
    return `/analytics?period=${p}${l ? `&line=${encodeURIComponent(l)}` : ""}`;
  };

  const open = a.inFlight.cases;
  const byStage = (["new", "review", "ready"] as const).map(stage => ({ label: stageLabel[stage], value: open.filter(c => c.stage === stage).length, tone: stage }));
  const byLine = productLines.filter(l => !line || l === line).map(l => ({ label: l, value: open.filter(c => c.line === l).length }));
  // Most urgent first: whichever comes sooner, the customer-notice date or the change itself.
  const urgency = (c: (typeof open)[number]) => Math.min(c.daysLeft, c.noticeLeft ?? Infinity);
  const deadlines = [...open].sort((x, y) => urgency(x) - urgency(y));
  const maxDays = Math.max(...deadlines.map(c => c.daysLeft), 1);
  const months = a.months;
  const maxMonth = Math.max(...months.map(m => m.cases), 1);
  const decidedHere = a.cases > 0;
  const caught = [
    { label: "Missing records flagged", value: a.caught.missingRecords },
    { label: "Made-up citations removed", value: a.caught.inventedCitations },
    { label: "AI answers corrected", value: a.caught.modelCorrections },
  ];

  return <main className="page an">
    <div className="an-head">
      <h1>Analytics</h1>
      <nav className="an-filters" aria-label="Filters">
        <div className="an-seg" role="group" aria-label="Period">
          {(Object.keys(periods) as Period[]).map(p => <FilterLink key={p} href={href({ period: p })} current={p === period}>{periods[p]}</FilterLink>)}
        </div>
        <div className="an-seg" role="group" aria-label="Product line">
          <FilterLink href={href({ line: null })} current={!line}>All lines</FilterLink>
          {productLines.map(l => <FilterLink key={l} href={href({ line: l })} current={l === line}>{l}</FilterLink>)}
        </div>
      </nav>
    </div>

    {/* Headline numbers: decided cases in the period, each next to how it went before the app. */}
    <section className="an-tiles" aria-label="Headline numbers">
      <div className="an-tile">
        <h2>Days to a decision</h2>
        <strong>{decidedHere ? daysText(a.daysToDecision.workspace) : "–"}</strong>
        <small>median; was {daysText(a.daysToDecision.before)} before</small>
      </div>
      <div className="an-tile">
        <h2>Customer notices on time</h2>
        <strong>{a.notices.total ? pct(a.notices.onTimeShare) : "–"}</strong>
        <small>{a.notices.onTime} of {a.notices.total}; was {pct(a.notices.beforeOnTimeShare)} before</small>
      </div>
      <div className="an-tile">
        <h2>Specialist hours saved</h2>
        <strong>{decidedHere ? `${a.effort.hoursSaved} h` : "–"}</strong>
        <small>about {usd(a.effort.costSavedUsd)} after AI cost</small>
      </div>
      <p className="an-note">{a.cases} {a.cases === 1 ? "case" : "cases"} decided in {periods[period]}{line ? `, ${line}` : ""}. Decided-case history is sample data in this demo.</p>
    </section>

    <div className="an-row">
      <Bars title="Open cases by stage" total={open.length} items={byStage} />
      <Bars title="Open cases by product line" total={open.length} items={byLine} />
    </div>

    <section className="an-card" aria-labelledby="due">
      <header>
        <h2 id="due">What is due</h2>
        <span className="an-legend"><span><i className="is-soon" />Change in under 30 days</span><span><i className="is-late" />Customer notice missed</span></span>
      </header>
      <ul className="an-deadlines">
        <li className="is-head" aria-hidden="true"><span>Raw material</span><span>Days until the change</span><span>Change</span><span>Customer notice</span></li>
        {deadlines.map(c => <li key={c.id}>
          <Link href={`/cases/${c.id}`} title={c.material}>{c.material}</Link>
          {c.daysLeft < 0
            ? <span className="an-overdue">Change date passed</span>
            : <i><b className={c.daysLeft < 30 ? "is-soon" : undefined} style={{ width: `${Math.max(3, (c.daysLeft / maxDays) * 100)}%` }} /></i>}
          {c.daysLeft < 0 ? <em className="is-late">{daysText(-c.daysLeft)} overdue</em> : <em>in {daysText(c.daysLeft)}</em>}
          <Notice left={c.noticeLeft} checked={c.stage !== "new" && c.stage !== "assessing"} />
        </li>)}
        {deadlines.length === 0 && <li className="an-empty">No open cases</li>}
      </ul>
    </section>

    <Trend months={months} />

    <section className="an-card" aria-labelledby="decided">
      <header><h2 id="decided">Plans agreed per month</h2><strong className="an-total" title={`In ${periods[period]}`}>{months.reduce((n, m) => n + (m.inPeriod ? m.cases : 0), 0)}</strong></header>
      <div className="an-months" role="img" aria-label={`Plans agreed each month: ${months.map(m => `${m.label} ${m.cases}`).join(", ")}`}>
        {months.map(m => <div key={m.month} className={m.inPeriod ? undefined : "is-out"}>
          <span style={{ height: `${(m.cases / maxMonth) * 100}%` }} title={`${m.label}: ${m.cases} ${m.cases === 1 ? "plan" : "plans"}`}>{m.cases > 0 && <b>{m.cases}</b>}</span>
          <small>{m.label}</small>
        </div>)}
      </div>
    </section>

    <div className="an-row">
      <Bars title="Caught before sign-off" items={caught} foot="Stopped by the policy check before anyone signed. Citation and correction counts are estimated from the AI test set." />
      <section className="an-card an-spendcard" aria-labelledby="spend">
        <header><h2 id="spend">AI spend</h2></header>
        {/* An estimate, and labelled as one: checks in this period × the cost per check measured in the AI test set. */}
        <p className="an-spend"><strong>{usd(a.ai.costUsd, 2)}</strong><span>estimated for {a.ai.runs} impact checks, at {usd(a.ai.costPerRunUsd, 4)} each (measured in the AI test set)</span></p>
        <p className="an-foot">
          {live.checks === 0 ? "No impact checks run yet" : <>Latest checks: {live.byModel} of {live.checks} by AI{live.fellBack > 0 && <>, {live.fellBack} by the policy rules</>}</>}
          {live.reasons.map(r => <small key={r} className="an-why">Why: {r}</small>)}
          <small className="an-why">Hard cap: {usd(a.ai.budgetUsd)} a month in AI Gateway</small>
        </p>
      </section>
    </div>
  </main>;
}

const stageLabel = { new: "New", review: "In review", ready: "To send" } as const;

// Median days from the supplier's notice to an agreed plan, month by month: one line, broken where a month had
// no decisions, with a marker where the workspace came into use. Same columns as the monthly bars below.
// The line is SVG stretched to the box (non-scaling stroke); dots and labels are HTML, so they stay round and crisp.
function Trend({ months }: { months: { month: string; label: string; cases: number; days: number | null; mode: string | null; inPeriod: boolean }[] }) {
  const values = months.flatMap(m => (m.days === null ? [] : [m.days]));
  if (values.length < 2) return null;
  const top = Math.max(5, Math.ceil(Math.max(...values) / 5) * 5);
  const ticks = [0, top / 2, top];
  const x = (i: number) => ((i + 0.5) / months.length) * 100;
  const y = (d: number) => 100 - (d / top) * 100;
  const segments: number[][] = [];
  months.forEach((m, i) => {
    if (m.days === null) return;
    const last = segments.at(-1);
    if (last && last.at(-1) === i - 1) last.push(i); else segments.push([i]);
  });
  const firstWorkspace = months.findIndex(m => m.month >= workspaceSince);
  const before = months.filter(m => m.mode === "manual" && m.days !== null);
  const latest = [...months].reverse().find(m => m.days !== null)!;
  const labelled = new Set([before.at(-1)?.month, latest.month]);
  const say = (m: (typeof months)[number]) => `${m.label}: ${m.days === null ? "no decisions" : `${daysText(m.days)} (${m.cases} ${m.cases === 1 ? "case" : "cases"})`}`;
  return <section className="an-card" aria-labelledby="trend">
    <header>
      <h2 id="trend">Days to a decision, month by month</h2>
      <span className="an-legend">median per month</span>
    </header>
    <div className="an-trend" role="img" aria-label={`Median days to a decision each month: ${months.map(say).join("; ")}`}>
      <div className="an-trend-plot">
        {ticks.map(t => <div key={t} className="an-trend-grid" style={{ top: `${y(t)}%` }}><small>{t}</small></div>)}
        {firstWorkspace > 0 && <>
          <div className="an-trend-mark" style={{ left: `${(firstWorkspace / months.length) * 100}%` }} />
          <small className="an-trend-note" style={{ left: `${(firstWorkspace / months.length) * 100}%` }}>Workspace in use</small>
        </>}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {segments.map(seg => <polyline key={seg[0]} points={seg.map(i => `${x(i)},${y(months[i].days!)}`).join(" ")} vectorEffect="non-scaling-stroke" />)}
        </svg>
        {months.map((m, i) => m.days === null ? null : <span key={m.month} className={`an-dot${m.inPeriod ? "" : " is-out"}${i >= months.length - 2 ? " is-end" : ""}`} style={{ left: `${x(i)}%`, top: `${y(m.days)}%` }} title={say(m)}>
          {labelled.has(m.month) && <b>{daysText(m.days)}</b>}
        </span>)}
      </div>
      <div className="an-trend-x" aria-hidden="true">{months.map(m => <small key={m.month}>{m.label}</small>)}</div>
    </div>
    <p className="an-foot">From the supplier&apos;s notice to an agreed plan. January to July were handled by email and spreadsheets; sample history in this demo.</p>
  </section>;
}

// The customer-notice date: the last day to tell customers, from the longest notice period that applies.
// Before the impact check it is not known yet; after it, a case with no affected customers needs none.
function Notice({ left, checked }: { left: number | null; checked: boolean }) {
  if (left === null) return <span className="an-notice is-none">{checked ? "None needed" : "Not checked yet"}</span>;
  if (left < 0) return <span className="an-notice is-late">Notice missed {daysText(-left)} ago</span>;
  return <span className={`an-notice ${left < 14 ? "is-soon" : ""}`}>{left === 0 ? "Notice due today" : `Notice due in ${daysText(left)}`}</span>;
}

// One small horizontal bar chart: a label, a bar, the number.
function Bars({ title, items, total, foot }: { title: string; items: { label: string; value: number; tone?: string }[]; total?: number; foot?: string }) {
  const max = Math.max(...items.map(i => i.value), 1);
  return <section className="an-card">
    <header><h2>{title}</h2>{total !== undefined && <strong className="an-total">{total}</strong>}</header>
    <ul className="an-hbars">
      {items.map(i => <li key={i.label}>
        <strong>{i.label}</strong>
        <i><b className={i.tone ? `is-${i.tone}` : undefined} style={{ width: i.value ? `max(4px, ${(i.value / max) * 100}%)` : 0 }} /></i>
        <em>{i.value}</em>
      </li>)}
    </ul>
    {foot && <p className="an-foot">{foot}</p>}
  </section>;
}
