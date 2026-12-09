import { cookies } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { readSession } from "./session-token";
import { findUser } from "./users";

export const SESSION_COOKIE = "apex_session";

// Demo session: a signed cookie holding a directory user ID (see session-token.ts). Production: Apex SSO (OIDC) sets it.
export async function currentUser() {
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!value) return undefined;
  // The session's age is checked against the clock, so this runs per request, never in a prerender.
  await connection();
  return findUser(await readSession(value));
}

export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  return user;
}
