// Every call the browser makes to the app's own API: JSON in, JSON out, and the server's own error message
// (or a plain fallback) as the thrown Error, so each screen can show it as it is.
export async function fetchJson<T>(url: string, init: RequestInit = {}, messages: { offline?: string; failed?: string } = {}): Promise<T> {
  const response = await fetch(url, init).catch(() => null);
  if (!response) throw new Error(messages.offline ?? "No connection just now. Try again in a moment.");
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? messages.failed ?? "That didn't go through. Try again in a moment.");
  return body as T;
}

export const postJson = <T>(url: string, body?: unknown, messages?: { offline?: string; failed?: string }) =>
  fetchJson<T>(url, { method: "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, messages);
