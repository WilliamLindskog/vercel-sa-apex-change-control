import type { Metadata } from "next";
import { Suspense } from "react";
import { boardCards } from "@/lib/board";
import { stages } from "@/lib/cases";
import { allChanges } from "@/lib/changes";
import { productRegistry } from "@/lib/products";
import { whatMaterialDoes, whatProductIs } from "@/lib/catalogue";
import { requireUser } from "@/lib/session";
import { ProductTable, type ProductRow } from "./product-table";
import "./products.css";

export const metadata: Metadata = { title: "Products" };

// SAP writes names in capitals; the rest of the app uses sentence case ("Corrosion inhibitor CI-17").
const sentence = (name: string) => name.split(" ").map((word, i) => i && /^[A-Z][a-z]+$/.test(word) ? word.toLowerCase() : word).join(" ");

// Every product Apex sells, by product line, read from SAP's product master (cached). Each row shows
// where it is sold, what goes into it, and every supplier-change case that touches it, with its live stage.
export default function ProductsPage() {
  return <>
    <header className="topbar"><nav className="breadcrumb" aria-label="Breadcrumb"><span aria-current="page">Products</span></nav></header>
    <main className="page pr">
      <Suspense fallback={<div className="pr-skeleton sk-block" />}><Registry /></Suspense>
    </main>
  </>;
}

async function Registry() {
  await requireUser();
  const [products, cards, changes] = await Promise.all([productRegistry(), boardCards(), allChanges()]);
  const card = new Map(cards.map(c => [c.id, c]));
  const rows: ProductRow[] = products.map(product => {
    const goods = product.markets.map(m => m.finishedGood);
    return {
      family: product.family,
      name: product.name,
      line: product.line,
      use: whatProductIs(product.family) ?? null,
      markets: product.markets.map(m => ({ market: m.market, detail: `${m.finishedGood}, plant ${m.plant}` })),
      materials: product.materials.map(m => ({ name: sentence(m.name), does: whatMaterialDoes(m.material) ?? null })),
      // Open cases first, then the finished ones.
      cases: changes.filter(change => change.candidates.some(id => goods.includes(id))).map(change => {
        const c = card.get(change.id);
        const stage = c?.stage ?? "new";
        return { id: change.id, material: sentence(change.materialName), title: change.title, done: stage === "done", blocked: Boolean(c?.blocked), stage: stages.find(s => s.id === stage)?.label ?? "New" };
      }).sort((a, b) => Number(a.done) - Number(b.done)),
    };
  });
  return <ProductTable rows={rows} />;
}
