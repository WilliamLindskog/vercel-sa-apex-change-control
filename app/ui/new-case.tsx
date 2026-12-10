"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { blocked, changeTypeLabel, changeTypes, sampleLetter, type CaseDraft, type Check, type SapMaterial } from "@/lib/letter";

type Read = { draft: CaseDraft; checks: Check[]; materials: SapMaterial[]; by: "ai" | "manual"; reason?: string };

async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!response) throw new Error("No connection just now. Try again in a moment.");
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? "That didn't work. Try again.");
  return result as T;
}

// Two steps on one page: paste the letter; then check the fields beside the letter and create the case.
export function NewCase() {
  const router = useRouter();
  const [letter, setLetter] = useState("");
  const [read, setRead] = useState<Read | null>(null);
  const [draft, setDraft] = useState<CaseDraft | null>(null);
  const [checks, setChecks] = useState<Check[]>([]);
  const [busy, setBusy] = useState<"read" | "create" | null>(null);
  const [error, setError] = useState("");

  async function readLetter() {
    setBusy("read"); setError("");
    try {
      const result = await post<Read>("/api/letters", { action: "read", letter });
      setRead(result); setDraft(result.draft); setChecks(result.checks);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(null); }
  }

  // After an edit, check again against SAP and the open cases (a moment after the person stops typing).
  const first = useRef(true);
  useEffect(() => {
    if (!draft) return;
    if (first.current) { first.current = false; return; }
    const timer = setTimeout(() => {
      post<{ checks: Check[] }>("/api/letters", { action: "check", letter, draft }).then(r => setChecks(r.checks)).catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [draft, letter]);

  async function create() {
    if (!draft) return;
    setBusy("create"); setError("");
    try {
      const { caseId } = await post<{ caseId: string }>("/api/cases", { letter, draft });
      router.push(`/cases/${caseId}`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); setBusy(null); }
  }

  if (!read || !draft) return <section className="nc-paste">
    <p className="nc-note">Paste the supplier's change letter. The AI reads the material, the change and the date; you check them against SAP before the case is created.</p>
    <label htmlFor="letter" className="visually-hidden">Supplier letter</label>
    <textarea id="letter" rows={14} value={letter} onChange={event => setLetter(event.target.value)} placeholder="Paste the letter or email here" />
    <div className="nc-actions">
      <button className="btn btn-primary" onClick={readLetter} disabled={busy !== null || letter.trim().length < 40}>{busy ? "Reading…" : "Read the letter"}</button>
      <button className="btn btn-secondary" onClick={() => setLetter(sampleLetter)} disabled={busy !== null}>Use a sample letter</button>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;

  const set = (part: Partial<CaseDraft>) => setDraft({ ...draft, ...part });
  const stop = blocked(checks) || !draft.becomes.trim() || !draft.change.trim();

  return <div className="nc-review">
    <section className="nc-letter" aria-label="The letter">
      <h2>The letter</h2>
      <pre>{letter}</pre>
    </section>

    <section className="nc-form" aria-labelledby="fields-h">
      <h2 id="fields-h">The case</h2>
      <p className="nc-note">{read.by === "ai" ? "Read by AI from the letter. Check each field; SAP has the final say on the material and its products." : read.reason}</p>

      <label><span>Raw material (SAP)</span>
        <select value={draft.material} onChange={event => set({ material: event.target.value })}>
          <option value="">Pick the material…</option>
          {read.materials.map(m => <option key={m.material} value={m.material}>{m.name} ({m.material})</option>)}
        </select>
      </label>
      <label><span>Supplier, as the letter says</span><input value={draft.supplier} onChange={event => set({ supplier: event.target.value })} /></label>
      <div className="nc-pair">
        <label><span>Kind of change</span>
          <select value={draft.changeType} onChange={event => set({ changeType: event.target.value as CaseDraft["changeType"] })}>
            {changeTypes.map(t => <option key={t} value={t}>{changeTypeLabel[t]}</option>)}
          </select>
        </label>
        <label><span>Takes effect</span><input type="date" value={draft.deadline} onChange={event => set({ deadline: event.target.value })} /></label>
      </div>
      <label><span>It becomes</span><input value={draft.becomes} maxLength={120} onChange={event => set({ becomes: event.target.value })} placeholder="New grade, site or pack" /></label>
      <label><span>What changes</span><textarea rows={2} value={draft.change} maxLength={600} onChange={event => set({ change: event.target.value })} /></label>
      <label><span>What the supplier says about quality</span><textarea rows={3} value={draft.statement} maxLength={1200} onChange={event => set({ statement: event.target.value })} /></label>

      <ul className="nc-checks" aria-label="Checks">
        {checks.map(c => <li key={c.text} className={`is-${c.tone}`}>{c.text}{c.caseId && <> <Link href={`/cases/${c.caseId}`}>Open {c.caseId}</Link></>}</li>)}
      </ul>

      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="nc-actions">
        <button className="btn btn-primary" onClick={create} disabled={busy !== null || stop}>{busy === "create" ? "Creating…" : "Create case"}</button>
        <button className="btn btn-secondary" onClick={() => { setRead(null); setDraft(null); setChecks([]); first.current = true; }} disabled={busy !== null}>Start over</button>
      </div>
    </section>
  </div>;
}
