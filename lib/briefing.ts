import { DAY, daysUntil } from "./case";
import type { BoardCard } from "./board";
import { findUser } from "./users";

// Mango's briefing: what needs one person today, worked out from the board (the same live case state everyone sees).
// No model is involved, so it costs nothing, can't invent urgency, and the badge, the panel and the morning cron agree.

export type BriefingItem = { caseId: string; material: string; text: string; tone: "urgent" | "soon" | "info" };

// A case that has sat on one person this long without anything happening is called out as stalled.
export const STALLED_DAYS = 5;

const first = (id?: string) => findUser(id ?? "")?.name.split(" ")[0] ?? "someone";

function yourStep(card: BoardCard, userId: string) {
  if (card.stage === "new") return "Run the impact check";
  if (card.stage === "ready") return "Everything is signed, so send the plan";
  if (card.blocked) return "A record is missing. Answer the open question";
  // Sent back: to the lead, the impact check is theirs to redo; to a reviewer, their sign-off.
  if (card.note === "Sent back") return card.people[0] === userId ? "It was sent back to you. Read the reason and run the impact check again" : "It was sent back to you. Read the reason and sign again";
  return "Your sign-off is next";
}

function noticeText(noticeBy: string, now: number) {
  const days = daysUntil(noticeBy, now);
  if (days < 0) return `the customer notice date passed ${-days} ${-days === 1 ? "day" : "days"} ago`;
  if (days === 0) return "the customer notice is due today";
  return `the customer notice is due in ${days} ${days === 1 ? "day" : "days"}`;
}

export function briefingFor(userId: string, cards: BoardCard[], now = Date.now()): BriefingItem[] {
  const items: (BriefingItem & { rank: number })[] = [];
  for (const card of cards) {
    if (card.stage === "done" || card.stage === "assessing") continue;
    const yours = card.waitingOn === userId;
    const leads = card.people[0] === userId;
    if (!yours && !leads) continue;

    const notice = card.noticeBy ? daysUntil(card.noticeBy, now) : null;
    const idle = card.waitingSince ? Math.floor((now - Date.parse(card.waitingSince)) / DAY) : 0;
    const stalled = idle >= STALLED_DAYS;
    const tone: BriefingItem["tone"] = notice !== null && notice <= 3 ? "urgent" : (notice !== null && notice <= 14) || stalled || card.blocked ? "soon" : "info";
    const why = [notice !== null && notice <= 14 ? noticeText(card.noticeBy!, now) : null, stalled ? `no change for ${idle} days` : null].filter(Boolean).join(", ");

    const reason = why ? ` ${why[0].toUpperCase()}${why.slice(1)}.` : "";
    if (yours) items.push({ caseId: card.id, material: card.material, text: `${yourStep(card, userId)}.${reason}`, tone, rank: notice ?? 999 });
    // The lead hears about a case waiting on someone else only when it needs a nudge.
    else if (tone !== "info") items.push({ caseId: card.id, material: card.material, text: `Waiting on ${first(card.waitingOn)}.${reason || (card.blocked ? " A record is missing." : "")} A check-in may help.`, tone, rank: notice ?? 999 });
  }
  const order = { urgent: 0, soon: 1, info: 2 };
  return items.sort((a, b) => order[a.tone] - order[b.tone] || a.rank - b.rank).map(({ rank, ...item }) => item);
}
