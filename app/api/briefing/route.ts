import { boardCards } from "@/lib/board";
import { briefingFor } from "@/lib/briefing";
import { currentUser } from "@/lib/session";

// What needs the signed-in person today, for Mango's badge and the top of its panel. Read from the live board;
// no model, so it costs nothing and is never rate-limited.
export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  return Response.json({ items: briefingFor(user.id, await boardCards()) }, { headers: { "Cache-Control": "private, no-store" } });
}
