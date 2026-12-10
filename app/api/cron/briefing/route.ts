import { boardCards } from "@/lib/board";
import { briefingFor } from "@/lib/briefing";
import { users } from "@/lib/users";

export const maxDuration = 60;

// Mango's morning round (weekdays, 07:00 UTC, see vercel.ts). It reads every case, which also opens any case that
// has no workflow yet so its deadline watch starts, and works out each person's briefing. Today it only records
// what it found; phase 2 sends each briefing to Slack or Teams through Vercel Connect. Read-only: no model, no
// change to any case.
//
// Vercel sends CRON_SECRET as a bearer token. Without one set, a deployment refuses every call.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const deployed = Boolean(process.env.VERCEL_ENV) && process.env.VERCEL_ENV !== "development";
  const allowed = secret ? request.headers.get("authorization") === `Bearer ${secret}` : !deployed;
  if (!allowed) return Response.json({ error: "Not allowed." }, { status: 401 });

  const cards = await boardCards();
  const people = users.map(user => ({ user: user.id, items: briefingFor(user.id, cards) }));
  for (const { user, items } of people) {
    console.info("apex_mango_briefing", JSON.stringify({ user, items: items.length, urgent: items.filter(i => i.tone === "urgent").map(i => i.caseId), soon: items.filter(i => i.tone === "soon").map(i => i.caseId) }));
  }
  return Response.json({ ok: true, cases: cards.length, people: people.filter(p => p.items.length).length });
}
