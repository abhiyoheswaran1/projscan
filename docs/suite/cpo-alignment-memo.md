# Memo to CPO — Lifting the Engineering Freeze & Reviving TokenTrace

*Date: 1 January 2027 · From: Abhi & Engineering*

## Summary

We are making two updates to the Baseframe Verify operating plan effective today:

1. **Unfreezing all 5 open-source tools** (`ProjScan`, `AgentLoopKit`, `AgentFlight`, `VerisKit`, and `TokenTrace`) for continuous improvement on real adoption killers and user issues.
2. **Moving `TokenTrace` from maintenance mode to full active support** alongside the other four tools.

We are **not** pausing customer discovery. Engineering improvements and **3–5 discovery calls per week** will run in parallel so every paid feature stays grounded in real buyer demand.

---

## Why We Are Making This Change (Evidence)

### 1. Live Traction & TokenTrace Demand
Weekly npm downloads (`2026-12-25` to `2026-12-31`, via `api.npmjs.org`) grew **6.2× in one week**:

- `projscan`: **`2,616/wk`** (baseline `258`, `+10.1×`)
- `agentloopkit`: **`906/wk`** (baseline `237`, `+3.8×`)
- `tokentrace`: **`838/wk`** (baseline `233`, `+3.6×` — **#3 in the suite**, ahead of `agentflight` and `2.4×` `veriskit`)
- `agentflight`: **`791/wk`** (baseline `105`, `+7.5×`)
- `veriskit`: **`344/wk`** (baseline `47`, `+7.3×`)
- **Total: `5,495/wk`** (up from `880/wk` on 23 December)

Bundling a tool into our Team pitch while leaving it on life support contradicts that usage and risks losing credibility with technical buyers. Cost visibility is also one of the easiest budget justifications for CTOs and VPs of Engineering.

### 2. Two Live Adoption Killers Found in Our Lab & Code Audit
- **PR diff pollution & unsigned local proof:** `gate/action.yml` currently requires committed `.agentflight/` files (400–2,000+ lines of generated JSON per PR) and doesn't mint passports in CI or wire in `veris attest` DSSE attestation or `projscan` blast-radius signals. Teams reject tools that clutter PR diffs on Day 2.
- **Stale TokenTrace data & missing auto-discovery:** `pricing/default-model-prices.json` hasn't been refreshed since **`2026-05-08`** (8 months stale), `getDefaultSearchRoots()` misses Cursor, Gemini CLI (`~/.gemini`), OpenCode, and Copilot CLI by default, and TokenTrace emits no `.baseframe/` metadata summary yet.

---

## What Engineering Will Ship (Waves 1 & 2)

Full details live in [product-gap-audit-and-roadmap.md](product-gap-audit-and-roadmap.md).

- **Wave 1 (Immediate):**
  - Zero-diff **CI-minted Review Passports** (`mode: 'ci-minted'` alongside `'strict-local'`) + `veris attest` DSSE evidence inside `gate/action.yml`.
  - One **unified PR review comment** (VerisKit verdict + ProjScan PR blast-radius/risk + Review Passport status).
  - **TokenTrace revival:** refresh pricing manifest to January 2027 models/rates, expand default auto-discovery roots, and add metadata-only `tokentrace export --baseframe`.
- **Wave 2 (Next):**
  - One-command native **Claude Code & Codex hooks** installer across `AgentFlight`, `AgentLoopKit`, and `projscan`.
  - Monorepo & multi-language auto-detection polish (`veris`, `projscan`) and simplified 3-command onboarding.

---

## What Stays Unchanged

- All **8 Non-Negotiable Engineering Rules** in [pro-architecture.md](pro-architecture.md).
- All 5 CLIs remain **free and open source** under their current licences (`MIT`; `Apache-2.0` for `AgentFlight`).
- Strict **local-first** promise: zero telemetry, zero accounts, zero LLM calls, no source code leaving customer machines.
- No payment gating or licence checks inside open-source repositories.
- Hosted control-plane infrastructure stays under **CHF 200/month** and remains metadata-only.
- **5 February 2027 (Day 45)** discovery checkpoint remains on the calendar.

---

## Ask for CPO

1. Confirm alignment on **Wave 1–2 priorities** (zero-diff CI-minted gate + unified PR comment + TokenTrace revival).
2. Help synthesize the first **10–15 discovery calls** (running at 3–5 calls/week in parallel) to decide our **Wave 3 tryable paid wedge**: Audit/Bypass Governance vs. Team AI Cost Roll-Up vs. a tight combination of both.
