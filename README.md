# Apex Change Control

**Every supplier change, checked against every product it touches, and signed off by the right people.**

A supplier-change workspace for Apex Additives, a specialty-additives maker. Built on Vercel.

When a supplier changes or discontinues a raw material (an ingredient Apex buys), Apex must find every final product (what Apex sells) that contains it, decide what testing each needs, and notify customers on time. Today that takes 1 to 3 weeks of SAP exports, Veeva look-ups, spreadsheets and email. This workspace reads across those systems, has AI draft an impact check with a citation for every finding, and holds the case while three assessments are signed off in order: technical (lab), quality (production trial and QC) and regulatory.

- **Live app:** https://vercel-sa-take-home-build.vercel.app (Sign in → pick a person; start with Peter)
- **Solution brief (customer-facing):** https://vercel-sa-take-home-build.vercel.app/brief
- **Customer slide deck:** https://vercel-sa-take-home-build.vercel.app/apex-pilot.pdf
- **Mock of Apex's systems:** https://apex-systems-mock.vercel.app/health

> **Demo environment.** Apex is a fictional company and every case, product and person is made up. Sign-in is a role switcher, and the demo scenario stands in for Apex's real systems.

## For reviewers

1. **Sign in:** open the live app, click Sign in and pick a person. There are no passwords. Peter Hansen is a good start: he leads a change from supplier notice to sent plan.
2. **Start fresh:** when a case has no actions left, sign out (account menu, lower left), click **Reset demo** at the bottom of the sign-in page and enter the code **`apex-9c732b`**.
3. **What a reset does:** all 11 cases go back to their start, for everyone using the demo. Each case keeps its history, with a marked "Demo reset" line.

The reset code is shared here on purpose: this is a demo with made-up data, and the code only stops a stray click from resetting every case.

## How a case moves

1. **Supplier notice.** A supplier announces a change to a raw material, with a date when the old one ends.
2. **Impact check.** The workspace reads Apex's systems (SAP, Veeva, regulatory rules) and lists every final product affected, each finding with the record behind it.
3. **Sign-off.** Lab (technical), then Quality, then Regulatory each confirm their part, in that order. Nothing moves on while a record is missing.
4. **Plan sent.** The Product Manager sends the plan to Purchasing and Customer Service, in time for each market's notice period.

AI drafts; people decide. Every step is recorded in the case history, with the user ID of whoever acted, and a reset adds a marked line instead of wiping it.

## Demo accounts

| Account | Role | Does |
| --- | --- | --- |
| Peter Hansen | Product Manager, Coatings | Leads the change: runs the impact check, sends the plan |
| Paula Romero | Product Manager, Plastics & Inks | Same, for Plastics and Inks |
| Lisa Chen | Lab Manager | Technical assessment: lab-scale performance tests (all lines) |
| Quinn Patel | Production & QC, Coatings plant | Quality assessment: production trial and QC tests |
| Quentin Lee | Production & QC, Plastics & Inks plant | Quality assessment: production trial and QC tests |
| Rachel Moreau | Regulatory Expert, US & EU | Regulatory assessment: compliance and customer notices (all lines) |

Names start with the letter of the role (Peter and Paula are Product Managers, Lisa runs the Lab, Quinn and Quentin do Quality, Rachel does Regulatory), so a person is never confused with a product.

### Sign-in: demo and production

- **Demo:** a role switcher with no passwords, so reviewers can try every role. The session cookie is signed (HMAC, `SESSION_SECRET`), so it can't be edited to become someone else.
- **Production:** [Vercel Passport](https://vercel.com/docs/passport) (Enterprise) puts Apex's own login, such as Okta or Microsoft Entra, in front of every deployment, previews included. The app reads who is signed in with `getIdentity()` from `@vercel/passport`, maps directory groups to roles, and ties every sign-off to that person. The change stays inside `lib/session.ts` and `proxy.ts`; the demo role switcher (`app/actions.ts`) goes away.

## What's in it

- **Supplier changes (board and calendar):** every case by stage, with whose turn it is. The board is drag-to-advance where the case rules allow it, and the calendar runs from notice to end of supply. Every case is live: 11 supplier changes across Coatings, Plastics and Inks, each its own durable workflow with its own Product Manager and reviewers. Cases that start part-way replay their earlier steps through the same rules. Columns holding cases that wait on you say so under their title.
- **Case page:** six stages (notice, impact check, technical, quality and regulatory assessments, plan sent), one Impact check card (each final product, its status, the notice period and the records behind it), then whose turn it is, with quick Ask Mango actions when the case waits on someone else.
- **Products:** the registry of every final product by product line, read from SAP's product master and cached (`"use cache"`, tag `products`). Each row shows its markets, raw materials and any supplier-change case that touches it.
- **Analytics:** simple charts of the same live cases: open cases by stage and product line, days until each change, cases decided per month, problems caught before sign-off, and AI spend.
- **Connections:** Apex's systems with a live connection check and activity from real lookups (lookups, response time, last read), and the tools people will connect in phase 2 through Vercel Connect. Every impact check starts with the same connection check: if the address isn't Apex's systems or the token is refused, the check stops and says why, and a wrong address can never come out as a "record missing" finding.
- **Mango:** the team assistant, a small monkey in the lower right, that reads the same board and analytics data. It prioritises your day, drafts check-ins and drafts reports. It only drafts; people send. Each draft offers Send in Slack, which explains that Slack comes in phase 2 (Vercel Connect) until it is connected.
- **Proactive Mango:** Mango also acts without being asked, inside the app. Each case's workflow sleeps until its customer-notice reminders (14 and 3 days before, the day itself, the day after) and wakes on its own to add a marked "Mango" line to the case history; a reminder is never repeated. Mango's button shows how many things need you, and its panel opens on "Needs you today": your next steps, plus cases you lead that need a nudge (notice close, blocked, or no change for 5 days). The list is worked out from the board, with no model, so it costs nothing and can't invent urgency. A weekday 07:00 UTC Cron Job works out everyone's briefing (phase 2 sends it to Slack or Teams). Mango reminds; people decide.
- **Demo scenario:** one setting in the top bar of every page that stands in for the state of Apex's systems (all normal, EU record missing, quality system down). Every impact check run after you change it uses it; a case shows when its result came from a different scenario. Every case responds to every scenario: each has an EU product, and a case whose plan is already sent can be reopened ("Reopen and check again"), which withdraws the plan and clears the sign-offs so everyone confirms again.
- **Landing and news:** a public front page with news articles (`/news/...`), the sign-in menu, and a **Reset demo** link in the footer that puts every case back at its start. The code is in [For reviewers](#for-reviewers); the app reads it from `DEMO_RESET_CODE`, so the two must match if it changes.

## Architecture

```
 Apex (stays where it is)                   Vercel
 ┌──────────────────────────┐   read-only   ┌───────────────────────────────────────────────┐
 │ SAP S/4HANA  where-used  │◄──── API ─────│ Next.js workspace (Fluid Compute)             │
 │ Veeva QMS    qualif.     │  bearer token │  ├─ Workflow: one durable run per case        │
 │ Regulatory   notice rules│               │  │   └─ WorkflowAgent assessment (AI SDK)     │
 └──────────────────────────┘               │  ├─ Mango chat (AI SDK, tool calling)         │
  demo: apex-systems/ deployed as its own   │  └─ AI Gateway: fallback, cost, budget (OIDC) │
  Vercel project; prod: Secure Compute      └───────────────────────────────────────────────┘
```

- **The boundary** (`lib/apex-systems.ts`): each system speaks its own dialect (SAP OData, Veeva, a REST rules service) and is parsed with Zod at the edge. Every record read becomes a citable source. The mock in `apex-systems/` is a separate Vercel project protected by a token.
- **The case is a workflow** (`workflows/supplier-change-case.ts`): one run per case, waiting days for people through a hook keyed on the case ID. Sign-off rules (`lib/case-rules.ts`: technical, then quality, then regulatory; nothing sent while a record is missing) are enforced in the run and covered by tests. It survives crashes and deploys because its state is the workflow's event history, not server memory.
- **The impact check is durable step by step** (`workflows/assessment.ts`, called "assessment" in code): every system lookup and every model call is its own step, so a crash resumes after the last completed call without paying for the model twice. A final policy step re-reads the records and corrects the model where it's wrong.
- **AI Gateway** (`lib/assessment.ts`): `openai/gpt-5.4-nano` first, falling back to Gemini Flash and Claude Haiku. The served model and cost are recorded per run. Auth is the deployment's OIDC token, so there's no API key in the app.

## Rendering and caching

Cache Components is on (`next.config.ts`), with Partial Prefetching.

| What | How it renders | Why |
| --- | --- | --- |
| Solution brief | Prerendered content with a streamed account control | The solution is public and the header reads the session |
| Sign-in landing | Static shell; only the menu reads the URL | Fast first impression |
| Workspace frame (sidebar) | Static shell; account menu and Mango stream in | Who you are is a request-time cookie |
| Case index, analytics history, product registry | `"use cache"`, tagged `cases` / `analytics` / `products`, `cacheLife("hours")` | Shared reference data that changes rarely |
| Live case pages | Request time (`connection()`), streamed behind `<Suspense>` | Workflow state changes on its own schedule; a sign-off must never be stale |

- **Sign-in gate:** `proxy.ts`, before any page renders. That is what lets the pages keep a static shell.
- **Invalidation:** `POST /api/revalidate` with a shared secret calls `revalidateTag(tag, "max")`. In production, Apex's systems would call it when a case is decided or the case index changes.

## Vercel features used

| Feature | Why | Trade-off accepted |
| --- | --- | --- |
| Next.js on Fluid Compute | Mostly waiting on AI and Apex's systems; billed for active CPU. Pinned with the region in `vercel.ts` | Long work moves into the workflow; the page shows live progress |
| Cache Components | Static shell, streamed live data, tagged cache for reference data | The live case is deliberately never cached |
| Workflows | Cases wait days for people; durable, auditable, enforces sign-off | Open runs keep the code they started on |
| AI SDK + AI Gateway | One API for any model, automatic fallback, cost per run, hard budget | The model is checked by a policy step, never trusted alone |
| Workflow `sleep` | Mango's deadline watch: a case sleeps until its next customer-notice reminder, free while it waits | A reminder lands in the case history; it does not message anyone until phase 2 |
| Cron Jobs | Mango's weekday morning round over every case (`/api/cron/briefing`, schedule in `vercel.ts`) | Needs `CRON_SECRET`; refuses calls without it |
| Runtime Cache | Mango's per-person hourly limit, shared across instances | No atomic increment: a best-effort guard; the Gateway budget is the hard cap |
| Git deploys + Rolling Releases | A preview link per change; production rolls out 10% → 50% → 100% with manual approval | Needs the Git-connected path, set up mid-project |
| Secure Compute (production only) | Private link into Apex's network | Mocked in the demo |
| Vercel Connect (phase 2) | IT-approved connectors; each person connects their own Outlook, Teams or Salesforce; the app gets short-lived tokens via OIDC, no stored secrets | Not built: each tool needs a consent step per person |

## Spend guards

- AI Gateway budget: $5/month on the project (hard cap).
- Impact check: 20 AI runs per case per day, 8 model calls and 2,000 output tokens per call. After that, the policy rules answer alone and say so.
- Mango: 30 questions per person per hour, 12 turns of history, 900 output tokens, 25-second timeout.

## How the AI was checked

- `npm test`: Policy tests run the mock in-process and check every scenario, every kind of change (formulation, site, packaging) and every correction, without a model.
- `npm run eval`: real assessments across three scenarios (normal, missing EU qualification, quality system down), checked against hand-written answers. Latest results are in `evals/results/latest.json`: the number of runs matching all expected dispositions, raw model label accuracy, and occurrences of citation IDs absent from retrieved records. The gate requires every run to use the model and match the expected dispositions. Citation relevance and free-text rationale require separate review. On pull requests that touch the assessment, the record lookups or the evals, GitHub Actions runs the same gate (`npm run eval:ci`, 2 runs per scenario, about $0.01) using the `AI_GATEWAY_API_KEY` repository secret.
- Every pull request and every push to main also runs the type check and the unit tests in GitHub Actions (`.github/workflows/checks.yml`, no secrets needed).

## Release and rollback

Every change gets a preview link from its branch. Merging to `main` builds production, which rolls out through Rolling Releases: 10%, then 50%, then 100%, each step approved by hand (`vercel rolling-release approve`).

Rehearsed on 14 Nov 2026:

- `vercel rollback <previous deployment>` put the previous version on production in about 3 seconds, for all traffic, with no canary.
- The live case's workflow run kept the same run ID and state through the rollback and the return. Runs live in Workflows, not in a deployment.
- `vercel promote <new deployment>` brings the new version back, but with Rolling Releases on it starts again at 10%: going forward is gradual, going back is instant.
- A new rollout can't start while one is active; finish it (`complete`) or abort it first.

## Run locally

```bash
npm ci   # Node 22.13 or newer
node apex-systems/dev.js   # mock of Apex's systems on :4100
```

```bash
vercel env pull .env.development.local   # AI Gateway OIDC token
npm run dev
```

Without `APEX_SYSTEMS_URL` and `APEX_SYSTEMS_TOKEN`, local runs use the mock on `localhost:4100`. A deployed environment refuses to start without them.

## Known limits

- The mock stands in for SAP, Veeva and the regulatory service; real integration needs Apex's API gateway and Secure Compute.
- The analytics history (Jan to Oct) is example data, labelled as such. Cases loaded part-way replay their impact check with the policy rules, not the model.
- Demo sign-in has no passwords (production path above).
- EU data rules need function regions and provider routing set before production.
