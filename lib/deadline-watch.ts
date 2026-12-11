import { DAY, displayDate, type CaseState, type LogEntry, type SupplierChange } from "./case";
import { noticeFacts } from "./notices";

// Mango's deadline watch. Each case's workflow sleeps until the next customer-notice reminder and wakes on its own,
// so nobody has to remember to look. The dates come from the signed-off impact check (lib/notices.ts), never a model.
// Pure and deterministic: the workflow replays it with the same inputs and gets the same answer.

export type Reminder = { key: string; at: string; text: string };

// Days before the notice date, then the day itself, then the day after (missed). 09:00 UTC, a working morning in Europe and the US.
const POINTS = [14, 3, 0, -1] as const;

const morning = (isoDate: string, daysBefore: number) => new Date(Date.parse(`${isoDate}T09:00:00Z`) - daysBefore * DAY).toISOString();

function wording(market: string, tellBy: string, daysBefore: number, deadline: string) {
  const by = displayDate(tellBy);
  if (daysBefore > 0) return `Mango: the ${market} customer notice is due in ${daysBefore} days (by ${by}) and the plan isn't sent yet`;
  if (daysBefore === 0) return `Mango: the ${market} customer notice is due today (${by}) and the plan isn't sent yet`;
  return `Mango: the ${market} customer notice date passed (${by}). Customers still need telling before the change on ${displayDate(deadline)}`;
}

// The reminders already given are kept in the case history, so a replay or a restart never repeats one.
// A later reminder covers the earlier ones for the same notice: once "due today" is given, "3 days" is moot.
function covered(log: LogEntry[]) {
  const keys = log.flatMap(entry => (entry.kind === "mango" && entry.key ? [entry.key] : []));
  return (key: string) => {
    const [notice, days] = [key.slice(0, key.lastIndexOf(":")), Number(key.slice(key.lastIndexOf(":") + 1))];
    return keys.some(k => k.slice(0, k.lastIndexOf(":")) === notice && Number(k.slice(k.lastIndexOf(":") + 1)) <= days);
  };
}

// What the watch should do now: give a reminder that is due (only the latest that has passed for each notice, so a case
// opened late is flagged once, not four times), or sleep until the next one. Nothing to watch once the plan is sent.
export function deadlineWatch(state: CaseState, change: SupplierChange, now: number): { due: Reminder | null; next: Reminder | null } {
  if (state.routed || state.assessing || !state.assessment) return { due: null, next: null };
  const isCovered = covered(state.log);
  const reminders = noticeFacts(change, state.assessment.assessment.findings)
    .flatMap(facts => POINTS.map(days => ({ key: `${facts.market}:${facts.tellBy}:${days}`, at: morning(facts.tellBy, days), text: wording(facts.market, facts.tellBy, days, change.deadline) })))
    .filter(r => !isCovered(r.key))
    .sort((a, b) => a.at.localeCompare(b.at));
  const passed = reminders.filter(r => Date.parse(r.at) <= now);
  return { due: passed.at(-1) ?? null, next: reminders.find(r => Date.parse(r.at) > now) ?? null };
}
