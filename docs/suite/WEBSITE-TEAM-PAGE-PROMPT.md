# Baseframe Labs Website — Team Page Prompt (Task 5)

Pass the prompt block below to the Claude agent working in the `baseframelabs.com` site repository.

Before merging and deploying the resulting pull request, replace the two placeholder URLs:
- `REPLACE_WITH_STRIPE_PAYMENT_LINK` — your Stripe payment link for USD 149/month
- `REPLACE_WITH_BOOKING_LINK` — your public 15–30 min call booking link

```text
Build the Baseframe Verify Team page at `/team` (`https://www.baseframelabs.com/team`) in this repository as a pull request.

## Scope & Guardrails
- Follow this site's existing page layout, typography, spacing, components, and styling conventions.
- Touch ONLY the new `/team` page and subtle links pointing to `/team` (e.g., top navigation / footer / "Using this at work?" callout on the Baseframe Labs app pages). Do NOT redesign unrelated pages or modify changelogs.
- Do NOT mention anything automotive, Nightmark, or Swiss Auto Data.
- Make NO claims the product cannot back. Clearly separate what exists today from what is being built with design partners.
- Never hardcode secrets or API keys. Keep both outbound links configurable or cleanly wired as constants so Abhi can verify them before deploy.
- Do NOT merge to the default branch or deploy. Open a pull request after verifying the build passes cleanly.

## Page Content Specification

### 1. Hero
- Eyebrow / Suite working name: `Baseframe Verify · Team`
- Headline: `No AI-written code merges without proof.`
- Subheadline: `Built for engineering teams of 10 to 200 developers shipping with Claude Code, Codex, Cursor, or similar coding agents. Keep every CLI local-first and free; add org-wide enforcement, audit history, and hands-on setup with Team.`
- Primary CTA button: `Book a 20-minute setup call` -> `REPLACE_WITH_BOOKING_LINK`
- Secondary CTA button: `Lock a Design-Partner Spot — $149/mo` -> `REPLACE_WITH_STRIPE_PAYMENT_LINK`

### 2. Free vs. Team Comparison Table
Show a clean two-column comparison (`Free Suite` vs. `Team Plan`):

| Capability | Free Suite | Team Plan ($149/mo) |
| --- | --- | --- |
| All five local-first CLIs (ProjScan, AgentLoopKit, AgentFlight, VerisKit, TokenTrace) | Included | Included |
| Basic single-repository merge-gate GitHub Action (`veris verify --github` + `agentflight guard --once`) | Included | Included |
| Hands-on setup across your repositories + direct support from the founder | — | Available today |
| Locked design-partner pricing for 12 months (first 10 teams) | — | Available today |
| One shared readiness policy enforced across every repository (cannot be weakened locally) | — | Planned with design partners |
| Hosted Review Passport audit history with CSV/JSON export (metadata only — never source code) | — | Planned with design partners |
| Cross-repository view of verdicts and token cost | — | Planned with design partners |

### 3. Honest Status: Available Today vs. Built With Design Partners
Include a dedicated, plain-English section so buyers and security reviewers know exactly what ships right now:

**Available today:**
- All five free open-source CLIs stay free under their current licences (MIT / Apache-2.0) with no telemetry, no account, no LLM calls, and no source code leaving developer machines.
- Shared `.baseframe/` JSON contracts and the free single-repository merge-gate GitHub Action (`abhiyoheswaran1/projscan/gate@main`) that fails pull requests when verification or proof is missing and uploads the Review Passport artifact.
- For Team design partners today: direct hands-on rollout across your repositories by Abhi Yoheswaran, priority bug fixes, direct support, first say on the hosted roadmap, and a 12-month price lock at USD 149/month.

**Planned & built with design partners (starts once 2 teams commit):**
1. **Per-team ingest token & metadata-only Review Passport history** — stores paths, commands, statuses, counts, timestamps, and hashes only; rejects any payload containing source file contents; exports to CSV and JSON.
2. **Central shared readiness policy** — fetched by the merge-gate Action across all team repositories so individual repos cannot weaken proof gates.
3. **Cross-repository verdict & token-cost overview** — unified view of pass/fail/partial verdicts, proof gaps, and local token spend.

### 4. Security & Privacy Promise
- Free tools stay 100% local-first: no telemetry, no cloud account, no LLM calls, and no source code uploaded.
- Planned hosted audit history stores **passport metadata only** (file paths, commands, exit codes, statuses, counts, timestamps, and SHA-256 hashes). It never stores or accepts source file contents.

### 5. Pricing & Design-Partner Terms
- **Team Plan:** **USD 149 / month per team** (up to 15 developers).
- **Design-Partner Guarantee:** The first 10 teams lock USD 149/month for 12 months and directly shape the hosted Team features.
- Repeat both CTAs cleanly:
  - `Start as a Design Partner ($149/mo)` -> `REPLACE_WITH_STRIPE_PAYMENT_LINK`
  - `Book a Call` -> `REPLACE_WITH_BOOKING_LINK`
- Add a clear note in the PR description highlighting the two placeholder URLs (`REPLACE_WITH_STRIPE_PAYMENT_LINK`, `REPLACE_WITH_BOOKING_LINK`) for Abhi to fill in before merging.

## Acceptance Criteria
1. `/team` renders cleanly on desktop and mobile using the site's existing design system.
2. Page explicitly states the outcome ("No AI-written code merges without proof"), price (USD 149/month, up to 15 developers), design-partner 12-month lock (first 10 teams), what exists today vs. what is planned with design partners, and the metadata-only security guarantee.
3. Both CTA links (`REPLACE_WITH_STRIPE_PAYMENT_LINK` and `REPLACE_WITH_BOOKING_LINK`) are wired cleanly with `rel="noopener noreferrer"` where appropriate.
4. Links to `/team` are added cleanly from the site navigation / relevant Baseframe app pages ("Using this at work?").
5. `npm run build` / typecheck / lint pass with zero errors in the pull request.
```
