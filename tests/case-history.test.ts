import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { carryHistory, MAX_HISTORY, resetEntry } from "../lib/case-history";
import type { LogEntry } from "../lib/case";

// A reset must never drop what happened on a case: the new run starts with the earlier history and a marked reset line.
const entry = (n: number): LogEntry => ({ at: `2026-11-${String(10 + (n % 15)).padStart(2, "0")}T10:00:00Z`, text: `step ${n}`, by: "paula" });
const history = (n: number) => Array.from({ length: n }, (_, i) => entry(i));
const paula = { id: "paula", name: "Paula Romero" };

describe("reset line", () => {
  test("names the person and keeps their user ID", () => {
    const line = resetEntry("2026-12-09T10:00:00Z", "normal", paula);
    assert.equal(line.by, "paula");
    assert.equal(line.kind, "reset");
    assert.match(line.text, /^Case reset by Paula Romero: back to its starting point\. Anything done since then must be done again$/);
  });
  test("names the scenario when it isn't the normal one", () => {
    assert.match(resetEntry("2026-12-09T10:00:00Z", "missing-eu-qualification", paula).text, /\(scenario: EU record missing\)/);
  });
  test("a demo reset is marked, with no person", () => {
    const line = resetEntry("2026-12-09T10:00:00Z", "normal", null);
    assert.equal(line.by, undefined);
    assert.equal(line.kind, "reset");
    assert.match(line.text, /^Demo reset: /);
  });
});

describe("carrying history across a reset", () => {
  const reset = resetEntry("2026-12-09T10:00:00Z", "normal", paula);
  test("keeps every earlier entry, in order, with its user ID", () => {
    const log = history(5);
    const carried = carryHistory(log, reset);
    assert.deepEqual(carried.log, log);
    assert.equal(carried.reset, reset);
  });
  test("an empty history carries over as empty, plus the reset line", () => {
    assert.deepEqual(carryHistory([], reset), { log: [], reset });
  });
  test("past the cap, keeps the first entry and the newest ones, and says how many were trimmed", () => {
    const log = history(MAX_HISTORY + 50);
    const { log: kept } = carryHistory(log, reset);
    assert.equal(kept.length, MAX_HISTORY);
    assert.equal(kept[0], log[0]);
    assert.match(kept[1].text, /^51 older entries trimmed/);
    assert.equal(kept.at(-1), log.at(-1));
    assert.equal(kept.length - 2 + 51 + 1, log.length);
  });
});
