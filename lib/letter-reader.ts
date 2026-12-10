import { gateway } from "@ai-sdk/gateway";
import { generateText, Output } from "ai";
import { agentGatewayOptions, aiAvailable, PRIMARY_MODEL } from "./assessment";
import { apexSession } from "./apex-systems";
import { boardCards } from "./board";
import { allChanges, fileChange } from "./changes";
import { openCase } from "./case-store";
import { lineTeam } from "./cases";
import {
  blocked, caseTitle, checksFor, lineOf, letterSchema, matchMaterial, shortMaterialName, unquoted,
  type CaseDraft, type Check, type LetterReading, type SapMaterial,
} from "./letter";

// The server half of starting a case from a supplier's letter. Server only.

const today = () => new Date().toISOString().slice(0, 10);

// Every raw material in Apex's products, from SAP's product master: the list a person can pick from.
export async function sapMaterials(): Promise<SapMaterial[]> {
  const catalogue = await apexSession("normal").catalogue();
  const all = new Map<string, string>();
  for (const good of catalogue) for (const c of good.components) all.set(c.material, c.name);
  return [...all].map(([material, name]) => ({ material, name })).sort((a, b) => a.name.localeCompare(b.name));
}

const INSTRUCTIONS = [
  "You read supplier change letters for Apex Additives, a maker of coatings, plastic additives and inks.",
  "Return only what the letter says. If the letter does not give a field, give your best reading and quote the closest words.",
  "For quotes, copy the letter's words exactly, a short phrase each.",
  "changeType: SITE if production moves to another plant, PACKAGING if only the pack changes, FORMULATION for a new grade, recipe or replacement material.",
].join("\n");

export async function readLetter(letter: string, requestedBy: string): Promise<{ reading: LetterReading | null; reason?: string }> {
  if (!aiAvailable()) return { reading: null, reason: "AI isn't set up here, so fill in the fields from the letter." };
  try {
    const { output } = await generateText({
      model: gateway(PRIMARY_MODEL),
      providerOptions: { gateway: { ...agentGatewayOptions(requestedBy, "new").gateway, tags: ["letter-intake"] } },
      maxOutputTokens: 1_200,
      abortSignal: AbortSignal.timeout(30_000),
      output: Output.object({ schema: letterSchema }),
      system: INSTRUCTIONS,
      prompt: `Today is ${today()}.\n\nThe letter:\n"""\n${letter}\n"""`,
    });
    return { reading: output };
  } catch (error) {
    console.error("letter_model_failed", JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    return { reading: null, reason: "The AI didn't answer, so fill in the fields from the letter." };
  }
}

export function draftFrom(reading: LetterReading | null, materials: SapMaterial[]): CaseDraft {
  const match = reading ? matchMaterial(reading, materials) : null;
  return {
    supplier: reading?.supplier ?? "", material: match?.material ?? "", changeType: reading?.changeType ?? "FORMULATION",
    becomes: reading?.becomes ?? "", deadline: reading?.effectiveDate ?? "", change: reading?.summary ?? "", statement: reading?.supplierStatement ?? "",
  };
}

// Open cases (plan not yet sent), by raw material: one material, one open case.
async function openCases(): Promise<Map<string, string>> {
  const [changes, cards] = await Promise.all([allChanges(), boardCards()]);
  const done = new Set(cards.filter(card => card.stage === "done").map(card => card.id));
  return new Map(changes.filter(change => !done.has(change.id)).map(change => [change.material, change.id]));
}

// What SAP says about the draft's material, and every check, run fresh each time (never trusted from the browser).
export async function check(draft: CaseDraft, letter: string, reading?: LetterReading | null) {
  const session = apexSession("normal");
  const material = draft.material ? await session.material(draft.material) : null;
  const usedIn = material ? await session.whereUsed(draft.material) : [];
  const catalogue = usedIn.length ? await session.catalogue() : [];
  const hierarchy = catalogue.find(good => good.finishedGood === usedIn[0]?.finishedGood)?.line ?? "";
  const existing = material ? (await openCases()).get(draft.material) : undefined;
  const checks: Check[] = checksFor({
    draft, today: today(), usedIn, openCase: existing,
    sap: material ? { name: material.description, supplier: material.supplier } : null,
    unquoted: reading ? unquoted(letter, reading) : [],
  });
  return { checks, material, usedIn, line: lineOf(hierarchy) };
}

export class IntakeError extends Error {}

// File the case: checked again, numbered by the register, and its workflow started.
export async function createCase(draft: CaseDraft, letter: string) {
  const { checks, material, usedIn, line } = await check(draft, letter);
  if (blocked(checks) || !material) throw new IntakeError(checks.find(c => c.tone === "stop")?.text ?? "Check the fields.");
  if (!draft.becomes.trim() || !draft.change.trim()) throw new IntakeError("Say what the material becomes and what changes.");

  const received = today();
  const materialName = shortMaterialName(material.description);
  const open = [...(await openCases()).keys()];
  const outcome = await fileChange({
    title: caseTitle(materialName, draft.changeType), supplier: material.supplier, material: draft.material, materialName,
    becomes: draft.becomes.trim(), changeType: draft.changeType, line, received, deadline: draft.deadline,
    change: draft.change.trim(), materialImpact: draft.statement.trim(),
    candidates: usedIn.map(u => u.finishedGood), team: lineTeam[line],
    documents: [
      { id: "SUP-01", system: "Supplier notice", title: `Supplier change notice | ${received}`, detail: letter.trim().slice(0, 4000) },
      { id: "SUP-02", system: "Supplier notice", title: "Supplier technical statement", detail: draft.statement.trim() || "No statement in the letter." },
    ],
    start: { stage: "new" },
  }, crypto.randomUUID(), open);
  if (!outcome.id) throw new IntakeError(`There's already an open case for this material: ${outcome.duplicateOf}.`);
  await openCase(outcome.id);
  console.info("apex_case_filed", JSON.stringify({ caseId: outcome.id, material: draft.material, line, products: usedIn.length }));
  return outcome.id;
}
