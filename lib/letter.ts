import { z } from "zod";
import type { ChangeType, ProductLine } from "./case";

// Starting a case from a supplier's letter. The AI only proposes what the letter says (lib/letter-reader.ts);
// everything here is plain code: each field must quote the letter, the material must be one Apex buys in SAP,
// and the products a case covers come from SAP's where-used list, never from the model.

export const changeTypes = ["FORMULATION", "SITE", "PACKAGING"] as const satisfies readonly ChangeType[];
export const changeTypeLabel: Record<ChangeType, string> = { FORMULATION: "Grade or formulation", SITE: "Production site", PACKAGING: "Packaging only" };

// What the model must return. Each field comes with the words of the letter it was read from.
export const letterSchema = z.object({
  supplier: z.string().describe("The supplier company that wrote the letter"),
  materialName: z.string().describe("The raw material as the letter names it, e.g. 'Titanium dioxide R-9'"),
  materialNumber: z.string().nullable().describe("Apex's SAP material number if the letter gives one, e.g. MAT-000102; otherwise null"),
  changeType: z.enum(changeTypes).describe("FORMULATION for a new grade or recipe, SITE for a new production site, PACKAGING for a pack change only"),
  becomes: z.string().describe("What replaces it, short: the new grade ('CI-17R'), site ('Rotterdam plant') or pack ('500 kg octabins')"),
  effectiveDate: z.string().describe("When the change takes effect, as YYYY-MM-DD"),
  summary: z.string().describe("One plain sentence: what changes"),
  supplierStatement: z.string().describe("What the supplier says about specification, quality or equivalence; one or two sentences"),
  quotes: z.object({
    supplier: z.string(), material: z.string(), changeType: z.string(), becomes: z.string(), effectiveDate: z.string(),
  }).describe("For each field, the exact words copied from the letter that say it"),
});
export type LetterReading = z.infer<typeof letterSchema>;
type QuotedField = keyof LetterReading["quotes"];

// The form a person checks and edits before the case is created. material is the SAP material number;
// deadline the ISO date the change takes effect.
export const draftSchema = z.object({
  supplier: z.string().max(200), material: z.string().max(20), changeType: z.enum(changeTypes), becomes: z.string().max(120),
  deadline: z.string().max(10), change: z.string().max(600), statement: z.string().max(1200),
});
export type CaseDraft = z.infer<typeof draftSchema>;

export type Check = { tone: "ok" | "warn" | "stop"; text: string; caseId?: string };
export type SapMaterial = { material: string; name: string };

const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// A quote counts if its words appear in the letter in that order, ignoring case, punctuation and line breaks.
export function quoted(letter: string, quote: string) {
  const q = words(quote);
  return q.length >= 3 && ` ${words(letter)} `.includes(` ${q} `);
}

// Fields whose quote is not in the letter: the model may have made them up, so the person is told to look.
export function unquoted(letter: string, reading: LetterReading): QuotedField[] {
  return (Object.keys(reading.quotes) as QuotedField[]).filter(field => !quoted(letter, reading.quotes[field]));
}

// The grade code in a material name, e.g. "R-9" in "Titanium dioxide R-9" or "CR-5" in "Carrier resin CR-5".
const code = (name: string) => name.toUpperCase().match(/\b[A-Z]{1,3}-?\d+(?::\d+)?[A-Z]?\b/)?.[0]?.replace("-", "") ?? null;

// Which SAP material the letter is about: its SAP number if it gives one, else the name, by grade code first.
export function matchMaterial(reading: Pick<LetterReading, "materialName" | "materialNumber">, materials: SapMaterial[]): SapMaterial | null {
  const byNumber = materials.find(m => m.material === reading.materialNumber?.trim().toUpperCase());
  if (byNumber) return byNumber;
  const wanted = code(reading.materialName);
  const byCode = wanted ? materials.filter(m => code(m.name) === wanted) : [];
  if (byCode.length === 1) return byCode[0];
  const name = words(reading.materialName);
  const byName = (byCode.length ? byCode : materials).filter(m => words(m.name).includes(name) || name.includes(words(m.name)));
  return byName.length === 1 ? byName[0] : null;
}

// Same company, allowing for "GmbH", "Ltd" and capitals: one name contains the other's first word.
export function sameSupplier(a: string, b: string) {
  const strip = (s: string) => words(s).replace(/\b(gmbh|ltd|limited|inc|llc|bv|nv|sa|ag|plc|co|company|corp|corporation)\b/g, "").trim();
  const [x, y] = [strip(a), strip(b)];
  return Boolean(x && y) && (x.includes(y.split(" ")[0]) || y.includes(x.split(" ")[0]));
}

const daysFrom = (today: string, date: string) => Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
const isIsoDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T12:00:00Z`));

// Everything a person should know before creating the case, from what SAP and the open cases say.
export function checksFor(input: {
  draft: CaseDraft; today: string;
  sap: { name: string; supplier: string } | null;
  usedIn: { finishedGood: string; product: string }[];
  openCase?: string;
  unquoted?: QuotedField[];
}): Check[] {
  const { draft, sap, usedIn, today } = input;
  const checks: Check[] = [];
  if (!sap) checks.push({ tone: "stop", text: "This isn't a raw material Apex buys, according to SAP. Pick the material from the list." });
  else checks.push({ tone: "ok", text: `${sap.name} (${draft.material}) is in SAP.` });
  if (input.openCase) checks.push({ tone: "stop", text: `There's already an open case for this material: ${input.openCase}.`, caseId: input.openCase.startsWith("SCC-") ? input.openCase : undefined });
  if (sap) {
    checks.push(sameSupplier(sap.supplier, draft.supplier)
      ? { tone: "ok", text: `SAP lists ${sap.supplier} as its supplier.` }
      : { tone: "warn", text: `SAP lists ${sap.supplier} as its supplier, not ${draft.supplier || "the sender"}. Check who wrote the letter.` });
    checks.push(usedIn.length
      ? { tone: "ok", text: `Used in ${usedIn.length} final ${usedIn.length === 1 ? "product" : "products"}: ${[...new Set(usedIn.map(u => u.product.replace(/ \((eu|us)\)$/i, "")))].join(", ")}.` }
      : { tone: "warn", text: "SAP shows no final product using it, so the impact check will have nothing to assess." });
  }
  if (!isIsoDate(draft.deadline)) checks.push({ tone: "stop", text: "Give the date the change takes effect." });
  else {
    const days = daysFrom(today, draft.deadline);
    if (days < 0) checks.push({ tone: "warn", text: `The change date is ${-days} days ago. Customer notices are already late.` });
    else if (days < 90) checks.push({ tone: "warn", text: `The change is in ${days} days. EMEA customers may need up to 120 days' notice.` });
    else checks.push({ tone: "ok", text: `The change is in ${days} days.` });
  }
  const fieldName: Record<QuotedField, string> = { supplier: "supplier", material: "raw material", changeType: "kind of change", becomes: "what it becomes", effectiveDate: "change date" };
  const missing = input.unquoted ?? [];
  if (missing.length) checks.push({ tone: "warn", text: `Couldn't find the ${missing.map(f => fieldName[f]).join(", ")} word for word in the letter. Check ${missing.length === 1 ? "it" : "them"} against the letter.` });
  return checks;
}

export const blocked = (checks: Check[]) => checks.some(c => c.tone === "stop");

export function caseTitle(materialName: string, changeType: ChangeType) {
  return `${materialName} ${changeType === "SITE" ? "site transfer" : changeType === "PACKAGING" ? "packaging change" : "grade change"}`;
}

// SAP's name cut after the grade code, so the case reads "Titanium Dioxide R-9", not "... R-9 Rutile".
export function shortMaterialName(sapName: string) {
  const c = code(sapName);
  const parts = sapName.split(" ");
  const at = c ? parts.findIndex(part => code(part) === c) : -1;
  return at >= 0 ? parts.slice(0, at + 1).join(" ") : sapName;
}

export const lineOf = (hierarchy: string): ProductLine => (/coat/i.test(hierarchy) ? "Coatings" : /ink/i.test(hierarchy) ? "Inks" : /adhes/i.test(hierarchy) ? "Adhesives" : /seal/i.test(hierarchy) ? "Sealants" : "Plastics");

// A real-looking letter, so the demo can be tried without one.
export const sampleLetter = `ARCADIA PIGMENTS S.L.
Polígono Industrial Nuevo Puerto, 21810 Huelva, Spain

To: Apex Additives, Purchasing
Date: 9 December 2026
Subject: Change notification: Titanium dioxide R-9 (rutile), production site

Dear customer,

We are writing to inform you that production of Titanium dioxide R-9 will move from our Huelva plant to our Rotterdam plant. The last deliveries from Huelva will ship on 30 April 2027; from that date all R-9 will be supplied from Rotterdam.

The Rotterdam line uses the same chloride process and the same surface treatment. Particle size, oil absorption and tint strength remain within the current specification. Three validation lots and certificates of analysis are available on request.

Your Apex material number MAT-000102 is not affected in name or grade.

Kind regards,
Marta Ruiz
Customer Quality Manager, Arcadia Pigments`;
