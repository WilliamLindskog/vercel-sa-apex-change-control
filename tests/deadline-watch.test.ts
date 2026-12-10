import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { getChange, type CaseState, type Finding, type LogEntry } from "../lib/case";
import { deadlineWatch } from "../lib/deadline-watch";

// Wax W-210 moves plant on 19 Apr 2027. EU needs 120 days' notice (by 20 Dec 2026), US 90 (by 19 Jan 2027).
const change = getChange("SCC-2026-040");
const finding = (market: "US" | "EU", noticeDays: number): Finding => ({
  finishedGood: `FG-440-${market}`, product: "Satincoat 440 Wood Finish", market, disposition: "requalification_required",
  rationale: "Uses W-210.", evidenceIds: ["QLF-US-17"], noticeDays,
});
const state = (over: Partial<CaseState> = {}, log: LogEntry[] = []): CaseState => ({
  caseId: change.id, runId: "run", scenario: "normal", version: 1, assessing: false,
  assessment: { assessment: { findings: [finding("EU", 120), finding("US", 90)] } } as CaseState["assessment"],
  signOffs: { Technical: null, Quality: null, Regulatory: null }, routed: null, aiRuns: { day: "", count: 0 }, progress: [], outcomes: [],
  log, ...over,
});
const at = (iso: string) => Date.parse(iso);
const given = (key: string): LogEntry => ({ at: "", text: "", kind: "mango", key });

describe("Mango's deadline watch", () => {
  test("sleeps until 14 days before the earliest notice date, at 09:00 UTC", () => {
    const watch = deadlineWatch(state(), change, at("2026-12-01T12:00:00Z"));
    assert.equal(watch.due, null);
    assert.equal(watch.next?.key, "EU:2026-12-20:14");
    assert.equal(watch.next?.at, "2026-12-06T09:00:00.000Z");
    assert.match(watch.next!.text, /EU customer notice is due in 14 days \(by 20 Dec 2026\)/);
  });

  test("a case opened late is reminded once, with the latest reminder that has passed", () => {
    const watch = deadlineWatch(state(), change, at("2026-12-18T10:00:00Z"));
    assert.equal(watch.due?.key, "EU:2026-12-20:3");
  });

  test("a reminder already given is never repeated, and covers the earlier ones for the same notice", () => {
    const watch = deadlineWatch(state({}, [given("EU:2026-12-20:3")]), change, at("2026-12-18T10:00:00Z"));
    assert.equal(watch.due, null);
    assert.equal(watch.next?.key, "EU:2026-12-20:0");
  });

  test("the day after the notice date says it was missed and what is still needed", () => {
    const watch = deadlineWatch(state({}, [given("EU:2026-12-20:0")]), change, at("2026-12-21T09:30:00Z"));
    assert.equal(watch.due?.key, "EU:2026-12-20:-1");
    assert.match(watch.due!.text, /date passed \(20 Dec 2026\)\. Customers still need telling before the change on 19 Apr 2027/);
  });

  test("each market keeps its own reminders", () => {
    const watch = deadlineWatch(state({}, [given("EU:2026-12-20:-1")]), change, at("2026-12-22T10:00:00Z"));
    assert.equal(watch.due, null);
    assert.equal(watch.next?.key, "US:2027-01-19:14");
  });

  test("nothing to watch once the plan is sent, while the check runs, or before there is one", () => {
    const now = at("2026-12-19T10:00:00Z");
    for (const s of [state({ routed: { by: "Peter", to: "Purchasing", at: "" } }), state({ assessing: true }), state({ assessment: null })]) {
      assert.deepEqual(deadlineWatch(s, change, now), { due: null, next: null });
    }
  });
});
