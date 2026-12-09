import assert from "node:assert/strict";
import { test } from "node:test";
import { readSession, SESSION_HOURS, signSession } from "../lib/session-token";

// The server, not the browser, decides when a session ends.
const signedIn = Date.parse("2026-12-09T08:00:00Z");
const hours = (h: number) => signedIn + h * 3_600_000;

test("a fresh session reads back as its user", async () => {
  assert.equal(await readSession(await signSession("paula", signedIn), hours(1)), "paula");
});
test(`a session older than ${SESSION_HOURS} hours no longer counts`, async () => {
  const cookie = await signSession("paula", signedIn);
  assert.equal(await readSession(cookie, hours(SESSION_HOURS - 0.01)), "paula");
  assert.equal(await readSession(cookie, hours(SESSION_HOURS + 0.01)), undefined);
});
test("changing the time or the user breaks the signature", async () => {
  const [user, issued, signature] = (await signSession("paula", signedIn)).split(".");
  assert.equal(await readSession(`${user}.${Number(issued) + 3600}.${signature}`, hours(1)), undefined);
  assert.equal(await readSession(`peter.${issued}.${signature}`, hours(1)), undefined);
});
test("a session dated in the future doesn't count", async () => {
  assert.equal(await readSession(await signSession("paula", hours(2)), hours(0)), undefined);
});
test("old cookies without a time, and junk, don't count", async () => {
  assert.equal(await readSession("paula.c2lnbmF0dXJl", hours(1)), undefined);
  assert.equal(await readSession("not a cookie", hours(1)), undefined);
  assert.equal(await readSession(undefined, hours(1)), undefined);
});
