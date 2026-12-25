# Baseframe Verify — Outreach & Daily Post Drafts (Phase 2)

*All drafts below are templates for Abhi to edit and send/post under his own name. No personal data is stored here, and the agent never contacts anyone.*

## Live Public Links (Verified 2026-12-23)

- **Team page:** https://www.baseframelabs.com/team
- **Book a 20-minute setup call:** https://calendar.google.com/calendar/appointments/schedules/AcZssZ0DXX1fv0LeyLLP0j9w5RRSLRdScy8SkFcndmSLmasBqio_8WAsLU7Fxnj_lIo3-rQEbaujIhxI
- **Lock a design-partner spot (USD 149/mo for first 10 teams, 12-month lock, then USD 299/mo; up to 15 devs):** https://buy.stripe.com/4gM5kx09HbzY2NG4Xx6Zy00
- **Manage subscription (Stripe portal):** https://billing.stripe.com/p/login/4gM5kx09HbzY2NG4Xx6Zy00
- **Live merge-gate demo repo:** https://github.com/abhiyoheswaran1/baseframe-verify-demo ([blocked PR #1](https://github.com/abhiyoheswaran1/baseframe-verify-demo/pull/1) · [passing PR #2](https://github.com/abhiyoheswaran1/baseframe-verify-demo/pull/2))

---

## 1. Personal Message Templates

### A. Existing Tool User / GitHub Stargazer
> Hi [Name] — saw you starred `[projscan / AgentLoopKit]`. Thanks for checking it out.
>
> Quick question: are you using it solo or with a team shipping code with Claude Code / Codex?
>
> I'm putting together a small design-partner group (up to 10 teams) for **Baseframe Verify Team** — enforcing "no AI-written code merges without proof" across repos, starting with our free merge-gate GitHub Action (`abhiyoheswaran1/projscan/gate@v5.2.0`, live demo: https://github.com/abhiyoheswaran1/baseframe-verify-demo) and hands-on rollout.
>
> Would love to hear what's breaking in your PR review flow right now — happy to grab 20 minutes if useful: https://calendar.google.com/calendar/appointments/schedules/AcZssZ0DXX1fv0LeyLLP0j9w5RRSLRdScy8SkFcndmSLmasBqio_8WAsLU7Fxnj_lIo3-rQEbaujIhxI

### B. Engineering Lead / CTO (LinkedIn — posting about reviewing AI-written PRs)
> Hi [Name] — your post on reviewing AI-generated PRs resonated. The pattern I keep seeing on 10–200 person teams using Claude Code/Codex is agents claiming "done, tests pass" while skipping checks, drifting outside scope, or editing files after the last test run.
>
> I built a small open-source local verification suite (**Baseframe Verify**: four verification tools plus TokenTrace) and a free GitHub Action (`abhiyoheswaran1/projscan/gate@v5.2.0`) that blocks PRs unless real verification ran and attaches a metadata-only Review Passport artifact — zero telemetry, no LLM calls, no source leaving your repo. Here is a live blocked vs. passing PR demo: https://github.com/abhiyoheswaran1/baseframe-verify-demo
>
> If you're trying to put guardrails on AI-written PRs across multiple repos, I'd love 20 minutes to show how it works and learn what your team actually needs: https://calendar.google.com/calendar/appointments/schedules/AcZssZ0DXX1fv0LeyLLP0j9w5RRSLRdScy8SkFcndmSLmasBqio_8WAsLU7Fxnj_lIo3-rQEbaujIhxI

---

## 2. Daily Short Posts (Real Verification Failures & Shipped Proof)

*Format: short, concrete, zero hype, grounded in real CLI output and shipped fixes.*

### Post 1 — "Clean working tree" false green in CI pull requests
**Hook:** One subtle way AI-assisted PR gates lie to you in CI.

When a developer or coding agent commits code on a branch and pushes a PR, `git status --porcelain` in CI is **empty** — because the changes are already committed! A guard that only inspects working-tree changes sees 0 modified files, reports `clean_worktree`, and exits `0` — passing the PR even when zero verification ran.

We caught this while building our free merge-gate GitHub Action (`abhiyoheswaran1/projscan/gate@v5.2.0`). In `agentflight@0.16.4`, `agentflight guard --once --base origin/<base_ref>` now diffs the actual PR commit range against recorded proof and blocks the merge unless a fresh Review Passport exists.

Every CLI stays MIT / Apache-2.0 and runs locally. Try the free Action: https://github.com/abhiyoheswaran1/projscan/blob/main/gate/README.md

### Post 2 — "Tests pass" after editing a file post-verification
**Hook:** Why "tests pass" in a PR description isn't proof.

An agent runs `npm test` (green), then makes "one quick cleanup edit" to `src/auth.ts` before opening the PR. Without content-addressed freshness checks, your status summary still shows the earlier green test run.

In `agentloopkit@1.2.1` and `agentflight@0.16.2`, both `status`/`next` and Review Passports compare a local content fingerprint against the last verified tree. Touch one tracked line after `verify` and the gate flips back to stale/blocked until tests re-run.

No cloud account, no LLM calls, no source leaving your machine. Quickstart (under 5 min): https://github.com/abhiyoheswaran1/projscan/blob/main/docs/suite/quickstart.md

### Post 3 — A single-line off-by-one caught by VerisKit + blocked by AgentFlight
**Hook:** Two-layer proof before an AI-written PR merges.

We tested our merge-gate Action on a 1-line agent edit changing `now >= exp` to `now > exp` on a token-expiry helper:
1. `npx veriskit verify --github` ran the project's existing tests, caught the failing boundary assertion, and posted a Check Run + sticky PR comment (`✗ Failed`, exit `1`).
2. `agentflight guard --once --base origin/main` flagged missing session proof and no Review Passport (exit `1`).
3. Once the fix passed and `agentflight finish` generated the Review Passport, the gate turned green and attached the JSON + Markdown passport as a workflow artifact.

If your team ships with Claude Code or Codex and wants this across all your repos, we're taking our first 10 design partners: https://www.baseframelabs.com/team

---

## 3. Discovery Call One-Page Brief Template

Use this structure before every 20-minute prospect call (keep personal notes local or in private notes; tag projscan issues only with anonymized prospect labels if public):

```markdown
# Prospect Brief — <Company / Role>

- **Source / Evidence:** <stargazer / workflow ref / LinkedIn / community>
- **Team size & stack:** <10–200 devs, languages, CI>
- **Coding agents in use:** <Claude Code / Codex / Cursor / Copilot>
- **Pain hypothesis:** <review bottleneck / unproven PRs / compliance audit trail>
- **Live demo plan (5 min):**
  1. Show live blocked PR (#1) vs. passing PR (#2) in https://github.com/abhiyoheswaran1/baseframe-verify-demo (`abhiyoheswaran1/projscan/gate@v5.2.0`)
  2. Show Review Passport metadata (paths, commands, exit codes, hashes — zero source code)
- **Close before the call ends:**
  - Ask for a paid design-partner spot: USD 149/mo per team (up to 15 devs), locked for 12 months (then USD 299/mo standard; Business USD 799/mo up to 50 devs; Enterprise from USD 15,000/yr), includes hands-on multi-repo setup today + first say on hosted audit history, bypass approvals, and shared policy.
  - Share the Stripe checkout link live on the call / follow-up email: https://buy.stripe.com/4gM5kx09HbzY2NG4Xx6Zy00
  - Team page reference: https://www.baseframelabs.com/team
```
