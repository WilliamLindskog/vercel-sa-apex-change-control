import { NextResponse } from "next/server";
import { findChange } from "@/lib/changes";
import { latestState, openCase } from "@/lib/case-store";
import { currentUser } from "@/lib/session";

// The latest snapshot of the durable case. Always dynamic: it reflects the workflow, never a cache.
export async function GET(_request: Request, { params }: { params: Promise<{ caseId: string }> }) {
  if (!(await currentUser())) return NextResponse.json({ error: "Sign in to view this case." }, { status: 401 });
  const { caseId } = await params;
  if (!(await findChange(caseId))) return NextResponse.json({ error: "Case not found." }, { status: 404 });

  try {
    const runId = await openCase(caseId);
    const state = await latestState(runId);
    if (!state) return NextResponse.json({ error: "The case is starting. Try again in a moment." }, { status: 503 });
    return NextResponse.json(state, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    // A bare 500 tells nobody anything. Log the cause, and tell the person what to do.
    console.error("apex_case_read_failed", JSON.stringify({ caseId, error: error instanceof Error ? error.message : String(error) }));
    return NextResponse.json({ error: "The case couldn't be loaded just now. Try again in a moment." }, { status: 503 });
  }
}
