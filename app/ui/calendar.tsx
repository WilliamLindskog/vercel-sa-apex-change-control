"use client";

import Link from "next/link";
import { useState } from "react";
import type { BoardCard } from "@/lib/board";
import { DAY } from "@/lib/case";
import { stages } from "@/lib/cases";

const parse = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const short = (time: number) => new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

// Planning view of the same cases, laid out as a table. Each case has its two deadlines in their own columns,
// "Tell customers by" and "Change", in words, then one bar from today to the change, all bars the same colour.
// A small notch on the bar marks the notice deadline while it is still ahead. Red text means a deadline that is
// missed or under 30 days away. Before the impact check the notice period isn't known yet.
export function CalendarView({ cards, userId, nameOf, now }: { cards: BoardCard[]; userId: string; nameOf: (id?: string) => string | undefined; now: number }) {
  const [showDone, setShowDone] = useState(false);
  const open = cards.filter(c => c.stage !== "done").sort((a, b) => parse(a.deadline) - parse(b.deadline));
  const done = cards.filter(c => c.stage === "done");

  const today = new Date(now);
  const start = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1);
  const lastDeadline = Math.max(now, ...open.map(c => parse(c.deadline)));
  const last = new Date(lastDeadline);
  const end = Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 1);
  const at = (time: number) => `${Math.min(100, Math.max(0, ((time - start) / (end - start)) * 100))}%`;

  const months: { label: string; from: number }[] = [];
  for (let d = new Date(start); d.getTime() < end; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)))
    months.push({ label: d.toLocaleDateString("en-GB", { month: "short", year: d.getUTCMonth() === 0 || months.length === 0 ? "numeric" : undefined, timeZone: "UTC" }), from: d.getTime() });

  return <div className="cal" role="table" aria-label="Open cases by date">
    <div className="cal-scroll">
      <div className="cal-head" role="row">
        <span className="cal-name" role="columnheader">Case</span>
        <span className="cal-date" role="columnheader">Tell customers by</span>
        <span className="cal-date" role="columnheader">Change</span>
        <div className="cal-track" role="columnheader">
          {months.map(m => <span key={m.from} className="cal-month" style={{ left: at(m.from) }}>{m.label}</span>)}
        </div>
      </div>

      <div className="cal-body">
        <div className="cal-grid" aria-hidden="true">
          {months.map(m => <i key={m.from} style={{ left: at(m.from) }} />)}
          <b className="cal-today" style={{ left: at(now) }}><span>Today</span></b>
        </div>

        {open.length === 0 && <p className="board-empty">No open cases</p>}
        {open.map(card => {
          const mine = card.waitingOn === userId;
          const due = parse(card.deadline);
          const daysLeft = Math.ceil((due - now) / DAY);
          const notice = card.noticeBy ? parse(card.noticeBy) : null;
          const noticeLate = notice !== null && notice < now;
          const noticeDays = notice !== null ? Math.ceil((notice - now) / DAY) : 0;
          return <Link key={card.id} href={`/cases/${card.id}`} role="row" data-case={card.id} className={`cal-row ${mine ? "is-mine" : ""}`}>
            <span className="cal-name" role="cell">
              <strong>{card.material}</strong>
              <span>
                <i className={`board-dot is-${card.stage}`} aria-hidden="true" />{stages.find(s => s.id === card.stage)?.label}
                {mine ? <span className="bc-turn">Your turn</span> : card.waitingOn ? <><span className={`avatar tiny tone-${card.waitingOn}`} aria-hidden="true" /><span className="cal-who">{nameOf(card.waitingOn)}</span></> : null}
              </span>
            </span>
            <span className="cal-date" role="cell">
              {notice === null ? <em>After impact check</em>
                : noticeLate ? <><strong className="is-late">Late</strong><em>was {short(notice)}</em></>
                : <><strong className={noticeDays < 30 ? "is-late" : undefined}>{short(notice)}</strong><em>{noticeDays} days</em></>}
            </span>
            <span className="cal-date" role="cell">
              <strong className={daysLeft < 30 ? "is-late" : undefined}>{short(due)}</strong><em>{daysLeft} days</em>
            </span>
            <span className="cal-track" role="cell">
              <span className="cal-bar" style={{ left: at(now), width: `calc(${at(due)} - ${at(now)})` }} />
              {notice !== null && !noticeLate && <span className="cal-notch" style={{ left: at(notice) }} />}
            </span>
          </Link>;
        })}

        {showDone && done.map(card => <Link key={card.id} href={`/cases/${card.id}`} role="row" className="cal-row is-done">
          <span className="cal-name" role="cell"><strong>{card.material}</strong><span><i className="board-dot is-done" aria-hidden="true" />{card.note ?? "Done"}</span></span>
          <span className="cal-date" role="cell"><em>Notices sent</em></span>
          <span className="cal-date" role="cell" />
          <span className="cal-track" role="cell" />
        </Link>)}
      </div>
    </div>

    <div className="cal-foot">
      <div className="cal-legend" aria-hidden="true">
        <span><i className="cal-key" />Today until the change</span>
        <span><i className="cal-key-notch" />Tell customers by</span>
      </div>
      {done.length > 0 && <button className="cal-more" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>{showDone ? "Hide done cases" : `Show ${done.length} done cases`}<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ transform: showDone ? "rotate(180deg)" : undefined }}><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg></button>}
    </div>
  </div>;
}
