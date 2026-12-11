import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { assignedActor, invalidateAssessment, recordAcceptance, recordRejection, rejectionFor, sendBackTarget } from "../lib/case-rules";
import type { CaseState, Finding, SignOff } from "../lib/case";
import type { ReviewRole } from "../lib/users";

// The sign-off rules the case workflow enforces: three assessments, in order, and nothing routed while a record is missing.
const finding = (disposition: Finding["disposition"]): Finding => ({ finishedGood: "FG-420-EU", product: "AeroShield 420", market: "EU", disposition, rationale: "", evidenceIds: ["QLF-EU-03"], noticeDays: 90 });
const signed = (role: ReviewRole): SignOff => ({ role, reviewer: "Test", note: "ok", at: "2026-11-15T10:00:00Z" });

function caseWith(roles: ReviewRole[], disposition: Finding["disposition"] = "requalification_required"): CaseState {
  return {
    caseId: "SCC-2026-041", runId: "run", scenario: "normal", version: 1, assessing: false,
    assessment: { assessment: { summary: "", findings: [finding(disposition)], openQuestions: [] }, sources: [], calls: [], mode: "rules-only", model: "", corrections: [], latencyMs: 0, completedAt: "" },
    signOffs: { Technical: null, Quality: null, Regulatory: null, ...Object.fromEntries(roles.map(r => [r, signed(r)])) },
    routed: null, aiRuns: { day: "", count: 0 }, progress: [], log: [],
  };
}
const sign = (role: ReviewRole) => ({ type: "sign" as const, role, reviewer: "Test", note: "ok", at: "" });
const route = { type: "route" as const, by: "Test", to: "Purchasing", at: "" };

describe("sign-off order", () => {
  test("Technical can sign first", () => assert.equal(rejectionFor(caseWith([]), sign("Technical")), null));
  test("Quality cannot sign before Technical", () => assert.match(rejectionFor(caseWith([]), sign("Quality")) ?? "", /Technical assessment must be signed off first/));
  test("Regulatory cannot sign before Quality", () => assert.match(rejectionFor(caseWith(["Technical"]), sign("Regulatory")) ?? "", /Quality assessment must be signed off first/));
  test("Regulatory can sign once Technical and Quality have", () => assert.equal(rejectionFor(caseWith(["Technical", "Quality"]), sign("Regulatory")), null));
  test("no one signs twice", () => assert.match(rejectionFor(caseWith(["Technical"]), sign("Technical")) ?? "", /already signed off/));
});

describe("sending the plan", () => {
  test("needs all three assessments", () => assert.match(rejectionFor(caseWith(["Technical", "Quality"]), route) ?? "", /all three assessments/));
  test("goes through once all three are signed", () => assert.equal(rejectionFor(caseWith(["Technical", "Quality", "Regulatory"]), route), null));
  test("a missing record blocks Regulatory and the plan", () => {
    assert.match(rejectionFor(caseWith(["Technical", "Quality"], "uncertain"), sign("Regulatory")) ?? "", /record is missing/);
    assert.match(rejectionFor(caseWith(["Technical", "Quality", "Regulatory"], "uncertain"), route) ?? "", /record is missing/);
  });
});

describe("sending back", () => {
  const back = (role: ReviewRole) => ({ type: "sendBack" as const, role, reviewer: "Test", reason: "Needs the 2024 qualification data", at: "" });
  test("goes one step back: Technical to the Product Manager, others to the reviewer before them", () => {
    assert.equal(sendBackTarget("Technical"), "Product Manager");
    assert.equal(sendBackTarget("Quality"), "Technical");
    assert.equal(sendBackTarget("Regulatory"), "Quality");
  });
  test("only the reviewer whose turn it is can send back", () => {
    assert.equal(rejectionFor(caseWith([]), back("Technical")), null);
    assert.match(rejectionFor(caseWith([]), back("Quality")) ?? "", /not the Quality assessment's turn/);
    assert.match(rejectionFor(caseWith(["Technical"]), back("Technical")) ?? "", /already signed off/);
  });
  test("not after the plan is sent", () => {
    const sent = { ...caseWith(["Technical", "Quality", "Regulatory"]), routed: { by: "Test", to: "Purchasing", at: "" } };
    assert.match(rejectionFor(sent, back("Regulatory")) ?? "", /already been sent/);
  });
  test("a case back with the Product Manager can't be signed until the check runs again", () => {
    const returned = { ...caseWith([]), returned: { from: "Technical" as const, to: "Product Manager" as const, by: "Test", reason: "x", at: "" } };
    assert.match(rejectionFor(returned, sign("Technical")) ?? "", /run again first/);
    assert.equal(invalidateAssessment(returned).returned, null);
  });
});

describe("checking again", () => {
  test("a sent plan can be reopened by a new impact check", () => {
    const sent = { ...caseWith(["Technical", "Quality", "Regulatory"]), routed: { by: "Test", to: "Purchasing", at: "" } };
    assert.equal(rejectionFor(sent, { type: "assess", by: "Test", at: "" }), null);
  });
  test("but not while a check is already running", () => {
    assert.match(rejectionFor({ ...caseWith([]), assessing: true }, { type: "assess", by: "Test", at: "" }) ?? "", /already running/);
  });
});

test("each case uses its assigned people across product lines", () => {
  const coatings = { lead: "peter", lab: "lisa", quality: "quinn", regulatory: "rachel" };
  const plastics = { ...coatings, lead: "paula", quality: "quentin" };
  for (const team of [coatings, plastics]) {
    for (const type of ["assess", "route", "scenario"]) assert.equal(assignedActor(team, { type }), team.lead);
    assert.equal(assignedActor(team, sign("Quality")), team.quality);
    assert.equal(assignedActor(team, sign("Technical")), team.lab);
    assert.equal(assignedActor(team, sign("Regulatory")), team.regulatory);
  }
});

test("a failed re-check leaves no routable plan or signable evidence", () => {
  const previous = caseWith(["Technical", "Quality", "Regulatory"]);
  const pending = invalidateAssessment({ ...previous, routed: { by: "Peter", at: "", to: "Purchasing" } });
  assert.equal(pending.routed, null);
  assert.deepEqual(Object.values(pending.signOffs), [null, null, null]);
  assert.match(rejectionFor(pending, route) ?? "", /completed impact check/);
  assert.match(rejectionFor(pending, sign("Technical")) ?? "", /before the impact check/);
  assert.ok(previous.signOffs.Regulatory);
});

test("commands from a previous assessment or reset cannot approve the current plan", () => {
  const state = caseWith(["Technical", "Quality", "Regulatory"]);
  for (const command of [sign("Regulatory"), route]) {
    assert.match(rejectionFor(state, { ...command, runId: state.runId, version: 0 }) ?? "", /case changed/);
    assert.match(rejectionFor(state, { ...command, runId: "old-run", version: state.version }) ?? "", /case changed/);
  }
});

describe("a rejected action", () => {
  const command = { ...sign("Quality"), actor: "quinn", requestId: "req-quality-1" };
  test("is recorded as a proper outcome, with the reason and who tried", () => {
    const after = recordRejection(caseWith([]), command, "the Technical assessment must be signed off first");
    assert.deepEqual(after.outcomes?.at(-1), { requestId: "req-quality-1", action: "sign", accepted: false, reason: "the Technical assessment must be signed off first", by: "quinn", at: "" });
    assert.equal(after.log.at(-1)?.kind, "rejected");
  });
  test("doesn't change the version, so other people's open pages stay current", () => {
    const before = caseWith(["Technical"]);
    assert.equal(recordRejection(before, command, "no").version, before.version);
    // Lisa's page still holds version 1; her next action isn't refused as "the case changed".
    const lisa = { ...sign("Quality"), runId: "run", version: before.version };
    assert.equal(rejectionFor(recordRejection(before, command, "no"), lisa), null);
  });
  test("an accepted action is remembered by its request ID", () => {
    assert.equal(recordAcceptance(caseWith(["Technical"]), command).outcomes?.at(-1)?.accepted, true);
  });
  test("only the last 20 outcomes are kept", () => {
    let state = caseWith([]);
    for (let i = 0; i < 25; i++) state = recordAcceptance(state, { ...command, requestId: `req-${i}` });
    assert.equal(state.outcomes?.length, 20);
    assert.equal(state.outcomes?.[0].requestId, "req-5");
  });
});
