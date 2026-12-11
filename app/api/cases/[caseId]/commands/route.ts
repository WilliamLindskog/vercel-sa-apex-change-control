import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { assignedActor } from "@/lib/case-rules";
import { findChange } from "@/lib/changes";
import { HistoryUnavailableError, restartCase, sendCommand } from "@/lib/case-store";
import { PLAN_RECIPIENTS } from "@/workflows/supplier-change-case";
import { isScenario, SCENARIO_COOKIE } from "@/lib/demo-scenario";
import { currentUser } from "@/lib/session";
import { reviewOrder, type ReviewRole } from "@/lib/users";

const snapshot = { runId: z.string().min(1), version: z.number().int().positive() };
// Chosen by the browser so it can find out what happened to its own action (see CaseState.outcomes).
const request = { requestId: z.string().regex(/^[\w-]{8,64}$/).optional() };

const body = z.discriminatedUnion("type", [
  z.object({ type: z.literal("assess"), ...request }),
  z.object({ type: z.literal("sign"), ...snapshot, ...request, role: z.enum(reviewOrder as [ReviewRole, ...ReviewRole[]]), note: z.string().trim().min(3).max(600) }),
  // notices: the customer notices the Product Manager approved, as edited. One per market at most.
  z.object({ type: z.literal("route"), ...snapshot, ...request, notices: z.array(z.object({ market: z.enum(["US", "EU"]), subject: z.string().trim().min(3).max(140), body: z.string().trim().min(20).max(2000) })).max(2).refine(n => new Set(n.map(x => x.market)).size === n.length, "One notice per market").optional() }),
  // A reviewer returns the case one step, and says why.
  z.object({ type: z.literal("sendBack"), ...snapshot, ...request, role: z.enum(reviewOrder as [ReviewRole, ...ReviewRole[]]), reason: z.string().trim().min(10).max(600) }),
  z.object({ type: z.literal("scenario"), scenario: z.enum(["normal", "missing-eu-qualification", "qms-outage"]) }),
]);

// Every action on a case comes through here. Identity comes from the session, never from the request body,
// and the workflow re-checks the case rules before it accepts anything.
export async function POST(request: Request, { params }: { params: Promise<{ caseId: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in to act on this case." }, { status: 401 });
  const { caseId } = await params;
  const change = await findChange(caseId);
  if (!change) return NextResponse.json({ error: "Case not found." }, { status: 404 });

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Refresh the case before acting. A sign-off needs a note of 3 to 600 characters; a send-back needs a reason of 10 to 600." }, { status: 400 });
  const command = parsed.data;
  if (user.id !== assignedActor(change.team, command)) {
    return NextResponse.json({ error: "This action belongs to another member of the assigned case team." }, { status: 403 });
  }
  const at = new Date().toISOString();

  // If the case service fails, say so plainly. Retrying is safe: the case rules reject a repeated sign-off or send.
  try {
    await dispatch(caseId, command, user, at);
  } catch (error) {
    if (error instanceof HistoryUnavailableError) return NextResponse.json({ error: error.message }, { status: 503 });
    console.error("apex_case_command_failed", JSON.stringify({ caseId, type: command.type, by: user.id, error: error instanceof Error ? error.message : String(error) }));
    return NextResponse.json({ error: "That didn't go through: the case service didn't respond. Try again in a moment." }, { status: 503 });
  }
  return NextResponse.json({ accepted: true });
}

async function dispatch(caseId: string, command: z.infer<typeof body>, user: { id: string; name: string }, at: string) {
  switch (command.type) {
    case "assess": {
      const chosen = (await cookies()).get(SCENARIO_COOKIE)?.value;
      return sendCommand(caseId, { type: "assess", by: user.name, actor: user.id, requestId: command.requestId, at, scenario: isScenario(chosen) ? chosen : "normal" });
    }
    case "sign":
      return sendCommand(caseId, { ...command, reviewer: user.name, actor: user.id, at });
    case "route":
      return sendCommand(caseId, { ...command, by: user.name, actor: user.id, to: PLAN_RECIPIENTS, at });
    case "sendBack":
      return sendCommand(caseId, { ...command, reviewer: user.name, actor: user.id, at });
    case "scenario":
      return restartCase(caseId, command.scenario, { id: user.id, name: user.name });
  }
}
