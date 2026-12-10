import { convertToModelMessages, createUIMessageStreamResponse, hasToolCall, stepCountIs, streamText, tool, toUIMessageStream, type UIMessage } from "ai";
import type { GatewayProviderOptions } from "@ai-sdk/gateway";
import { z } from "zod";
import { aiAvailable, FALLBACK_MODELS, PRIMARY_MODEL } from "@/lib/assessment";
import { analytics, periods, productLines } from "@/lib/analytics";
import { boardCards } from "@/lib/board";
import { briefingFor } from "@/lib/briefing";
import { daysUntil, marketLabel, statusLabel } from "@/lib/case";
import { latestState, openCase } from "@/lib/case-store";
import { stages } from "@/lib/cases";
import { findChange } from "@/lib/changes";
import { overHourlyLimit } from "@/lib/rate-limit";
import { currentUser } from "@/lib/session";
import { reviewOrder, users } from "@/lib/users";

export const maxDuration = 30;

// Spend guards. The AI Gateway budget ($5/month) is the hard cap; these keep one person from using it up.
const MAX_HISTORY = 12;          // only the latest turns go to the model
const MAX_OUTPUT_TOKENS = 900;
const MAX_STEPS = 5;             // read the board, a case or analytics, maybe draft something, answer
const PER_USER_PER_HOUR = 30;

// Which section of a "what's holding things up" answer a case belongs in, and why, decided here so the model
// lists each case once, with the exact reason, and never has to judge dates itself.
function holdUp(card: Awaited<ReturnType<typeof boardCards>>[number]): { attention: string | null; reason: string | null } {
  if (card.stage === "done") return { attention: null, reason: null };
  if (card.blocked) return { attention: "Blocked", reason: (card.note ?? "a record is missing").toLowerCase() };
  if (card.noticeBy && daysUntil(card.noticeBy) < 0) return { attention: "Customer notice missed", reason: `the customer notice was due ${dayMonth(card.noticeBy)}` };
  if (card.noticeBy && daysUntil(card.noticeBy) < 30) return { attention: "Due within 30 days", reason: `customers must be told by ${dayMonth(card.noticeBy)}, in ${daysUntil(card.noticeBy)} days` };
  if (daysUntil(card.deadline) < 30) return { attention: "Due within 30 days", reason: `the change takes effect ${dayMonth(card.deadline)}, in ${daysUntil(card.deadline)} days` };
  return { attention: null, reason: null };
}

const dayMonth = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

// One case as its page shows it: the change, the impact check with the records each finding cites, open questions,
// sign-offs and recent history. Mango answers questions about a case from this and nothing else.
async function caseFile(caseId: string) {
  const change = await findChange(caseId);
  if (!change) return { error: "There is no case with that ID." };
  const state = await latestState(await openCase(caseId));
  if (!state) return { error: "The case is still opening. Try again in a moment." };
  const run = state.assessment;
  const records = new Map([...change.documents, ...(run?.sources ?? [])].map(r => [r.id, { id: r.id, system: r.system, title: r.title, detail: r.detail }]));
  return {
    caseId, material: change.materialName, becomes: change.becomes, supplier: change.supplier,
    change: change.change, materialImpact: change.materialImpact, changeTakesEffect: dayMonth(change.deadline),
    impactCheck: !run ? "Not run yet." : state.assessing ? "Running now." : {
      summary: run.assessment.summary,
      findings: run.assessment.findings.map(f => ({ product: f.product, market: marketLabel(f.market), status: statusLabel[f.disposition], why: f.rationale, records: f.evidenceIds, customerNoticeDays: f.noticeDays })),
      openQuestions: run.assessment.openQuestions.map(q => ({ product: q.finishedGood, question: q.detail, whoResolves: q.owner })),
    },
    records: [...records.values()],
    signOffs: reviewOrder.map(role => ({ assessment: role, signedBy: state.signOffs[role]?.reviewer ?? null, note: state.signOffs[role]?.note ?? null })),
    planSent: state.routed ? `by ${state.routed.by} on ${dayMonth(state.routed.at.slice(0, 10))}` : "not yet",
    recentHistory: state.log.slice(-8).map(entry => `${dayMonth(entry.at.slice(0, 10))}: ${entry.text}`),
  };
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (!aiAvailable()) return Response.json({ error: "The assistant needs AI Gateway, which isn't set up in this environment." }, { status: 503 });

  if (await overHourlyLimit("assistant", user.id, PER_USER_PER_HOUR)) return Response.json({ error: "That's a lot of questions for one hour. Try again a little later." }, { status: 429 });

  // caseId: the case page the person has open, if any, so "this case" means something.
  const { messages, caseId }: { messages: UIMessage[]; caseId?: string } = await request.json();
  const openChange = typeof caseId === "string" ? await findChange(caseId) : null;
  const nameOf = (id?: string) => users.find(u => u.id === id);

  const result = streamText({
    model: PRIMARY_MODEL,
    system: [
      `You are Mango, the team assistant. You help ${user.name} (${user.title}) at Apex Additives keep supplier-change cases moving.`,
      `Today is ${new Date().toDateString()}.`,
      openChange ? `${user.name.split(" ")[0]} has the case for ${openChange.materialName} (${openChange.id}) open. "This case", "here" or a product name without a case means that one.` : "",
      "Always call getBoard or getCase before talking about cases; never guess a case, person, stage, date or finding.",
      [
        "For a question about one case (why a product is a re-test, what a record says, who signed, what is left, what is holding it up), call getCase and answer only from what it returns, in at most 4 short bullets or sentences.",
        "After each statement drawn from a record, cite that record by its ID in square brackets, e.g. [QLF-US-14] or [SUP-02], using only IDs that getCase returned in records or findings. Sign-offs, the plan and history are not records: state them without a citation.",
        "Use its status words (Re-test, Not affected, Can't decide, Qualified). If the records do not answer the question, say so plainly and say who could find out.",
      ].join("\n"),
      "To plan the day or prioritise (what to focus on, what needs me), call getMyDay and give its items in order, at most 3, one line each: the material in bold, then the action and why, in its words. If it returns none, say nothing needs them today and offer the board.",
      "To check in with someone, call draftCheckIn with a short, friendly message (2-3 sentences) in the sender's voice. You only draft it; the person sends it. After drafting, reply with one short line at most and do not repeat the message.",
      "For numbers on time saved, cost, notices or problems caught, call getAnalytics. To write a report, call getAnalytics for that period and product line, then call draftReport using only those numbers; never invent figures.",
      [
        "When asked what is holding things up across cases, or why cases are late, stuck or blocked: call only getHoldUps (not getBoard) and answer in exactly this shape.",
        "For each section it returns, in order, write the title in bold on its own line, then one bullet per case, in order:",
        "- **Material**: waiting on <waitingOn> (<stage>), <reason>. Next step: <one concrete action, at most 12 words>.",
        "Write 'your turn' when waitingOn is 'you'. Add no other cases, sections or details. Finish with one sentence offering to draft check-ins. If there are no sections, say that nothing is held up.",
      ].join("\n"),
      "Write in a professional, neutral tone: complete, concise sentences, no filler or exclamation marks. Never use dashes (—, – or --) as punctuation; use a colon or a full stop instead.",
      "Be brief and plain. Use short bullet lists. No headings, no italics, no case IDs. Refer to cases by material name, e.g. 'Wax W-210'.",
    ].filter(Boolean).join("\n"),
    messages: await convertToModelMessages(messages.slice(-MAX_HISTORY)),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    // A drafted card is the answer: stop there so the model never repeats it as text.
    stopWhen: [stepCountIs(MAX_STEPS), hasToolCall("draftReport"), hasToolCall("draftCheckIn")],
    abortSignal: AbortSignal.timeout(25_000),
    providerOptions: {
      gateway: { models: FALLBACK_MODELS, user: user.id, tags: ["assistant"] } satisfies GatewayProviderOptions,
    },
    tools: {
      // The same data the board shows, so the assistant and the board never disagree.
      getBoard: tool({
        description: "All supplier-change cases: stage, who it is waiting for, deadline and notes.",
        inputSchema: z.object({}),
        execute: async () => (await boardCards()).map(card => ({
          caseId: card.id,
          material: card.material,
          supplier: card.supplier,
          stage: stages.find(s => s.id === card.stage)?.label,
          waitingFor: card.waitingOn ? { id: card.waitingOn, name: nameOf(card.waitingOn)?.name, role: nameOf(card.waitingOn)?.role } : null,
          isYourTurn: card.waitingOn === user.id,
          daysLeft: card.stage === "done" ? null : daysUntil(card.due),
          // The second deadline: the last day to tell customers. Unknown until the impact check finds the notice period.
          customerNotice: card.stage === "done" ? "sent" : !card.noticeBy ? "not known until the impact check" : daysUntil(card.noticeBy) < 0 ? `missed (was due ${dayMonth(card.noticeBy)})` : `due ${dayMonth(card.noticeBy)}, in ${daysUntil(card.noticeBy)} days`,
          blocked: card.blocked,
          note: card.note ?? null,
          productLine: card.line,
          // Which section of a "what's holding things up" answer the case belongs in, decided here so it is listed once.
        }))
          // Already in priority order (your turn, then blocked, then the rest; soonest first), so small models don't have to sort.
          .sort((a, b) => Number(b.isYourTurn) - Number(a.isYourTurn) || Number(b.blocked) - Number(a.blocked) || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9)),
      }),
      // Mango's briefing for this person: the same list as the badge and the panel, already in priority order.
      getMyDay: tool({
        description: "What needs the user today, most urgent first: their next steps, and cases they lead that need a nudge.",
        inputSchema: z.object({}),
        execute: async () => briefingFor(user.id, await boardCards()).map(({ material, text, tone }) => ({ material, action: text, urgency: tone })),
      }),
      getCase: tool({
        description: "One case in full: the change, the impact check findings with the records each one cites, open questions, sign-offs, and recent history. Use for any question about a single case.",
        inputSchema: z.object({ caseId: z.string().describe("Case ID, e.g. SCC-2026-041") }),
        execute: async ({ caseId }) => caseFile(caseId),
      }),
      // What is holding cases up, already grouped, so the answer lists each case once with its exact reason.
      getHoldUps: tool({
        description: "Open cases that need attention, grouped into sections: Blocked, Customer notice missed, Due within 30 days.",
        inputSchema: z.object({}),
        execute: async () => {
          const sections: Record<string, { material: string; waitingOn: string; stage: string; reason: string }[]> = {};
          for (const card of await boardCards()) {
            const { attention, reason } = holdUp(card);
            if (!attention || !reason) continue;
            (sections[attention] ??= []).push({
              material: card.material,
              waitingOn: card.waitingOn === user.id ? "you" : nameOf(card.waitingOn)?.name.split(" ")[0] ?? "nobody",
              stage: stages.find(st => st.id === card.stage)?.label ?? card.stage,
              reason,
            });
          }
          return ["Blocked", "Customer notice missed", "Due within 30 days"].filter(t => sections[t]).map(title => ({ title, cases: sections[title] }));
        },
      }),
      // The same numbers the Analytics page shows.
      getAnalytics: tool({
        description: "Supplier-change analytics for a period and product line: days to decision vs before, time and cost saved, notices on time, problems caught, AI spend, cases in flight.",
        inputSchema: z.object({
          period: z.enum(Object.keys(periods) as [keyof typeof periods, ...(keyof typeof periods)[]]).describe("q3 = Q3 2026, q4 = Q4 2026, ytd = 2026 to date"),
          line: z.enum(productLines).optional().describe("Product line; leave out for all lines"),
        }),
        execute: async ({ period, line }) => {
          const { months, ...rest } = await analytics({ period, line });
          return { ...rest, note: "Sample history before Aug 2026 was manual; AI cost and mistakes are measured in the AI test set." };
        },
      }),
      // A short report the user can copy into an email or deck. Drafted from getAnalytics numbers only.
      draftReport: tool({
        description: "Draft a short supplier-change report for a period and product line. Shown to the user as a card they can copy.",
        inputSchema: z.object({
          title: z.string().max(80).describe("e.g. 'Coatings | Q4 2026'"),
          period: z.enum(Object.keys(periods) as [keyof typeof periods, ...(keyof typeof periods)[]]),
          line: z.enum(productLines).optional(),
          summary: z.string().max(400).describe("Two sentences: the headline result"),
          highlights: z.array(z.string().max(160)).min(2).max(4).describe("Numbers from getAnalytics, one per line"),
          watch: z.array(z.string().max(160)).max(3).describe("Risks or cases to watch"),
        }),
        execute: async report => ({ ok: true as const, ...report }),
      }),
      // Drafts only. Sending would go through Apex's own messaging (e.g. Teams), outside Vercel.
      draftCheckIn: tool({
        description: "Draft a check-in message to a colleague about one case. Shown to the user as a card they can copy.",
        inputSchema: z.object({
          caseId: z.string().describe("Case ID from getBoard, e.g. SCC-2026-040"),
          personId: z.enum(users.map(u => u.id) as [string, ...string[]]).describe("Who to check in with"),
          message: z.string().max(600).describe("The message, written as the user"),
        }),
        execute: async ({ caseId, personId, message }) => {
          const card = (await boardCards()).find(c => c.id === caseId);
          const to = nameOf(personId);
          if (!card || !to) return { ok: false as const, error: "Unknown case or person." };
          return { ok: true as const, caseId, material: card.material, to: { id: to.id, name: to.name, role: to.role }, message };
        },
      }),
    },
  });

  return createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) });
}
