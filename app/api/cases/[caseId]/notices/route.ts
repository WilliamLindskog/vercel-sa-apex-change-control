import { NextResponse } from "next/server";
import { getChange } from "@/lib/case";
import { latestState, openCase } from "@/lib/case-store";
import { isCase } from "@/lib/cases";
import { draftNotices } from "@/lib/notice-drafts";
import { overHourlyLimit } from "@/lib/rate-limit";
import { currentUser } from "@/lib/session";

export const maxDuration = 30;

// Drafts the customer notices for a case that is ready to send. Only the case's Product Manager can ask,
// and only once all three plans are signed: the notices rest on the signed impact check.
export async function POST(_request: Request, { params }: { params: Promise<{ caseId: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { caseId } = await params;
  if (!isCase(caseId)) return NextResponse.json({ error: "Case not found." }, { status: 404 });
  const change = getChange(caseId);
  if (user.id !== change.team.lead) return NextResponse.json({ error: "Only the case's Product Manager drafts the customer notices." }, { status: 403 });

  const state = await latestState(await openCase(caseId));
  const signed = state && Object.values(state.signOffs).every(Boolean);
  if (!state?.assessment || !signed || state.routed) return NextResponse.json({ error: "Notices are drafted once all three plans are approved, before the plan is sent." }, { status: 409 });
  if (await overHourlyLimit("notices", user.id, 10)) return NextResponse.json({ error: "That's a lot of drafts for one hour. Edit these, or try again a little later." }, { status: 429 });

  return NextResponse.json(await draftNotices(change, state.assessment.assessment.findings, user.id));
}
