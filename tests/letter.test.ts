import assert from "node:assert/strict";
import { test } from "node:test";
import { blocked, checksFor, matchMaterial, quoted, sameSupplier, sampleLetter, shortMaterialName, unquoted, type CaseDraft, type LetterReading } from "../lib/letter";
import { file, type RegisterSnapshot } from "../workflows/case-register";

const materials = [
  { material: "MAT-000102", name: "Titanium Dioxide R-9 Rutile" },
  { material: "MAT-000233", name: "Carrier Resin CR-5" },
  { material: "MAT-000502", name: "Resin R-50 Polyamide" },
  { material: "MAT-000503", name: "Resin R-52 Rosin Ester" },
];
const reading: LetterReading = {
  supplier: "Arcadia Pigments", materialName: "Titanium dioxide R-9", materialNumber: null, changeType: "SITE", becomes: "Rotterdam plant",
  effectiveDate: "2027-04-30", summary: "R-9 production moves from Huelva to Rotterdam.", supplierStatement: "Same process.",
  quotes: { supplier: "Arcadia Pigments", material: "Titanium dioxide R-9", changeType: "will move from our Huelva plant to our Rotterdam plant", becomes: "our Rotterdam plant", effectiveDate: "30 April 2027" },
};
const draft: CaseDraft = { supplier: "Arcadia Pigments", material: "MAT-000102", changeType: "SITE", becomes: "Rotterdam plant", deadline: "2027-04-30", change: "Moves.", statement: "Same." };

test("a quote counts only if its words are in the letter, in order", () => {
  assert.ok(quoted(sampleLetter, "production of Titanium dioxide R-9 will move"));
  assert.ok(quoted(sampleLetter, "TITANIUM DIOXIDE  r-9"));
  assert.ok(!quoted(sampleLetter, "will move to our Antwerp plant"));
  assert.deepEqual(unquoted(sampleLetter, reading), []);
  assert.deepEqual(unquoted(sampleLetter, { ...reading, quotes: { ...reading.quotes, effectiveDate: "1 March 2027" } }), ["effectiveDate"]);
});

test("the material is matched by SAP number first, then by grade code, never by a near miss", () => {
  assert.equal(matchMaterial({ materialName: "anything", materialNumber: "mat-000233" }, materials)?.material, "MAT-000233");
  assert.equal(matchMaterial({ materialName: "Titanium dioxide R-9", materialNumber: null }, materials)?.material, "MAT-000102");
  assert.equal(matchMaterial({ materialName: "Resin R-52", materialNumber: null }, materials)?.material, "MAT-000503");
  assert.equal(matchMaterial({ materialName: "Resin", materialNumber: null }, materials), null);
  assert.equal(matchMaterial({ materialName: "Pigment PY-99", materialNumber: null }, materials), null);
});

test("supplier names match despite legal forms and capitals", () => {
  assert.ok(sameSupplier("Arcadia Pigments", "ARCADIA PIGMENTS S.L."));
  assert.ok(sameSupplier("Halvorsen Chemie", "Halvorsen Chemie GmbH"));
  assert.ok(!sameSupplier("Arcadia Pigments", "Baltic Polymers"));
});

test("checks stop on a material SAP doesn't know, or one that already has an open case", () => {
  const sap = { name: "Titanium Dioxide R-9 Rutile", supplier: "Arcadia Pigments" };
  const usedIn = [{ finishedGood: "FG-420-US", product: "Aeroshield 420 Protective Coating" }];
  assert.ok(!blocked(checksFor({ draft, today: "2026-12-09", sap, usedIn })));
  assert.ok(blocked(checksFor({ draft, today: "2026-12-09", sap: null, usedIn: [] })));
  const open = checksFor({ draft, today: "2026-12-09", sap, usedIn, openCase: "SCC-2026-041" });
  assert.ok(blocked(open));
  assert.equal(open.find(c => c.tone === "stop")?.caseId, "SCC-2026-041");
  assert.ok(blocked(checksFor({ draft: { ...draft, deadline: "" }, today: "2026-12-09", sap, usedIn })));
  assert.match(checksFor({ draft, today: "2026-12-09", sap: { ...sap, supplier: "Baltic Polymers" }, usedIn }).map(c => c.text).join(" "), /not Arcadia Pigments/);
});

test("the material name is cut after its grade code", () => {
  assert.equal(shortMaterialName("Titanium Dioxide R-9 Rutile"), "Titanium Dioxide R-9");
  assert.equal(shortMaterialName("Carrier Resin CR-5"), "Carrier Resin CR-5");
});

test("the register numbers cases after every known one, and refuses a second case for a material", () => {
  const empty: RegisterSnapshot = { cases: [], outcomes: [] };
  const change = { ...draft, title: "t", materialName: "TiO2 R-9", line: "Coatings" as const, received: "2026-12-09", materialImpact: "", candidates: [], team: { lead: "peter", lab: "lisa", quality: "quinn", regulatory: "rachel" }, documents: [], start: { stage: "new" as const } };
  const one = file(empty, { type: "file", change, requestId: "r1", takenIds: ["SCC-2026-046", "SCC-2026-029"], openMaterials: [] });
  assert.equal(one.cases[0].id, "SCC-2026-047");
  assert.deepEqual(one.outcomes.at(-1), { requestId: "r1", id: "SCC-2026-047" });
  const again = file(one, { type: "file", change, requestId: "r2", takenIds: ["SCC-2026-046"], openMaterials: [] });
  assert.equal(again.cases.length, 1);
  assert.equal(again.outcomes.at(-1)?.duplicateOf, "SCC-2026-047");
  const other = file(one, { type: "file", change: { ...change, material: "MAT-000233" }, requestId: "r3", takenIds: ["SCC-2026-046"], openMaterials: [] });
  assert.equal(other.cases[1].id, "SCC-2026-048");
  const blockedByOpen = file(empty, { type: "file", change: { ...change, material: "MAT-000417" }, requestId: "r4", takenIds: [], openMaterials: ["MAT-000417"] });
  assert.equal(blockedByOpen.cases.length, 0);
});
