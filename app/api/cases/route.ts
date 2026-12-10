import { NextResponse } from "next/server";
import { z } from "zod";
import { ApexSystemError } from "@/lib/apex-systems";
import { createCase, IntakeError } from "@/lib/letter-reader";
import { currentUser } from "@/lib/session";
import { draftSchema } from "@/lib/letter";

export const maxDuration = 45;

const body = z.object({ letter: z.string().trim().min(40).max(8000), draft: draftSchema });

// Create a case from a supplier's letter. Everything is checked again here; the register numbers the case.
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (user.role !== "Product Manager") return NextResponse.json({ error: "Product Managers open new cases." }, { status: 403 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Fill in every field before creating the case." }, { status: 400 });

  try {
    const caseId = await createCase(parsed.data.draft, parsed.data.letter);
    return NextResponse.json({ caseId });
  } catch (error) {
    if (error instanceof IntakeError) return NextResponse.json({ error: error.message }, { status: 409 });
    if (error instanceof ApexSystemError) return NextResponse.json({ error: "SAP didn't answer, so the case wasn't created. Try again in a moment." }, { status: 503 });
    console.error("apex_case_file_failed", JSON.stringify({ by: user.id, error: error instanceof Error ? error.message : String(error) }));
    return NextResponse.json({ error: "The case wasn't created: the case service didn't respond. Try again in a moment." }, { status: 503 });
  }
}
