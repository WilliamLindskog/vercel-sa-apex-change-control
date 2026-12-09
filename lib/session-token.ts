// The session cookie is "<user id>.<signed-in time>.<signature>", signed with HMAC-SHA256 and a server-only
// secret, so a visitor can't edit the cookie to become someone else, or to stay signed in longer. The server
// checks the time itself: a copied cookie stops working after SESSION_HOURS, whatever the browser does.
// Production keeps this shape with SSO: Apex's identity provider says who you are, and this session carries it.
export const SESSION_HOURS = 8;
const SESSION_MS = SESSION_HOURS * 3_600_000;
const encoder = new TextEncoder();

function secret() {
  const value = process.env.SESSION_SECRET;
  if (value) return value;
  if (process.env.VERCEL) throw new Error("SESSION_SECRET is not set");
  return "local-development-only";
}

let key: Promise<CryptoKey> | undefined;
const hmacKey = () => key ??= crypto.subtle.importKey("raw", encoder.encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

const toBase64Url = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromBase64Url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));

export async function signSession(userId: string, now = Date.now()) {
  const payload = `${userId}.${Math.floor(now / 1000)}`;
  return `${payload}.${toBase64Url(await crypto.subtle.sign("HMAC", await hmacKey(), encoder.encode(payload)))}`;
}

// Returns the user ID if the signature is valid and the session is under SESSION_HOURS old, otherwise undefined.
// Cookies in the older "<user id>.<signature>" shape have no time, so they no longer count: those people sign in again.
// The clock is read only once there is a cookie to check: pages prerender without one, and must not depend on the time.
export async function readSession(value: string | undefined, at?: number) {
  if (!value) return undefined;
  const parts = value.split(".");
  if (parts.length !== 3) return undefined;
  const [userId, issued, signature] = parts;
  const issuedMs = Number(issued) * 1000;
  const now = at ?? Date.now();
  if (!userId || !/^\d+$/.test(issued) || now - issuedMs > SESSION_MS || issuedMs - now > 60_000) return undefined;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(), fromBase64Url(signature), encoder.encode(`${userId}.${issued}`));
    return ok ? userId : undefined;
  } catch {
    return undefined;
  }
}
