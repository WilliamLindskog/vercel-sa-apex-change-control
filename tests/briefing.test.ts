import assert from "node:assert/strict";
import { test } from "node:test";
import type { BoardCard } from "../lib/board";
import { briefingFor } from "../lib/briefing";

const now = Date.parse("2026-12-10T08:00:00Z");
// Peter leads; Lisa (lab) signs first.
const card = (over: Partial<BoardCard>): BoardCard => ({
  id: "SCC-1", title: "t", supplier: "s", material: "Wax W-210", line: "Coatings", opened: "", due: "", deadline: "2027-04-19",
  people: ["peter", "lisa", "quinn", "rachel"], stage: "review", blocked: false, step: 2, waitingOn: "lisa", waitingSince: "2026-12-09T10:00:00Z", ...over,
});

test("your next step comes with the notice date when it is close", () => {
  const items = briefingFor("lisa", [card({ noticeBy: "2026-12-20" })], now);
  assert.deepEqual(items, [{ caseId: "SCC-1", material: "Wax W-210", text: "Your sign-off is next. The customer notice is due in 10 days.", tone: "soon" }]);
});

test("the lead hears about someone else's step only when it needs a nudge", () => {
  assert.deepEqual(briefingFor("peter", [card({ noticeBy: "2027-02-20" })], now), []);
  const [item] = briefingFor("peter", [card({ noticeBy: "2026-12-12" })], now);
  assert.equal(item.tone, "urgent");
  assert.equal(item.text, "Waiting on Lisa. The customer notice is due in 2 days. A check-in may help.");
});

test("a case that has not moved for days is called out as stalled", () => {
  const [item] = briefingFor("peter", [card({ waitingSince: "2026-12-01T10:00:00Z" })], now);
  assert.equal(item.text, "Waiting on Lisa. No change for 8 days. A check-in may help.");
});

test("a missed notice is said plainly, and sorts first", () => {
  const items = briefingFor("peter", [card({ id: "A", stage: "ready", waitingOn: "peter" }), card({ id: "B", stage: "ready", waitingOn: "peter", noticeBy: "2026-12-08" })], now);
  assert.deepEqual(items.map(i => [i.caseId, i.tone, i.text]), [
    ["B", "urgent", "Everything is signed, so send the plan. The customer notice date passed 2 days ago."],
    ["A", "info", "Everything is signed, so send the plan."],
  ]);
});

test("sent and running cases, and other people's cases, are left out", () => {
  assert.deepEqual(briefingFor("peter", [card({ stage: "done", waitingOn: undefined }), card({ stage: "assessing", waitingOn: undefined }), card({ people: ["paula", "lisa", "quinn", "rachel"], noticeBy: "2026-12-11" })], now), []);
});

test("a case sent back says so, for the reviewer and for the lead", () => {
  const [lisa] = briefingFor("lisa", [card({ note: "Sent back" })], now);
  assert.match(lisa.text, /^It was sent back to you\. Read the reason and sign again\./);
  const [peter] = briefingFor("peter", [card({ note: "Sent back", waitingOn: "peter" })], now);
  assert.match(peter.text, /run the impact check again/);
  assert.doesNotMatch(lisa.text + peter.text, /Your sign-off is next/);
});
