import { NextResponse } from "next/server";
import { z } from "zod";
import { ApexSystemError } from "@/lib/apex-systems";
import { draftSchema } from "@/lib/letter";
import { check, draftFrom, readLetter, sapMaterials } from "@/lib/letter-reader";
import { overHourlyLimit } from "@/lib/rate-limit";
import { currentUser } from "@/lib/session";

export const maxDuration = 45;

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("read"), letter: z.string().trim().min(40).max(8000) }),
  z.object({ action: z.literal("check"), letter: z.string().max(8000), draft: draftSchema }),
]);

// Read a supplier's letter (AI proposes the fields), or re-check the fields after a person edits them.
// Either way the checks run here, against SAP and the open cases. Product Managers only: they open cases.
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (user.role !== "Product Manager") return NextResponse.json({ error: "Product Managers open new cases." }, { status: 403 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Paste the whole letter (at least a few lines)." }, { status: 400 });

  try {
    if (parsed.data.action === "check") {
      const { checks } = await check(parsed.data.draft, parsed.data.letter);
      return NextResponse.json({ checks });
    }
    if (await overHourlyLimit("letters", user.id, 10)) return NextResponse.json({ error: "That's a lot of letters for one hour. Fill in the fields yourself, or try again later." }, { status: 429 });
    const { letter } = parsed.data;
    const [{ reading, reason }, materials] = await Promise.all([readLetter(letter, user.id), sapMaterials()]);
    const draft = draftFrom(reading, materials);
    const { checks } = await check(draft, letter, reading);
    return NextResponse.json({ draft, checks, materials, by: reading ? "ai" : "manual", reason });
  } catch (error) {
    if (error instanceof ApexSystemError) return NextResponse.json({ error: "SAP didn't answer, so the letter can't be checked just now. Try again in a moment." }, { status: 503 });
    throw error;
  }
}
