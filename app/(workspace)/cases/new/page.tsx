import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NewCase } from "@/app/ui/new-case";
import { requireUser } from "@/lib/session";
import "./new-case.css";

export const metadata: Metadata = { title: "New case" };

// Start a case from a supplier's change letter: paste it, check what was read against SAP, create the case.
export default function NewCasePage() {
  return <>
    <header className="topbar"><nav className="breadcrumb" aria-label="Breadcrumb"><Link href="/cases">Supplier changes</Link><span aria-hidden="true">/</span><span aria-current="page">New case</span></nav></header>
    <main className="page nc">
      <h1>New case from a supplier letter</h1>
      <Suspense fallback={<div className="sk-block" style={{ height: 320 }} />}><Form /></Suspense>
    </main>
  </>;
}

async function Form() {
  const user = await requireUser();
  if (user.role !== "Product Manager") return <p className="nc-note">Product Managers open new cases. Switch to Peter or Paula from the account menu.</p>;
  return <NewCase />;
}
