import { z } from "zod";
import type { Scenario, SourceRecord, SystemCall } from "./apex-systems";
import type { ReviewRole } from "./users";

// A supplier-change case as it arrives: the supplier's notice about a raw material (an ingredient Apex buys),
// plus the final products (what Apex sells) that Purchasing flagged from memory.
// Everything else (what actually uses the material, what is qualified, what customers must be told) comes
// from Apex's systems at assessment time. Each case runs as its own durable workflow.
export type ChangeType = "FORMULATION" | "SITE" | "PACKAGING";
export type ProductLine = "Coatings" | "Plastics" | "Inks" | "Adhesives" | "Sealants";
type StartStage = "new" | "review" | "ready" | "done";

export type SupplierChange = {
  id: string;
  title: string;
  supplier: string;
  material: string;          // SAP number of the raw material
  materialName: string;      // the raw material, e.g. "Corrosion inhibitor CI-17"
  becomes: string;           // what replaces it: a grade, a site or a pack
  changeType: ChangeType;
  line: ProductLine;
  received: string;          // ISO date the notice arrived
  deadline: string;          // ISO date the change takes effect / supply ends
  change: string;
  materialImpact: string;
  candidates: string[];      // final products flagged by Purchasing; ERP decides which really use the raw material
  team: { lead: string; lab: string; quality: string; regulatory: string };
  documents: SourceRecord[];
  // Where the case stands when the demo starts. Earlier steps are replayed through the same workflow rules.
  // signed: how many assessments (Technical, Quality, Regulatory, in that order) were already signed off.
  start: { stage: StartStage; signed?: number; scenario?: Scenario };
};

const docs = (notice: string, statement: string, received: string): SourceRecord[] => [
  { id: "SUP-01", system: "Supplier notice", title: `Supplier change notice | ${received}`, detail: notice },
  { id: "SUP-02", system: "Supplier notice", title: "Supplier technical statement", detail: statement },
];

// Who works a case, by product line: its Product Manager, the lab, the plant's QC and Regulatory.
export const lineTeam: Record<ProductLine, SupplierChange["team"]> = {
  Coatings: { lead: "peter", lab: "lisa", quality: "quinn", regulatory: "rachel" },
  Plastics: { lead: "paula", lab: "lisa", quality: "quentin", regulatory: "rachel" },
  Inks: { lead: "paula", lab: "lisa", quality: "quentin", regulatory: "rachel" },
  Adhesives: { lead: "priya", lab: "lisa", quality: "quinn", regulatory: "rachel" },
  Sealants: { lead: "priya", lab: "lisa", quality: "quinn", regulatory: "rachel" },
};

// The demo's starting cases. Each case's team follows from its product line.
// Demo dates (moved 10 Dec 2026): open cases leave the supplier's notice window open, so only what is meant
// to be urgent looks urgent (Wax W-210: customer notice due 20 Dec). Keep them in step with the SAP supply-end
// dates in apex-systems/lib/data.js, which the impact check cites.
export const supplierChanges: SupplierChange[] = ([
  {
    id: "SCC-2026-029", title: "Antioxidant AO-12 packaging change", supplier: "Corvane Industrial", material: "MAT-000112", materialName: "Antioxidant AO-12", becomes: "500 kg octabins",
    changeType: "PACKAGING", line: "Plastics", received: "2026-08-11", deadline: "2026-09-30",
    change: "AO-12 moves from 25 kg bags to 500 kg octabins.", materialImpact: "Same grade, same plant. Only the pack changes.",
    candidates: ["FG-190-US"],
    documents: docs("25 kg bags end 30 Sep 2026; 500 kg octabins from then on.", "Product, grade and plant unchanged. Certificate of analysis unchanged.", "11 Aug 2026"),
    start: { stage: "done" },
  },
  {
    id: "SCC-2026-033", title: "Dispersant PD-4 site transfer", supplier: "Halvorsen Chemie", material: "MAT-000404", materialName: "Dispersant PD-4", becomes: "Antwerp plant",
    changeType: "SITE", line: "Coatings", received: "2026-09-02", deadline: "2026-10-21",
    change: "PD-4 production moves from Leverkusen to Antwerp.", materialImpact: "Same recipe; new reactor line and raw-material sources at the new site.",
    candidates: ["FG-430-US", "FG-430-EU", "FG-440-US", "FG-440-EU"],
    documents: docs("Leverkusen output ends 21 Oct 2026; Antwerp supplies from then on.", "Antwerp batches meet the same specification; three validation lots attached.", "2 Sep 2026"),
    start: { stage: "done" },
  },
  {
    id: "SCC-2026-038", title: "Silica SX-9 packaging change", supplier: "Corvane Industrial", material: "MAT-000309", materialName: "Silica SX-9", becomes: "15 kg valve bags",
    changeType: "PACKAGING", line: "Coatings", received: "2026-10-21", deadline: "2027-01-29",
    change: "SX-9 moves from 10 kg to 15 kg valve bags.", materialImpact: "Same grade and plant. Only the pack changes.",
    candidates: ["FG-450-US", "FG-450-EU"],
    documents: docs("10 kg bags end 29 Jan 2027.", "Product unchanged; pallet pattern changes.", "21 Oct 2026"),
    start: { stage: "ready" },
  },
  {
    id: "SCC-2026-039", title: "Pigment PY-83 grade change", supplier: "Sunfield Colours", material: "MAT-000683", materialName: "Pigment PY-83", becomes: "PY-83 HR",
    changeType: "FORMULATION", line: "Inks", received: "2026-11-02", deadline: "2026-12-15",
    change: "Sunfield replaces PY-83 with the higher-opacity grade PY-83 HR.", materialImpact: "Shade within tolerance per supplier; opacity is higher.",
    candidates: ["FG-720-US", "FG-720-EU", "FG-730-US"],
    documents: docs("PY-83 standard grade ends 15 Dec 2026; PY-83 HR replaces it.", "Shade delta E under 1.0; opacity up 8%. Not certified as equivalent.", "2 Nov 2026"),
    start: { stage: "done" },
  },
  {
    id: "SCC-2026-040", title: "Wax W-210 plant relocation", supplier: "Nordhavn Waxes", material: "MAT-000210", materialName: "Wax W-210", becomes: "Esbjerg plant",
    changeType: "SITE", line: "Coatings", received: "2026-11-03", deadline: "2027-04-19",
    change: "W-210 production moves from Aarhus to Esbjerg.", materialImpact: "Same recipe; new prilling tower.",
    candidates: ["FG-440-US", "FG-440-EU"],
    documents: docs("Aarhus output ends 19 Apr 2027.", "Particle size distribution may shift slightly; drop-point unchanged.", "3 Nov 2026"),
    start: { stage: "review", signed: 1 },
  },
  {
    id: "SCC-2026-041", title: "Corrosion inhibitor CI-17 replacement proposed", supplier: "Meridian Specialty Materials", material: "MAT-000417", materialName: "Corrosion inhibitor CI-17", becomes: "CI-17R",
    changeType: "FORMULATION", line: "Coatings", received: "2026-11-12", deadline: "2027-04-30",
    change: "Supplier will discontinue corrosion inhibitor CI-17 and proposes CI-17R as the replacement.",
    materialImpact: "Replacement formulation has a revised stabilizer package. No performance equivalency claim has been accepted by Apex.",
    candidates: ["FG-420-US", "FG-420-EU", "FG-088-US"],
    documents: docs("CI-17 production ends 30 Apr 2027; CI-17R is the proposed replacement.", "CI-17R contains a revised stabilizer package; equivalency is not certified.", "12 Nov 2026"),
    start: { stage: "new" },
  },
  {
    id: "SCC-2026-042", title: "UV absorber UV-5 discontinued", supplier: "Brightwater Chemicals", material: "MAT-000505", materialName: "UV absorber UV-5", becomes: "UV-5X",
    changeType: "FORMULATION", line: "Plastics", received: "2026-11-09", deadline: "2027-03-31",
    change: "Brightwater discontinues UV-5 and offers UV-5X.", materialImpact: "UV-5X uses a different benzotriazole; weathering data is from the supplier only.",
    candidates: ["FG-170-US", "FG-170-EU", "FG-175-US"],
    documents: docs("UV-5 ends 31 Mar 2027; UV-5X is offered as replacement.", "UV-5X has a different benzotriazole; 2,000 h weathering data attached.", "9 Nov 2026"),
    start: { stage: "review", signed: 2, scenario: "missing-eu-qualification" },
  },
  {
    id: "SCC-2026-043", title: "Slip agent E-8 site transfer", supplier: "Halvorsen Chemie", material: "MAT-000508", materialName: "Slip agent E-8", becomes: "Gdańsk plant",
    changeType: "SITE", line: "Plastics", received: "2026-11-10", deadline: "2027-05-14",
    change: "E-8 production moves from Hamburg to Gdańsk.", materialImpact: "Same recipe; different fatty-acid source.",
    candidates: ["FG-160-US", "FG-160-EU"],
    documents: docs("Hamburg output ends 14 May 2027.", "Fatty-acid source changes; purity specification unchanged.", "10 Nov 2026"),
    start: { stage: "review" },
  },
  {
    id: "SCC-2026-044", title: "Pigment PB-15:3 grade change", supplier: "Sunfield Colours", material: "MAT-000615", materialName: "Pigment PB-15:3", becomes: "PB-15:3B",
    changeType: "FORMULATION", line: "Inks", received: "2026-11-13", deadline: "2027-04-15",
    change: "Sunfield moves PB-15:3 to a beta crystal form, PB-15:3B.", materialImpact: "Shade shifts greener; food-contact status to be confirmed.",
    candidates: ["FG-710-US", "FG-710-EU", "FG-725-US"],
    documents: docs("PB-15:3 alpha form ends 15 Apr 2027.", "Beta form; shade greener; migration data pending.", "13 Nov 2026"),
    start: { stage: "new" },
  },
  {
    id: "SCC-2026-045", title: "Resin R-50 grade change", supplier: "Meridian Specialty Materials", material: "MAT-000502", materialName: "Resin R-50", becomes: "R-50N",
    changeType: "FORMULATION", line: "Inks", received: "2026-11-13", deadline: "2027-05-28",
    change: "Meridian replaces R-50 with the bio-based grade R-50N.", materialImpact: "Softening point 4 °C lower; adhesion data from the supplier only.",
    candidates: ["FG-710-US", "FG-710-EU", "FG-730-US"],
    documents: docs("R-50 ends 28 May 2027; R-50N replaces it.", "R-50N is 40% bio-based; softening point 4 °C lower.", "13 Nov 2026"),
    start: { stage: "new" },
  },
  {
    id: "SCC-2026-046", title: "Talc T-12 packaging change", supplier: "Nordic Minerals", material: "MAT-000312", materialName: "Talc T-12", becomes: "1 t big bags",
    changeType: "PACKAGING", line: "Plastics", received: "2026-11-14", deadline: "2027-03-31",
    change: "T-12 moves from 25 kg bags to 1 t big bags.", materialImpact: "Same grade and mine. Only the pack changes.",
    candidates: ["FG-150-US", "FG-150-EU"],
    documents: docs("25 kg bags end 31 Mar 2027.", "Product unchanged; big-bag discharge station needed.", "14 Nov 2026"),
    start: { stage: "new" },
  },
  {
    id: "SCC-2026-049", title: "EVA copolymer EV-28 grade change", supplier: "Baltic Polymers", material: "MAT-000521", materialName: "EVA copolymer EV-28", becomes: "EV-28B",
    changeType: "FORMULATION", line: "Adhesives", received: "2026-11-24", deadline: "2027-05-31",
    change: "Baltic Polymers replaces EV-28 with EV-28B, made with a new catalyst.", materialImpact: "Vinyl acetate content unchanged; melt index 10% higher, so the adhesive may set faster.",
    candidates: ["FG-510-US", "FG-510-EU", "FG-540-US"],
    documents: docs("EV-28 ends 31 May 2027; EV-28B replaces it.", "New catalyst; vinyl acetate 28%; melt index 10% higher. Not certified as equivalent.", "24 Nov 2026"),
    start: { stage: "new" },
  },
  {
    id: "SCC-2026-050", title: "Silicone polymer SP-80 site transfer", supplier: "Kestrel Silicones", material: "MAT-000631", materialName: "Silicone polymer SP-80", becomes: "Tarragona plant",
    changeType: "SITE", line: "Sealants", received: "2026-11-26", deadline: "2027-06-30",
    change: "SP-80 production moves from Leuna to Tarragona.", materialImpact: "Same recipe; viscosity specification unchanged; new siloxane feedstock supplier.",
    candidates: ["FG-610-US", "FG-610-EU"],
    documents: docs("Leuna output ends 30 Jun 2027; Tarragona supplies from then on.", "Tarragona batches meet the same viscosity and volatile-content specification; two validation lots attached.", "26 Nov 2026"),
    start: { stage: "review" },
  },
] satisfies Omit<SupplierChange, "team">[]).map(change => ({ ...change, team: lineTeam[change.line] }));

export const getChange = (id: string) => {
  const change = supplierChanges.find(c => c.id === id);
  if (!change) throw new Error(`Unknown case ${id}`);
  return change;
};

// The case the demo script walks through, and the one the AI test set runs against.
export const supplierChange = getChange("SCC-2026-041");

// Plain ISO dates (YYYY-MM-DD) are read at noon UTC, so no time zone moves them to another day.
export const DAY = 86_400_000;
export const displayDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const daysUntil = (date: string, now = Date.now()) => Math.ceil((new Date(date).getTime() - now) / DAY);
// The date some days before another, e.g. the last day to tell customers before the change date.
export const daysBefore = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) - days * DAY).toISOString().slice(0, 10);

// What a reviewer would typically write, drafted from the impact check. Used to prefill the sign-off box,
// and as the note on sign-offs replayed when a case starts part-way through.
export function defaultNote(role: ReviewRole, findings: { product: string; market: string; disposition: string; noticeDays: number | null }[], change: SupplierChange) {
  const name = (f: { product: string; market: string }) => `${f.product.replace(/ \(eu\)$/i, "")} ${f.market}`;
  const retest = findings.filter(f => f.disposition === "requalification_required").map(name).join(", ");
  if (role === "Technical") return retest ? `Lab-scale performance tests with ${change.becomes} planned for ${retest}.` : `No lab tests needed: existing qualifications cover ${change.becomes}.`;
  if (role === "Quality") return retest ? `Production trial and QC tests planned for ${retest} once lab tests pass.` : `No production trial needed for ${change.becomes}.`;
  const notices = findings.filter(f => f.disposition !== "unaffected" && f.noticeDays);
  return notices.length ? `Customer notices: ${notices.map(f => `${f.noticeDays} days ${f.market === "EU" ? "EMEA" : "US"}`).filter((v, i, a) => a.indexOf(v) === i).join(", ")}.` : "No customer notice required.";
}

export const dispositions = ["requalification_required", "unaffected", "uncertain", "qualified"] as const;
export type Disposition = (typeof dispositions)[number];
// The words people see for each status, on the case page and in Mango's answers.
export const statusLabel: Record<Disposition, string> = { qualified: "Qualified", requalification_required: "Re-test", unaffected: "Not affected", uncertain: "Can't decide" };
// Who must resolve an open question: one of the three assessments, or the Product Manager.
const owners = ["Technical", "Quality", "Regulatory", "Product Manager"] as const;

// The shape the model must return. Anything outside it is rejected before it reaches a person.
export const assessmentSchema = z.object({
  summary: z.string().describe("Two sentences for the Product Manager: which final products are affected and what has to happen."),
  findings: z.array(z.object({
    finishedGood: z.string().describe("ERP finished good number, e.g. FG-420-US"),
    product: z.string(),
    market: z.enum(["US", "EU"]),
    disposition: z.enum(dispositions),
    rationale: z.string().describe("One sentence, citing what the records say."),
    evidenceIds: z.array(z.string()).min(1).describe("IDs of the records this finding relies on"),
    noticeDays: z.number().nullable().describe("Customer notice period from the regulatory rule, if one applies"),
  })),
  openQuestions: z.array(z.object({
    finishedGood: z.string(),
    detail: z.string(),
    owner: z.enum(owners),
  })),
});

export type Assessment = z.infer<typeof assessmentSchema>;
export type Finding = Assessment["findings"][number];

// The model name on an earlier assessment replayed when a case is loaded part-way: not a live check.
export const REPLAYED_MODEL = "Policy rules";

export type AssessmentRun = {
  assessment: Assessment;
  sources: SourceRecord[];
  calls: SystemCall[];
  mode: "ai-gateway" | "rules-only";
  model: string;
  fallbackReason?: string;
  corrections: string[];
  latencyMs: number;
  usage?: { inputTokens?: number; outputTokens?: number };
  modelCalls?: number;
  costUsd?: number;
  requestedModel?: string;
  generationId?: string;
  completedAt: string;
};

export type ProgressItem = { system: "Apex" | "ERP" | "QMS" | "Regulatory" | "AI" | "Policy"; label: string; ok: boolean; ms?: number };

export type SignOff = { role: ReviewRole; reviewer: string; note: string; at: string };

// The durable case record. The workflow owns it; the UI only ever reads the latest snapshot.
export type CaseState = {
  caseId: string;
  runId: string;
  scenario: Scenario;
  version: number;
  assessing: boolean;
  assessment: AssessmentRun | null;
  signOffs: Record<ReviewRole, SignOff | null>;
  // notices: the customer notices the Product Manager approved when sending, one per market.
  routed: { by: string; to: string; at: string; notices?: { market: "US" | "EU"; subject: string; body: string }[] } | null;
  aiRuns: { day: string; count: number };
  // Live progress of the running assessment, one entry per lookup. Cleared when a new assessment starts.
  progress: ProgressItem[];
  // The case history. It outlives a reset: a new run starts with the earlier entries and a "reset" marker,
  // so nothing that happened on a case is ever dropped from its record.
  log: LogEntry[];
  // What happened to each recent action, by the request ID the browser sent with it: accepted, or rejected
  // and why. The page reads this to tell the person, instead of reading the history text. Missing on runs
  // started before it existed.
  outcomes?: Outcome[];
  // An open send-back: a reviewer returned the case to the step before theirs, with a reason. It stays until
  // that step acts again (the earlier reviewer re-signs, or the Product Manager re-runs the impact check).
  returned?: SendBack | null;
};

// Who a reviewer sends back to: the reviewer before them, or the Product Manager when Technical (the first) sends back.
export type SendBackTarget = ReviewRole | "Product Manager";
export type SendBack = { from: ReviewRole; to: SendBackTarget; by: string; reason: string; at: string };

export type Outcome = { requestId: string; action: "assess" | "sign" | "route" | "sendBack"; accepted: boolean; reason?: string; by?: string; at: string; failed?: string };

// One line of case history. by is the user ID of whoever acted (names can change; IDs don't);
// it is missing for system events such as "Case opened" or a demo reset.
// kind "mango": a reminder from the deadline watch (lib/deadline-watch.ts); key says which one, so it is never repeated.
// kind "returned": a reviewer sent the case back, with their reason.
export type LogEntry = { at: string; text: string; by?: string; kind?: "reset" | "rejected" | "failed" | "mango" | "returned"; key?: string };

// A product without its family suffix, e.g. "Aeroshield 420".
export const shortName = (product: string) => product.replace(/ \(eu\)$/i, "").replace(/ (Protective Coating|Plastic Additive)$/i, "");
export const marketLabel = (market: string) => (market === "EU" ? "EMEA" : "United States");
