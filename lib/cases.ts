import { displayDate, supplierChanges, type ProductLine, type SupplierChange } from "./case";
import { whatMaterialDoes } from "./catalogue";

export type Stage = "new" | "assessing" | "review" | "ready" | "done";
export const stages: { id: Stage; label: string }[] = [
  { id: "new", label: "New" },
  { id: "assessing", label: "Checking" },
  { id: "review", label: "In review" },
  { id: "ready", label: "To send" },
  { id: "done", label: "Done" },
];

// A case as the board and calendar list it. Every case is live: its stage, owner and progress come from
// its own durable workflow (lib/board.ts).
export type CaseSummary = {
  id: string;
  title: string;
  supplier: string;
  material: string;
  does?: string;          // what the raw material does, in plain words
  line: ProductLine;
  opened: string;
  due: string;
  deadline: string;       // ISO date the change takes effect
  people: string[];
  waitingOn?: string;
  note?: string;
};

export const summaryOf = (c: SupplierChange): CaseSummary => ({
  id: c.id, title: c.title, supplier: c.supplier, material: c.materialName, does: whatMaterialDoes(c.material), line: c.line,
  opened: displayDate(c.received), due: displayDate(c.deadline), deadline: c.deadline,
  people: [c.team.lead, c.team.lab, c.team.quality, c.team.regulatory],
});

// The demo's starting cases. Cases filed from a supplier's letter come from the register (lib/changes.ts).
export const cases: CaseSummary[] = supplierChanges.map(summaryOf);

// Who works a case, by product line: its Product Manager, the lab, the plant's QC and Regulatory.
export const lineTeam: Record<ProductLine, SupplierChange["team"]> = {
  Coatings: { lead: "peter", lab: "lisa", quality: "quinn", regulatory: "rachel" },
  Plastics: { lead: "paula", lab: "lisa", quality: "quentin", regulatory: "rachel" },
  Inks: { lead: "paula", lab: "lisa", quality: "quentin", regulatory: "rachel" },
};
