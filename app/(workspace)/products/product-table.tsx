"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

export type ProductRow = {
  family: string;
  name: string;
  line: string;
  use: string | null;
  markets: { market: string; detail: string }[];
  materials: { name: string; does: string | null }[];
  cases: { id: string; material: string; title: string; done: boolean; blocked: boolean; stage: string }[];
};

// The product registry with a search box and an "open changes only" filter. Both live in the address
// (?q=wax&open=1), so a view can be shared as a link and survives going back. A row with exactly one open
// case opens that case when clicked; every case is also a link of its own, for the keyboard.
export function ProductTable({ rows }: { rows: ProductRow[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const path = usePathname();
  const [query, setQueryState] = useState(params.get("q") ?? "");
  const [openOnly, setOpenOnlyState] = useState(params.get("open") === "1");
  const remember = (next: { q: string; open: boolean }) => {
    const url = new URLSearchParams();
    if (next.q.trim()) url.set("q", next.q.trim());
    if (next.open) url.set("open", "1");
    // The browser's own history, not router.replace: no trip to the server, the data is already here.
    window.history.replaceState(null, "", url.size ? `${path}?${url}` : path);
  };
  const setQuery = (q: string) => { setQueryState(q); remember({ q, open: openOnly }); };
  const setOpenOnly = (open: boolean) => { setOpenOnlyState(open); remember({ q: query, open }); };
  const q = query.trim().toLowerCase();
  const isOpen = (row: ProductRow) => row.cases.some(c => !c.done);
  const shown = rows.filter(row => (!openOnly || isOpen(row)) && (!q || [row.name, row.family, row.use ?? "", ...row.materials.map(m => m.name), ...row.cases.map(c => c.material)].some(text => text.toLowerCase().includes(q))));
  const lines = [...new Set(rows.map(r => r.line))];

  return <>
    <header className="pr-head">
      <div>
        <h1>Final products</h1>
        <p>{rows.length} products in {lines.length} lines, {rows.filter(isOpen).length} with an open raw-material change | from SAP</p>
      </div>
      <div className="pr-tools">
        <label className="pr-search">
          <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search" aria-label="Search products or materials" />
        </label>
        <button type="button" className="pr-toggle" aria-pressed={openOnly} onClick={() => setOpenOnly(!openOnly)}>Open changes only</button>
      </div>
    </header>

    {shown.length === 0 && <p className="pr-empty" role="status">No products match{q ? ` "${query.trim()}"` : ""}{openOnly ? " with an open change" : ""}.</p>}

    {lines.map(line => {
      const of = shown.filter(p => p.line === line);
      if (!of.length) return null;
      return <section key={line} className="pr-line" aria-labelledby={`line-${line}`}>
        <h2 id={`line-${line}`}>{line}<span>{of.length}</span></h2>
        <div className="pr-table" role="table" aria-label={`${line} final products`}>
          <div className="pr-row is-head" role="row"><span role="columnheader">Final product</span><span role="columnheader">Markets</span><span role="columnheader">Raw materials</span><span role="columnheader">Raw-material changes</span></div>
          {of.map(product => {
            const open = product.cases.filter(c => !c.done);
            const only = open.length === 1 ? open[0] : null;
            return <div key={product.family} role="row" className={`pr-row ${only ? "is-link" : ""}`} onClick={only ? event => { if (!(event.target as HTMLElement).closest("a")) router.push(`/cases/${only.id}`); } : undefined}>
              <span role="cell" className="pr-name"><strong>{product.name}</strong>{product.use && <span className="pr-use">{product.use}</span>}<code>{product.family}</code></span>
              <span role="cell" className="pr-markets">{product.markets.map(m => <em key={m.market} title={m.detail}>{m.market}</em>)}</span>
              <span role="cell" className="pr-materials">{product.materials.map((m, i) => <span key={m.name} title={m.does ? `${m.name}: ${m.does}` : undefined}>{i ? ", " : ""}{m.name}</span>)}</span>
              <span role="cell" className="pr-cases">
                {product.cases.length === 0 ? <span className="pr-none">None</span> : product.cases.map(c => <Link key={c.id} href={`/cases/${c.id}`} className={`pr-case ${c.done ? "is-done" : c.blocked ? "is-blocked" : ""}`} title={c.title}>
                  <span>{c.material}</span><small>{c.blocked && !c.done ? "Blocked" : c.stage}</small>
                </Link>)}
              </span>
            </div>;
          })}
        </div>
      </section>;
    })}
  </>;
}
