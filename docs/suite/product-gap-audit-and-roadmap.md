# Baseframe Verify — 5-Product Gap Audit & Unfrozen Roadmap (Q1 2027)

*Date: 1 January 2027 · Status: Active (supersedes the 25 December 2026 engineering freeze)*

## 1. Executive Summary & Live Traction

On 1 January 2027, we lifted the engineering freeze across all five Baseframe Labs tools and restored **TokenTrace** from maintenance mode to **full active support**.

Two facts forced this decision:
1. **Organic demand is accelerating.** Live npm weekly downloads (`2026-12-25` to `2026-12-31`, `api.npmjs.org`) jumped **6.2× in one week** — from `880/wk` (baseline, 23 Dec) to **`5,495/wk`**. TokenTrace sits at **#3 in the suite (`838/wk`)**, ahead of AgentFlight and `2.4×` VerisKit. Shipping a commercial suite while neglecting one of its strongest adopted pillars erodes buyer trust.
2. **Real adoption killers remain in the live tools.** Even where the problem is real, businesses will not pay for workflows that pollute PR diffs with hundreds to thousands of lines of generated JSON, rely on local-committed unsigned proof, or ship stale pricing tables.

| Package | Repo | Current Version | Baseline (2026-12-23) | Weekly Downloads (2026-12-25–31) | Growth | Status |
| --- | --- | --- | ---: | ---: | ---: | --- |
| `projscan` | `projscan` | `5.3.0` | `258` | **`2,616`** | `+10.1×` | Active (full support) |
| `agentloopkit` | `AgentLoopKit` | `1.2.4` | `237` | **`906`** | `+3.8×` | Active (full support) |
| `tokentrace` | `tokentrace` | `0.21.6` | `233` | **`838`** | `+3.6×` | **Active (restored from maintenance)** |
| `agentflight` | `AgentFlight` | `0.16.6` | `105` | **`791`** | `+7.5×` | Active (full support) |
| `veriskit` | `veris` | `0.8.3` | `47` | **`344`** | `+7.3×` | Active (full support) |
| **Total** | **5 repos** | — | **`880`** | **`5,495`** | **`+6.2×`** | **All 5 active** |

**Operating model:** Product improvement and customer discovery now run **in parallel** — fixing the highest-friction adoption killers while running **3–5 discovery calls per week** with engineering leads to validate which paid pillar pulls strongest.

---

## 2. Code-Verified Product-Gap Audit (All 5 Repos)

### A. `projscan` (`v5.3.0`) & `gate/action.yml`
- **Hard requirement for committed `.agentflight/` files:** `gate/action.yml` blocks any PR when `.agentflight/reports/*-review-passport.{json,md}` (or fallback paths) are missing, preventing 2-minute drop-in CI adoption and forcing **400–2,000+ lines of generated JSON** into every PR diff.
- **ProjScan signals missing from the gate:** `gate/action.yml` runs VerisKit and AgentFlight, but does not invoke `projscan` (`impact`, `pr-diff`, `review-gate`), so PR reviewers miss blast-radius and risk context.
- **CLI surface sprawl:** `projscan/src/cli/commands/` contains 60+ command files, making first-run discovery noisy for new teams.
- **Git-only hook installer:** `src/cli/commands/installHook.ts` only writes `.git/hooks/pre-commit`; it does not install native Claude Code or Codex hooks.

### B. `AgentFlight` (`v0.16.6`)
- **No zero-diff CI-minted passport mode:** Passports must be generated locally and committed by the PR author. There is no `agentflight ci-passport` / `guard --ci` mode that mints a tamper-resistant Review Passport directly inside CI from git diff + VerisKit + ProjScan evidence without touching `git diff`.
- **No native agent hook installer:** Teams must rely on manual commands or copy-pasted `CLAUDE.md` / `AGENTS.md` prompt snippets instead of deterministic `.claude/settings.json` / Codex / Cursor hooks.

### C. `VerisKit` (`v0.8.3`)
- **DSSE attestation exists, unused by the gate:** `veris` already ships cryptographic DSSE attestation (`src/cli/commands/attest.ts`, `src/evidence/dsse.ts`), yet `gate/action.yml` neither runs `veris attest` nor surfaces attestation status on PRs.
- **Split PR feedback:** `veris verify --github` posts a VerisKit-only PR comment while `gate/action.yml` writes a separate GitHub Actions job summary — instead of one unified Baseframe PR review comment.
- **Fresh-repo `partial` friction:** Auto-detection covers Node, Go (`src/config/detect-go.ts`), and Python (`src/config/detect-python.ts`), but monorepos (`pnpm` / Turborepo / Nx) and additional stacks (Rust, Java, Ruby) need smoother detection to avoid surprising `partial` (exit `2`) blocks on first install.

### D. `AgentLoopKit` (`v1.2.4`)
- **Instruction-file-only agent setup:** `src/core/agent-installation.ts` (`install-agent`) writes Markdown instruction files (`.agentloop/agents/*.md`, `AGENTS.md`) rather than wiring native Claude Code hooks or MCP server configs automatically.
- **High ceremony for everyday changes:** Requiring explicit `create-task --allow ...` scope declarations works well for regulated missions, but creates friction on small bug fixes. Needs lightweight branch/PR auto-scoping and a clean `.baseframe/cost-summary.json` bridge with TokenTrace.

### E. `TokenTrace` (`v0.21.6`) — Restored to Full Active Support
- **Stale bundled pricing manifest:** `pricing/default-model-prices.json` has `checkedAt: "2026-05-08"` (8 months old), pushing newer models into the unknown-cost repair queue.
- **Incomplete default auto-discovery:** `getDefaultSearchRoots()` in `src/ingestion/discovery.ts` only scans `.claude`, `.codex`, `.openai`, and `.ai` (plus custom folders). It does not auto-discover Cursor, Gemini CLI (`~/.gemini`), OpenCode, or GitHub Copilot CLI by default, even though parser adapters (such as `cursor-chat.ts`) already exist.
- **No `.baseframe/` integration:** TokenTrace emits zero metadata-only summary artifacts under `.baseframe/`, so per-branch / per-PR AI coding spend cannot yet appear alongside verification verdicts or Review Passports.

---

## 3. Unfrozen 5-Product Roadmap (Q1 2027)

### Wave 1 — Highest Adoption Impact: Zero-Diff Gate + TokenTrace Revival
1. **Zero-diff CI-minted Review Passports (`AgentFlight` + `projscan/gate`):**
   - Add `mode: 'ci-minted'` alongside `'strict-local'` in `gate/action.yml` so teams can drop in one workflow with zero committed JSON files in `git diff`.
   - Wire `veris attest` DSSE evidence generation inside CI to strengthen tamper-resistance.
2. **Unified PR Review Comment (`projscan/gate` + `veris`):**
   - Consolidate into a single PR comment showing: **VerisKit verdict + ProjScan PR blast-radius/risk + Review Passport / attestation status** (and optional cost summary when available).
3. **TokenTrace Revival (`tokentrace`):**
   - Refresh `pricing/default-model-prices.json` to current January 2027 models and rates.
   - Expand `getDefaultSearchRoots()` to auto-discover Cursor, Gemini CLI (`~/.gemini`), OpenCode, and GitHub Copilot CLI logs locally.
   - Add metadata-only `tokentrace export --baseframe` (strictly token counts, model names, and USD estimate — zero prompts, zero source code).

### Wave 2 — Invisible Local Developer & Agent Experience
1. **One-command native Claude Code & Codex hooks installer** across `AgentFlight`, `AgentLoopKit`, and `projscan` (safely configuring `.claude/settings.json` hooks and MCP config).
2. **Monorepo & multi-language polish** in `veris` and `projscan` (reducing false `partial` exits on `pnpm`/Turborepo/Nx and Rust/Java/Ruby repos).
3. **Simplified onboarding surface:** Highlight 3 core commands in quickstarts and group `projscan --help` output by task without breaking any existing commands or flags.

### Wave 3 — Real Tryable Team Wedge (Guided by Discovery Calls)
- Built directly from what buyers repeatedly ask for in weekly discovery calls — the smallest **real, tryable** paid experience rather than static mockups:
  - **Hosted Audit/Passport History + Bypass Approvals** (bound to `(repo, pr_number, head_commit_sha)`), and/or
  - **Team AI Cost Roll-Up** powered by TokenTrace metadata-only exports.
- Preserves all 8 non-negotiable engineering rules in [pro-architecture.md](pro-architecture.md) (open CLIs stay free, zero telemetry, metadata-only ingest, no gating in open code, CHF 200/month infrastructure cap).

### Wave 4 — Continuous Full-On Support (All 5 Products)
- Weekly model pricing and agent log-format maintenance in `TokenTrace`.
- Rapid triage and fixes for real user issues across all 5 repos.
- Continuous dogfooding through our own slim CI merge gate.

---

## 4. Parallel Customer Discovery Rhythm

Product development never waits behind outreach, and outreach never waits behind a rewrite:
- **Target cadence:** **3–5 discovery calls per week** sourced from [leads.csv](../../leads.csv) and [leads-cold.csv](../../leads-cold.csv).
- **Demo live tools, not slides:** Walk prospects through real repos running `projscan`, `veris`, `agentflight`, `agentloopkit`, and `tokentrace`.
- **Track buyer pull across all 7 discovery questions** in [pro-architecture.md](pro-architecture.md), specifically testing which pillar creates the fastest budget approval:
  1. CI Proof & Audit Readiness
  2. Bypass Governance & Audit Trail
  3. Team AI Coding Cost Analytics (`TokenTrace`)
- **Checkpoint:** Review signal on **5 February 2027** (Day 45) to lock Wave 3 scope against real buyer evidence.
