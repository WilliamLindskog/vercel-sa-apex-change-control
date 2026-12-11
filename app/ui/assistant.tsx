"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { tool } from "@/lib/connections";
import type { User } from "@/lib/users";
import { HelperAvatar, HelperBuddy, SlackMark } from "./mango-art";
import "./assistant.css";

// Mango has one way in: the round button. A page tells Mango what is on it: a case page names its case, so
// "this case" means something, and offers suggestions for it that show inside Mango in place of the general ones.
type Suggestion = { label: string; prompt: string };
type MangoPage = { caseId?: string; suggestions: Suggestion[] };
export function useMangoPage(page: MangoPage) {
  const key = JSON.stringify(page);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("mango:page", { detail: JSON.parse(key) }));
    return () => { window.dispatchEvent(new CustomEvent("mango:page", { detail: { suggestions: [] } })); };
  }, [key]);
}

const starters = (user: User): Suggestion[] => [
  "What should I focus on today?",
  "Which cases are stuck, blocked or at risk of missing a deadline, and why?",
  user.id === "quinn" ? "Check in with Rachel on UV absorber UV-5" : "Check in with Quinn on Wax W-210",
  "Draft a Q4 report for Coatings",
].map(text => ({ label: text.startsWith("Which cases") ? "What's holding things up?" : text, prompt: text }));

type BriefingItem = { caseId: string; material: string; text: string; tone: "urgent" | "soon" | "info" };

// Mango's briefing: what needs this person today (app/api/briefing). Fetched when the page loads and each time Mango
// opens, so the badge is current without polling. Nothing to show means nothing needs them.
function useBriefing(open: boolean) {
  const [items, setItems] = useState<BriefingItem[] | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/briefing").then(r => (r.ok ? r.json() : null)).then(data => { if (live && data) setItems(data.items); }).catch(() => {});
    return () => { live = false; };
  }, [open]);
  return items;
}

function Briefing({ items }: { items: BriefingItem[] }) {
  if (!items.length) return <p className="as-brief-none">Nothing needs you today.</p>;
  return <div className="as-brief">
    <span className="as-brief-title">Needs you today</span>
    <ul>{items.slice(0, 5).map(item => <li key={item.caseId} className={`is-${item.tone}`}>
      <Link href={`/cases/${item.caseId}`}><strong>{item.material}</strong><span>{item.text}</span></Link>
    </li>)}</ul>
    {items.length > 5 && <span className="as-brief-more">and {items.length - 5} more on the board</span>}
  </div>;
}

type CaseRecord = { id: string; system: string; title: string; detail: string };
// One or more record IDs in square brackets, e.g. [FG-420-EU] or [QMS-07, REG-EU-07].
const CITED = /(\[[A-Z][A-Z0-9]*-[A-Z0-9-]+(?:,\s*[A-Z][A-Z0-9]*-[A-Z0-9-]+)*\])/;

// Just enough formatting for short answers: bullet lines, **bold**, and a line that is only bold as a section label.
// A cited record, [QMS-07], shows as a small tag naming the record. Dashes used as punctuation become colons.
function Formatted({ text: raw, records }: { text: string; records: Map<string, CaseRecord> }) {
  const text = raw.replace(/\s+(?:—|–|--)\s+/g, ": ");
  const cite = (piece: string, key: number) => {
    const ids = piece.slice(1, -1).split(/,\s*/);
    return <span key={key} className="as-cites">{ids.map(id => { const record = records.get(id); return <code key={id} className={`ev-chip is-${record?.system === "Supplier notice" ? "SUP" : record?.system ?? "SUP"}`} title={record ? `${record.title.split(" | ")[1] ?? record.title}: ${record.detail}` : undefined}>{id}</code>; })}</span>;
  };
  const inline = (piece: string, key: number) => piece.split(CITED).map((part, i) => i % 2 ? cite(part, key * 100 + i) : part);
  const bold = (line: string) => line.split(/(\*\*[^*]+\*\*)/g).map((piece, i) => piece.startsWith("**") && piece.endsWith("**") ? <strong key={i}>{piece.slice(2, -2)}</strong> : inline(piece, i));
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => { if (list.length) blocks.push(<ul key={blocks.length}>{list.map((item, i) => <li key={i}>{bold(item)}</li>)}</ul>); list = []; };
  for (const line of text.split("\n")) {
    const item = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
    if (item) list.push(item[1]);
    else if (/^\s*\*\*[^*]+\*\*\s*:?\s*$/.test(line)) { flush(); blocks.push(<p key={blocks.length} className="as-section">{line.replace(/[*:]/g, "").trim()}</p>); }
    else { flush(); if (line.trim()) blocks.push(<p key={blocks.length}>{bold(line)}</p>); }
  }
  flush();
  return <>{blocks}</>;
}

type Draft = { ok: true; caseId: string; material: string; to: { id: string; name: string; role: string }; message: string } | { ok: false; error: string };

type Report = { ok: true; title: string; period: string; line?: string; summary: string; highlights: string[]; watch: string[] };

// Copy text to the clipboard, and say "Copied" on the button for a moment.
function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch {} };
  return { copied, copy };
}

// A report the user can paste into an email or a deck, plus a link to the same numbers on the Analytics page.
function ReportCard({ report }: { report: Report }) {
  const text = [report.title, "", report.summary, "", ...report.highlights.map(h => `• ${h}`), ...(report.watch.length ? ["", "To watch:", ...report.watch.map(w => `• ${w}`)] : [])].join("\n");
  const { copied, copy } = useCopy(text);
  return <div className="as-draft as-report">
    <strong className="as-report-title">{report.title}</strong>
    <p>{report.summary}</p>
    <ul>{report.highlights.map((h, i) => <li key={i}>{h}</li>)}</ul>
    {report.watch.length > 0 && <><span className="as-report-sub">To watch</span><ul>{report.watch.map((w, i) => <li key={i}>{w}</li>)}</ul></>}
    <div className="as-draft-actions">
      <button className="btn btn-primary" onClick={copy}>{copied ? "Copied" : "Copy report"}</button>
      <Link className="as-link" href={`/analytics?period=${report.period}${report.line ? `&line=${report.line}` : ""}`}>Open analytics</Link>
    </div>
  </div>;
}

function DraftCard({ draft }: { draft: Draft }) {
  const { copied, copy } = useCopy(draft.ok ? draft.message : "");
  const [slackHelp, setSlackHelp] = useState(false);
  if (!draft.ok) return <p className="as-note">{draft.error}</p>;
  const first = draft.to.name.split(" ")[0];
  // Sending needs a real Slack connection (Vercel Connect). Until there is one, say so and offer the way there.
  const slack = tool("slack");
  return <div className="as-draft">
    <div className="as-draft-to"><span className={`avatar tiny tone-${draft.to.id}`} aria-hidden="true" /><span>To <strong>{first}</strong> | {draft.material}</span></div>
    <p>{draft.message}</p>
    <div className="as-draft-actions">
      <button className="btn btn-primary" onClick={copy}>{copied ? "Copied" : "Copy message"}</button>
      <button className="btn as-slack" onClick={() => setSlackHelp(!slackHelp)} aria-expanded={slackHelp}><SlackMark />Send in Slack</button>
      <Link className="as-link" href={`/cases/${draft.caseId}`}>Open case</Link>
    </div>
    {slackHelp && !slack.connected && <div className="as-slack-help" role="status">
      <strong>Slack isn't connected yet</strong>
      <span>Once IT approves Slack, you connect your own account and Mango can message {first} directly. Until then, copy the message.</span>
      <Link className="as-link" href="/connections">See Connections</Link>
    </div>}
  </div>;
}

export function Assistant({ user }: { user: User }) {
  // Floats over the page, so it starts closed unless the person left it open (remembered per browser).
  const [open, setOpen] = useState(false);
  useEffect(() => { try { setOpen(localStorage.getItem("apex-helper") === "open" && window.matchMedia("(min-width: 861px)").matches); } catch {} }, []);
  const onToggle = () => { setOpen(!open); try { localStorage.setItem("apex-helper", open ? "closed" : "open"); } catch {} };
  const { messages, sendMessage, status, error, setMessages } = useChat({ transport: new DefaultChatTransport({ api: "/api/assistant" }) });
  const [input, setInput] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";
  const briefing = useBriefing(open);
  const pressing = briefing?.filter(item => item.tone !== "info").length ?? 0;

  useEffect(() => { end.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [messages, status]);

  const [page, setPage] = useState<MangoPage>({ suggestions: [] });
  useEffect(() => {
    const onPage = (event: Event) => setPage((event as CustomEvent<MangoPage>).detail);
    window.addEventListener("mango:page", onPage);
    return () => window.removeEventListener("mango:page", onPage);
  }, []);
  const pageSuggestions = page.suggestions;
  const suggestions = pageSuggestions.length ? pageSuggestions : starters(user);

  const send = (text: string) => { if (!text.trim() || busy) return; sendMessage({ text }, { body: { caseId: page.caseId } }); setInput(""); };

  // The records Mango read in this chat, so a cited ID can say what it is.
  const records = new Map<string, CaseRecord>();
  for (const message of messages) for (const part of message.parts) {
    if (part.type === "tool-getCase" && part.state === "output-available") for (const record of (part.output as { records?: CaseRecord[] }).records ?? []) records.set(record.id, record);
  }

  // A chat window that opens above the page from a round button in the lower right. The chat stays in memory when closed.
  const launcher = <button className={`as-launcher ${open ? "is-open" : ""}`} onClick={onToggle} aria-label={open ? "Close Mango" : pressing ? `Open Mango: ${pressing} ${pressing === 1 ? "thing needs" : "things need"} you today` : "Open Mango"} aria-expanded={open} aria-controls="helper-window">
    {!open && <span className="as-hello" aria-hidden="true">{pressing ? `${pressing} ${pressing === 1 ? "thing needs" : "things need"} you` : "Ask Mango"}</span>}
    <HelperBuddy thinking={busy} />
    {!open && pressing > 0 && <b className="as-count" aria-hidden="true">{pressing}</b>}
    {!open && !pressing && messages.length > 0 && <i className="as-dot" aria-hidden="true" />}
  </button>;
  if (!open) return launcher;

  return <>{launcher}<section className="assistant" id="helper-window" role="dialog" aria-label="Mango">
    <header className="as-head">
      <HelperAvatar size={34} thinking={busy} />
      <div><strong>Mango</strong><span>Plans your day, nudges people</span></div>
      {messages.length > 0 && <button className="as-icon" onClick={() => setMessages([])} title="New chat" aria-label="New chat">
        <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8a5.5 5.5 0 1 0 1.7-4M2.5 2.5V5H5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>}
      <button className="as-icon" onClick={onToggle} aria-label="Minimise Mango">
        <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
    </header>

    <div className="as-body" aria-live="polite">
      {messages.length === 0 && <div className="as-empty">
        <HelperAvatar size={60} />
        <p>Hi {user.name.split(" ")[0]}. I can sort your day, draft a check-in or write a report.</p>
        {briefing && <Briefing items={briefing} />}
        <div className="as-starters">{suggestions.map(s => <button key={s.label} onClick={() => send(s.prompt)}>{s.label}</button>)}</div>
      </div>}

      {messages.map(message => <div key={message.id} className={`as-msg is-${message.role}`}>
        {message.parts.map((part, i) => {
          if (part.type === "text") return message.role === "user" ? <p key={i}>{part.text}</p> : <Formatted key={i} text={part.text} records={records} />;
          if (part.type === "tool-getBoard" || part.type === "tool-getHoldUps") return <span key={i} className="as-tool">{part.state === "output-available" ? "Checked the board" : "Checking the board…"}</span>;
          if (part.type === "tool-getMyDay") return <span key={i} className="as-tool">{part.state === "output-available" ? "Checked your day" : "Checking your day…"}</span>;
          if (part.type === "tool-getCase") return <span key={i} className="as-tool">{part.state === "output-available" ? "Read the case records" : "Reading the case records…"}</span>;
          if (part.type === "tool-getAnalytics") return <span key={i} className="as-tool">{part.state === "output-available" ? "Checked analytics" : "Checking analytics…"}</span>;
          if (part.type === "tool-draftReport") return part.state === "output-available" ? <ReportCard key={i} report={part.output as Report} /> : <span key={i} className="as-tool">Drafting a report…</span>;
          if (part.type === "tool-draftCheckIn") return part.state === "output-available" ? <DraftCard key={i} draft={part.output as Draft} /> : <span key={i} className="as-tool">Drafting a check-in…</span>;
          return null;
        })}
      </div>)}

      {status === "submitted" && <div className="as-msg is-assistant"><span className="as-typing" aria-label="Thinking"><i /><i /><i /></span></div>}
      {error && <p className="as-note is-error">Something went wrong. Try again in a moment.</p>}
      <div ref={end} />
    </div>

    {messages.length > 0 && pageSuggestions.length > 0 && !busy && <div className="as-starters as-starters-row">{pageSuggestions.map(s => <button key={s.label} onClick={() => send(s.prompt)}>{s.label}</button>)}</div>}
    <form className="as-input" onSubmit={event => { event.preventDefault(); send(input); }}>
      <input value={input} onChange={event => setInput(event.target.value)} placeholder="Ask about your cases…" aria-label="Message" />
      <button className="as-send" disabled={busy || !input.trim()} aria-label="Send">
        <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3m0 0L3.5 7.5M8 3l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
    </form>
  </section></>;
}
