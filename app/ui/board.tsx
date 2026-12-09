"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { sendCaseAction } from "@/app/ui/case-action";
import { askMango, HelperAvatar } from "@/app/ui/assistant";
import { CalendarView } from "@/app/ui/calendar";
import type { BoardCard } from "@/lib/board";
import { stages, type Stage } from "@/lib/cases";
import type { User } from "@/lib/users";

// How many cards a column shows before "Show all": fewer on a phone, and fewer in Done, which is history.
const LIMIT = { desk: 5, phone: 3, doneDesk: 3, donePhone: 2 };
const daysUntil = (date: string, now: number) => Math.ceil((new Date(date).getTime() - now) / 86_400_000);
const dayCount = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

// The next date that matters for an open case, in words: the customer-notice deadline once the impact check
// has set one and the plan isn't sent, otherwise the change date. Past dates say so plainly.
function nextDate(card: BoardCard, now: number): { text: string; tone?: "soon" | "late" } | null {
  if (card.stage === "done") return null;
  const change = daysUntil(card.due, now);
  if (change < 0) return { text: `Change ${dayCount(-change)} overdue`, tone: "late" };
  if (card.noticeBy && !card.sentAt) {
    const notice = daysUntil(card.noticeBy, now);
    if (notice < 0) return { text: `Change in ${dayCount(change)} · notice late`, tone: "late" };
    return { text: `Tell customers in ${dayCount(notice)}`, tone: notice < 30 ? "soon" : undefined };
  }
  return { text: `Change in ${dayCount(change)}`, tone: change < 30 ? "soon" : undefined };
}

// Moves a drag may trigger on a case. Each one is a real case command, checked again by the workflow.
const allowedMoves: Partial<Record<`${Stage}>${Stage}`, { command: "assess" | "route"; label: string }>> = {
  "new>assessing": { command: "assess", label: "Running the impact check. You can leave: it keeps running, and the card moves when it's done." },
  "ready>done": { command: "route", label: "Sending the plan…" },
};
const whyNot = (from: Stage, to: Stage) =>
  to === "review" || to === "ready" ? "Sign-offs happen on the case page: Technical, then Quality, then Regulatory."
  : to === "done" ? "Only cases in Ready to send can move to Done. Technical, Quality and Regulatory sign off first, on the case page."
  : to === "assessing" && from !== "new" ? "This case has already been checked. Run it again from the case page."
  : "Cases only move forward.";

export function Board({ cards: allCards, user, directory, view, now }: { cards: BoardCard[]; user: User; directory: User[]; view: "board" | "calendar"; now: number }) {
  const router = useRouter();
  const userId = user.id;
  const [onlyMine, setOnlyMine] = useState(false);
  const mine = allCards.filter(c => c.waitingOn === userId);
  const cards = onlyMine ? mine : allCards;
  const nameOf = (id?: string) => directory.find(d => d.id === id)?.name.split(" ")[0];
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  // A notice can carry one confirming action: the move waits until the person presses it.
  const [notice, setNotice] = useState<{ text: string; tone: "info" | "warn"; confirm?: { label: string; run: () => void } } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  // A notice belongs to the view it came from, and a plain warning fades after a few seconds.
  useEffect(() => setNotice(null), [view]);
  useEffect(() => {
    if (notice?.tone !== "warn" || notice.confirm) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  const [opened, setOpened] = useState<Stage[]>([]);

  function move(card: BoardCard, to: Stage) {
    if (card.stage === to) return;
    const move = allowedMoves[`${card.stage}>${to}`];
    if (!move) { setNotice({ text: whyNot(card.stage, to), tone: "warn" }); return; }
    if (card.waitingOn !== user.id) { setNotice({ text: "Switch to the assigned case lead to make this move.", tone: "warn" }); return; }
    // Sending the plan reaches people outside the case team, so a drop alone never sends it.
    if (move.command === "route") {
      setNotice({ text: `Send the plan for ${card.title} to Purchasing and Customer Service?`, tone: "warn", confirm: { label: "Send the plan", run: () => apply(card, move) } });
      return;
    }
    apply(card, move);
  }

  async function apply(card: BoardCard, move: { command: "assess" | "route"; label: string }) {
    setPending(card.id); setNotice({ text: move.label, tone: "info" });
    try {
      // Wait for the workflow to apply it, then re-read the board from the server.
      let reads = 0;
      const { rejected, failed } = await sendCaseAction(card.id, { type: move.command }, { runId: card.runId, version: card.version }, () => {
        if (++reads === 3) router.refresh(); // show it in the Checking column while it runs
      });
      setNotice(rejected ? { text: `Not accepted: ${rejected}.`, tone: "warn" } : failed ? { text: failed, tone: "warn" } : null);
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "That move didn't go through.", tone: "warn" });
    } finally {
      setPending(null);
      router.refresh();
    }
  }

  // One drop zone per stage, left to right.
  const drop = (stage: Stage) => ({
    onDragOver: (event: React.DragEvent) => { event.preventDefault(); setOver(stage); },
    onDragLeave: () => setOver(current => current === stage ? null : current),
    onDrop: (event: React.DragEvent) => { event.preventDefault(); setOver(null); const card = cards.find(c => c.id === dragging); setDragging(null); if (card) move(card, stage); },
  });
  const dragProps = (card: BoardCard) => ({
    onDragStart: () => { setDragging(card.id); setNotice(null); },
    onDragEnd: () => { setDragging(null); setOver(null); },
  });
  const column = (stage: (typeof stages)[number]) => {
    const done = stage.id === "done";
    // Most relevant first, so the cards past the limit are the ones that can wait:
    // Done shows the latest plans; working columns show your turn first, then the soonest change date.
    const list = cards.filter(c => c.stage === stage.id).sort(done
      ? (a, b) => (b.sentAt ?? "").localeCompare(a.sentAt ?? "")
      : (a, b) => Number(b.waitingOn === userId) - Number(a.waitingOn === userId) || Date.parse(a.due) - Date.parse(b.due));
    // CSS hides the cards past the limit for the screen size; the button appears only when that hides any.
    const open = opened.includes(stage.id);
    const yours = list.filter(c => c.waitingOn === userId).length;
    const overflow = [list.length > (done ? LIMIT.doneDesk : LIMIT.desk) && "is-over-desk", list.length > (done ? LIMIT.donePhone : LIMIT.phone) && "is-over-phone"].filter(Boolean).join(" ");
    return <section key={stage.id} className={`board-col is-${stage.id} ${yours ? "has-yours" : ""} ${over === stage.id ? "is-over" : ""}`} aria-label={stage.label} {...drop(stage.id)}>
      <header><span className={`board-dot is-${stage.id}`} aria-hidden="true" /><h2>{stage.label}</h2>{/* One count per column; its marigold part is how many of them wait on you, the colour of "Your turn". */}
        <span className={`board-count ${yours ? "has-yours" : ""}`} title={yours ? `${yours} of ${list.length} need you` : undefined}>
          {yours > 0 && <b aria-hidden="true">{yours}</b>}<span aria-hidden="true">{list.length}</span>
          <span className="visually-hidden">{list.length} {list.length === 1 ? "case" : "cases"}{yours ? `, ${yours} ${yours === 1 ? "needs" : "need"} you` : ""}</span>
        </span></header>
      <div className={`board-cards ${open ? "is-open" : ""}`}>
        {list.map(card => <CardView key={card.id} card={card} now={now} userId={userId} waitingName={nameOf(card.waitingOn)} pending={pending === card.id} {...dragProps(card)} />)}
        {list.length === 0 && <p className="board-empty">Nothing here</p>}
        {overflow && <button className={`board-more ${overflow}`} onClick={() => setOpened(open ? opened.filter(s => s !== stage.id) : [...opened, stage.id])} aria-expanded={open}>{open ? "Show fewer" : `Show all ${list.length}`}</button>}
      </div>
    </section>;
  };

  return <>
    <div className="board-head">
      <h1>Supplier changes</h1>
      {/* Two views of the same cases. Links, so each view has its own address to share or bookmark. */}
      <nav className="view-switch" aria-label="View">
        <Link href="/cases" aria-current={view === "board" ? "page" : undefined}>Board</Link>
        <Link href="/cases?view=calendar" aria-current={view === "calendar" ? "page" : undefined}>Calendar</Link>
      </nav>
      {/* Mango reads the same cases and explains what is holding each one up. */}
      <button className="board-ask" onClick={() => askMango("Which cases are stuck, blocked or at risk of missing a deadline, and why? What would move each one forward?")}><HelperAvatar size={22} />What's holding things up?</button>
      <label className="board-filter"><input type="checkbox" checked={onlyMine} onChange={event => setOnlyMine(event.target.checked)} /> Only mine</label>
    </div>
    {notice && <p className={`board-notice is-${notice.tone}`} role="status">
      {notice.text}
      {notice.confirm && <button className="board-notice-confirm" onClick={notice.confirm.run}>{notice.confirm.label}</button>}
      {notice.confirm ? <button className="board-notice-cancel" onClick={() => setNotice(null)}>Cancel</button> : <button onClick={() => setNotice(null)} aria-label="Dismiss">×</button>}
    </p>}
    {view === "calendar" ? <CalendarView cards={cards} userId={userId} nameOf={nameOf} now={now} /> :
    <div className="board">{stages.map(column)}</div>}
  </>;
}


function CardView({ card, now, userId, waitingName, pending, onDragStart, onDragEnd }: { card: BoardCard; now: number; userId: string; waitingName?: string; pending: boolean; onDragStart: () => void; onDragEnd: () => void }) {
  const when = nextDate(card, now);
  const mine = card.waitingOn === userId;
  const body = <>
    <div className="bc-top">
      <span className="bc-id" title={card.id}>#{card.id.split("-").pop()}</span>
      {card.blocked && <span className="pill pill-blocked" title={card.note}>Blocked</span>}
    </div>
    <h3 title={card.does ? `${card.material}: ${card.does}` : card.material}>{card.material}</h3>
    {card.becomes && <p className="bc-change" title={`Raw material from ${card.supplier}`}><span aria-label="becomes">→</span> {card.becomes}</p>}
    {when && <p className={`bc-when ${when.tone ? `is-${when.tone}` : ""}`}>{when.text}</p>}
    <div className="bc-progress" aria-label={`Step ${card.step} of 6`}>{[1, 2, 3, 4, 5, 6].map(n => <i key={n} className={n <= card.step ? "is-on" : undefined} />)}</div>
    {/* Whose turn it is: the one thing a person scanning the board needs from each card. */}
    <div className="bc-foot">
      {mine ? <span className="bc-turn">Your turn</span>
        : card.waitingOn ? <span className="bc-waiting"><span className={`avatar tiny tone-${card.waitingOn}`} aria-hidden="true" />Waiting for {waitingName}</span>
        : <span className="bc-waiting">{card.stage === "done" ? card.note ?? "Closed" : "Running…"}</span>}
    </div>
    {pending && <span className="bc-pending" aria-hidden="true" />}
  </>;
  // Every case opens, and every drag is a real command checked by that case's workflow.
  return <article data-case={card.id} className={`board-card ${mine ? "is-mine" : ""} ${pending ? "is-pending" : ""}`} draggable onDragStart={onDragStart} onDragEnd={onDragEnd} aria-busy={pending}>
    <Link href={`/cases/${card.id}`} className="bc-link" draggable={false}>{body}</Link>
  </article>;
}
