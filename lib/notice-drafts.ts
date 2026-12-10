import { gateway } from "@ai-sdk/gateway";
import { generateText, Output } from "ai";
import { z } from "zod";
import { agentGatewayOptions, aiAvailable, PRIMARY_MODEL } from "./assessment";
import { displayDate, marketLabel, type Finding, type SupplierChange } from "./case";
import { changePhrase, missingFacts, noticeFacts, templateNotice, type Market, type NoticeDrafts, type NoticeFacts } from "./notices";

// The AI half of customer notices: one model call drafts the wording for every market, then each draft is
// held to the facts in lib/notices.ts. Server only.

const draftSchema = z.object({
  notices: z.array(z.object({
    market: z.enum(["US", "EU"]),
    subject: z.string().max(140),
    body: z.string().max(1500).describe("Plain text, short paragraphs, signed by Apex Additives, Product Change Control"),
  })),
});

const INSTRUCTIONS = [
  "You write customer notices about raw-material changes for Apex Additives. Customers are manufacturers who buy Apex's products.",
  "Write one notice per market given, as a short letter: 'Dear customer,', then two or three short paragraphs in plain sentences, then the sign-off. No headings, no bullet lists, no field labels.",
  "Say what changes (the raw material and what it becomes, in a natural sentence), in which products, from which date, and what Apex is doing about it. End by inviting questions to their Apex account manager.",
  "Use the product names, the raw material, the new site, grade or pack, and the change date exactly as given. Do not add facts, test results or promises that are not given. Do not mention notice periods or internal rules.",
  "Sign off as 'Kind regards,' then 'Apex Additives, Product Change Control'.",
].join("\n");

const prompt = (change: SupplierChange, all: NoticeFacts[]) => [
  `The change: ${changePhrase(change)}. Supplier: ${change.supplier}. Change date: ${displayDate(change.deadline)}.`,
  `What the supplier told Apex: ${change.change}`,
  ...all.map(f => `Notice for ${marketLabel(f.market)} customers (market ${f.market}): products ${f.products.join(", ")}. ${f.retest ? "Apex re-tests these products with the new raw material before the change and will confirm the results." : "Apex's existing qualifications cover the new raw material; specifications do not change."}`),
].join("\n");

// Drafts every notice the case needs. One model call for all markets; each draft is checked on its own.
export async function draftNotices(change: SupplierChange, findings: Finding[], requestedBy: string): Promise<NoticeDrafts> {
  const all = noticeFacts(change, findings);
  const template = (reason: string): NoticeDrafts => ({ notices: all.map(f => templateNotice(change, f)), by: "template", replaced: [], reason });
  if (!all.length) return { notices: [], by: "template", replaced: [] };
  if (!aiAvailable()) return template("No AI Gateway credentials in this environment.");

  try {
    const { output } = await generateText({
      model: gateway(PRIMARY_MODEL),
      providerOptions: { gateway: { ...agentGatewayOptions(requestedBy, change.id).gateway, tags: ["customer-notices", `case:${change.id}`] } },
      maxOutputTokens: 1_500,
      abortSignal: AbortSignal.timeout(30_000),
      output: Output.object({ schema: draftSchema }),
      system: INSTRUCTIONS,
      prompt: prompt(change, all),
    });
    const replaced: Market[] = [];
    const notices = all.map(facts => {
      const draft = output.notices.find(n => n.market === facts.market);
      if (draft && missingFacts(change, facts, draft).length === 0) return { market: facts.market, subject: draft.subject.trim(), body: draft.body.trim() };
      replaced.push(facts.market);
      return templateNotice(change, facts);
    });
    return { notices, by: "ai", replaced };
  } catch (error) {
    console.error("notice_model_failed", JSON.stringify({ caseId: change.id, error: error instanceof Error ? error.message : String(error) }));
    return template("The AI model didn't answer, so these use the standard wording.");
  }
}
