import Link from "next/link";

// One calm page for "not found" and "something went wrong": what happened, and where to go next.
export function StatusPage({ title, body, children, reference }: { title: string; body: string; children?: React.ReactNode; reference?: string }) {
  return <main className="page status-page">
    <div className="status-card" role="alert">
      <h1>{title}</h1>
      <p>{body}</p>
      <div className="status-actions">
        {children}
        <Link href="/cases" className="btn btn-secondary">Back to Supplier changes</Link>
      </div>
      {reference && <small>Reference for support: <code>{reference}</code></small>}
    </div>
  </main>;
}
