import assert from "node:assert/strict";
import { test } from "node:test";
import { getChange, type Finding } from "../lib/case";
import { missingFacts, noticeFacts, templateNotice } from "../lib/notices";

const change = getChange("SCC-2026-040");
const finding = (over: Partial<Finding>): Finding => ({
  finishedGood: "FG-440-US", product: "Satincoat 440 Wood Finish", market: "US", disposition: "requalification_required",
  rationale: "Uses W-210.", evidenceIds: ["QLF-US-17"], noticeDays: 90, ...over,
});

test("one notice per market that needs customers told, with the longest notice period", () => {
  const facts = noticeFacts(change, [
    finding({}),
    finding({ finishedGood: "FG-440-EU", product: "Satincoat 440 Wood Finish (EU)", market: "EU", noticeDays: 120 }),
    finding({ finishedGood: "FG-500-EU", product: "Other Finish", market: "EU", disposition: "qualified", noticeDays: 60 }),
  ]);
  assert.deepEqual(facts.map(f => [f.market, f.noticeDays, f.products]), [["US", 90, ["Satincoat 440 Wood Finish"]], ["EU", 120, ["Satincoat 440 Wood Finish", "Other Finish"]]]);
});

test("no notice for unaffected products, open questions, or no notice period", () => {
  assert.deepEqual(noticeFacts(change, [
    finding({ disposition: "unaffected" }),
    finding({ disposition: "uncertain" }),
    finding({ noticeDays: 0 }),
    finding({ noticeDays: null }),
  ]), []);
});

test("the template always carries every fact", () => {
  for (const facts of noticeFacts(change, [finding({}), finding({ market: "EU", noticeDays: 120 })])) {
    assert.deepEqual(missingFacts(change, facts, templateNotice(change, facts)), []);
  }
});

test("a draft that drops the change date or a product is caught", () => {
  const [facts] = noticeFacts(change, [finding({})]);
  const good = templateNotice(change, facts);
  const noDate = { ...good, body: good.body.replace(/on \d+ \w+ \d{4}/, "soon") };
  assert.ok(missingFacts(change, facts, noDate).length === 1);
  const noProduct = { subject: "Change notice", body: good.body.replaceAll("Satincoat 440 Wood Finish", "your product") };
  assert.ok(missingFacts(change, facts, noProduct).includes("Satincoat 440 Wood Finish"));
});
