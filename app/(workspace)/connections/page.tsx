import type { Metadata } from "next";
import { Suspense } from "react";
import { checkConnection } from "@/lib/apex-systems";
import { systemsActivity } from "@/lib/board";
import { tools } from "@/lib/connections";
import { requireUser } from "@/lib/session";
import { CheckAgain } from "./check-again";
import "./connections.css";

export const metadata: Metadata = { title: "Connections" };

// Two kinds of connection, kept honest:
//   Apex systems: live today, read-only through Apex's service API (production: Vercel Secure Compute).
//                 The status is a live check made when the page opens; the usage comes from the lookups
//                 real impact checks made.
//   Your tools:   phase 2, through Vercel Connect (IT-approved connectors, per-person consent, short-lived
//                 tokens). Shown so people know what is coming; nothing here pretends to work.
const apexSystems = [
  { system: "ERP", name: "SAP S/4HANA", mark: "SAP", tone: "sap", reads: "Material master, where-used, bills of materials and the product catalogue" },
  { system: "QMS", name: "Veeva QMS", mark: "V", tone: "veeva", reads: "Qualifications and what each one covers" },
  { system: "Regulatory", name: "Regulatory", mark: "R", tone: "reg", reads: "Customer-notification rules and notice periods, by market" },
] as const;

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export default function ConnectionsPage() {
  return <>
    <header className="topbar"><nav className="breadcrumb" aria-label="Breadcrumb"><span aria-current="page">Connections</span></nav></header>
    <main className="page cn">
      <header className="cn-intro">
        <h1>Connections</h1>
        <p>What the app reads to check a supplier change, and the tools you will be able to connect next.</p>
      </header>

      <section aria-labelledby="apex-h">
        <Suspense fallback={<><header className="cn-head"><h2 id="apex-h">Apex systems</h2></header><div className="cn-list">{apexSystems.map(s => <div key={s.system} className="cn-sys sk-block" style={{ height: 92 }} />)}</div></>}>
          <ApexSystems />
        </Suspense>
      </section>

      <section aria-labelledby="tools-h">
        <header className="cn-head">
          <h2 id="tools-h">Your tools</h2>
          <span className="cn-tag">Phase 2</span>
          <p className="cn-sub">Through Vercel Connect: IT approves each tool, you connect your own account, and the app only gets short-lived tokens.</p>
        </header>
        <ul className="cn-tools">
          {tools.map(t => <li key={t.name} className="cn-tool">
            <span className={`cn-logo is-${t.id}`} aria-hidden="true">{t.mark}</span>
            <span className="cn-tool-text"><strong>{t.name}</strong><small>{t.does}</small></span>
            {t.connected ? <span className="cn-status">Connected</span> : <span className="cn-soon">Coming</span>}
          </li>)}
        </ul>
      </section>
    </main>
  </>;
}

async function ApexSystems() {
  await requireUser();
  // A live check each time the page opens, so "Connected" means connected now, not "worked last time".
  const [activity, live] = await Promise.all([systemsActivity(), checkConnection()]);
  const checkedAt = new Date().toISOString();
  return <>
    <header className="cn-head">
      <h2 id="apex-h">Apex systems</h2>
      <span className="cn-tag" title="Read-only through Apex's service API. Production: Vercel Secure Compute.">Read-only</span>
      <span className={`cn-live ${live.ok ? "" : "is-down"}`} role="status">
        <i aria-hidden="true" />{live.ok ? `Live check passed in ${live.ms} ms` : "Live check failed"}
        <CheckAgain at={checkedAt} />
      </span>
    </header>
    {!live.ok && <p className="cn-alert" role="alert">Can't connect: {live.reason}. Impact checks stop until this is fixed.</p>}
    <ul className="cn-list">
      {apexSystems.map(s => {
        const a = activity.find(x => x.system === s.system)!;
        const status = !live.ok ? "Not connected" : a.failures ? `${a.failures} failed ${a.failures === 1 ? "lookup" : "lookups"}` : "Connected";
        return <li key={s.system} className="cn-sys">
          <span className={`cn-logo is-${s.tone}`} aria-hidden="true">{s.mark}</span>
          <div className="cn-sys-text">
            <strong>{s.name}{s.name !== s.system && <small>{s.system}</small>}</strong>
            <p>Reads {s.reads.charAt(0).toLowerCase() + s.reads.slice(1)}.</p>
            <dl className="cn-stats">
              {a.lookups === 0 ? <div><dt>Impact checks</dt><dd>No lookups yet</dd></div> : <>
                <div><dt>Lookups</dt><dd>{a.lookups} across {a.cases} {a.cases === 1 ? "case" : "cases"}</dd></div>
                {a.avgMs !== null && <div><dt>Average answer</dt><dd>{a.avgMs} ms</dd></div>}
                {a.lastAt && <div><dt>Last used</dt><dd>{day(a.lastAt)}</dd></div>}
              </>}
            </dl>
          </div>
          <span className={`cn-status ${!live.ok || a.failures ? "is-warn" : ""}`}>{status}</span>
        </li>;
      })}
    </ul>
  </>;
}
