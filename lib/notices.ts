import { displayDate, type Finding, type SupplierChange } from "./case";

// Customer notices for a change, one per market. The facts (which products, which dates, how much notice)
// come from the signed impact check, never from the model. The model only writes the wording (lib/notice-drafts.ts),
// and every draft is checked for those facts before a person sees it; a draft that drops one gets the template.

export type Market = "US" | "EU";
export type CustomerNotice = { market: Market; subject: string; body: string };
export type NoticeDrafts = { notices: CustomerNotice[]; by: "ai" | "template"; replaced: Market[]; reason?: string };

export type NoticeFacts = { market: Market; products: string[]; noticeDays: number; tellBy: string; retest: boolean };

// Which markets need a notice, and what each must say. Only findings that need customers told count.
export function noticeFacts(change: SupplierChange, findings: Finding[]): NoticeFacts[] {
  const needing = findings.filter(f => f.disposition !== "unaffected" && f.disposition !== "uncertain" && (f.noticeDays ?? 0) > 0);
  return (["US", "EU"] as const).flatMap(market => {
    const of = needing.filter(f => f.market === market);
    if (!of.length) return [];
    const noticeDays = Math.max(...of.map(f => f.noticeDays ?? 0));
    const tellBy = new Date(Date.parse(`${change.deadline}T12:00:00Z`) - noticeDays * 86_400_000).toISOString().slice(0, 10);
    const products = [...new Set(of.map(f => f.product.replace(/ \(eu\)$/i, "")))];
    return [{ market, products, noticeDays, tellBy, retest: of.some(f => f.disposition === "requalification_required") }];
  });
}

// The change in one plain phrase: "becomes" is a site, a grade or a pack, depending on the kind of change.
export function changePhrase(change: SupplierChange) {
  if (change.changeType === "SITE") return `${change.materialName} will be made at the supplier's ${change.becomes}`;
  if (change.changeType === "PACKAGING") return `${change.materialName} will be delivered in ${change.becomes}`;
  return `${change.materialName} is replaced by ${change.becomes}`;
}

// The plain template: always correct, used when the AI is off, fails, or leaves out a fact.
export function templateNotice(change: SupplierChange, facts: NoticeFacts): CustomerNotice {
  const products = facts.products.join(", ");
  return {
    market: facts.market,
    subject: `Change notice: ${change.materialName} in ${products}`,
    body: [
      "Dear customer,",
      `${changePhrase(change)}. It is a raw material in ${products}, and the change takes effect on ${displayDate(change.deadline)}.`,
      facts.retest
        ? "We are re-testing the affected products with the new raw material before the change, and will confirm the results to you."
        : "Our existing qualifications cover the new raw material, so the products' specifications do not change.",
      "Please contact your Apex account manager with any questions.",
      "Kind regards,\nApex Additives, Product Change Control",
    ].join("\n\n"),
  };
}

// The facts a draft must contain, word for word. Missing any of them means the draft is not used.
export function missingFacts(change: SupplierChange, facts: NoticeFacts, notice: Pick<CustomerNotice, "subject" | "body">): string[] {
  const text = `${notice.subject}\n${notice.body}`.toLowerCase();
  const required = [...facts.products, change.materialName, change.becomes, displayDate(change.deadline)];
  return required.filter(fact => !text.includes(fact.toLowerCase()));
}

