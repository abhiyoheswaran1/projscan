# Baseframe Verify — Commercial Architecture & Engineering Brief

*Version: 1.1 · Status: Updated by Founder & Engineering (1 January 2027 — All 5 Products Unfrozen, TokenTrace Active)*  
*Extends [BASEFRAME_90_DAY_PLAN.md](../../BASEFRAME_90_DAY_PLAN.md). Replaces its Phase 3 feature list and defines the commercial boundaries, licensing, seat model, security controls, and staged build gates.*

---

## 1. Decision & Scope

Baseframe Verify stays on the 90-day plan and sells now. The commercial suite with tiers, hosted control plane, and offline enterprise licensing is the destination, built in stages that each wait for paying customers.

### Core Decisions
- The four verification tools (`ProjScan`, `AgentLoopKit`, `AgentFlight`, `VerisKit`) plus `TokenTrace` stay **free and open source** under their current licences (MIT; Apache-2.0 for `AgentFlight`).
- Paid value lives in a **hosted control plane** for teams (built only after two teams commit to pay). A **private package (`@baseframe/pro`)** for self-hosted enterprise customers comes later (built only on a signed enterprise deal).
- There is **no Individual Pro tier**.
- Pricing uses **team-size bands**. CI runners, bots, and service accounts are **never counted or charged**.
- No licensing or hosted control-plane code is written until the gates in Section 8 are met.

### Active Product Development & Parallel Discovery
Effective **1 January 2027**, the engineering freeze is lifted across all five open-source tools — including **TokenTrace**, which moves from maintenance mode to **full active support**. All five products are actively maintained and improved continuously to eliminate real user and adoption issues (prioritized in [product-gap-audit-and-roadmap.md](product-gap-audit-and-roadmap.md), Waves 1–2), running **in parallel** with **3–5 customer discovery calls per week**. The **Stage 3/4 gates** for the hosted control plane and `@baseframe/pro`, and all eight engineering rules below, remain intact.

---

## 2. Eight Non-Negotiable Engineering Rules

When any task conflicts with these rules, the rule wins and engineering escalates to Abhi.

1. **No gating inside open code.** The MIT and Apache-2.0 repositories contain no licence checks, no payment feature flags, and no disabled paid code paths.
2. **Paid value is something the customer does not have.** Paid features live in hosted state/services or in a private commercial package (`@baseframe/pro`).
3. **Never move a free feature to paid.** Anything released free stays free forever.
4. **Local-first stays true for all free tools.** Zero telemetry (removed from `projscan` in `v5.2.0`), no account, no LLM calls, and no unsolicited network calls — only explicit user-triggered features such as `veris verify --github`.
5. **Source code never leaves the customer.** Hosted services accept strict allowlisted metadata only and reject unknown fields or file contents at the door.
6. **No phone-home licensing.** Self-hosted licence checks run offline using Ed25519 signature verification. No activation server, no machine fingerprinting, no usage reporting from developer machines.
7. **Payment or service problems never block a merge.** An expired licence, lapsed subscription, or unreachable control plane turns off paid extras and leaves the free merge gate working.
8. **The two-hour test.** Before marking any feature paid, ask whether a team could script it around the free CLIs in two hours. If yes, ship it free or do not build it.

---

## 3. System Components & Integration Boundary

| Component | Licence | Runs On | Purpose | Status |
| --- | --- | --- | --- | --- |
| Four verification CLIs (`ProjScan`, `AgentLoopKit`, `AgentFlight`, `VerisKit`) + `TokenTrace` | MIT (Apache-2.0 for `AgentFlight`) | Developer machine & CI | Scan, plan, prove, verify, and inspect local AI cost on one repository | Live |
| Merge-Gate Action (`abhiyoheswaran1/projscan/gate`) | MIT | Customer's GitHub Actions | Fails a PR when verification/proof is missing; uploads metadata-only Review Passport artifact | Live |
| Hosted Control Plane | Proprietary service | Baseframe-run EU/CH infrastructure | Cross-repo history, bypass approvals, cost roll-up, shared policy | Not built — gated on **2 paying teams** |
| Private Package (`@baseframe/pro`) | Commercial | Customer's own infrastructure | Self-hosted control plane unlocked by offline Ed25519 licence file | Not built — gated on **1 signed Enterprise deal** |

### Integration Contract
- The CLIs exchange versioned JSON under `.baseframe/`. Paid components consume this contract without modifying it.
- The open-source Gate Action (`gate/action.yml`) receives only two optional paid inputs when Stage 3 ships: `team-token` (repository/org secret) and `endpoint` (defaults to the Baseframe hosted control plane). Without `team-token`, the Action behaves identically to the free single-repository gate.
- The control plane **never** calls back into a customer's repository or CI runner.
- The upload/stripping step lives in open source (`gate/action.yml`) so any security team can audit the exact metadata payload before sending.

### Scoped CI Token & Two-Call Protocol (Stage 3)
Because the Action needs team policy and bypass state **before** running checks and must ingest proof metadata **after** checks complete, the Action makes **two calls** authenticated with a scoped CI token:

1. **Pre-check `GET`:** Fetch active team policy and check whether a valid bypass exists for the exact `(repo, pr_number, head_commit_sha)` tuple.
2. **Post-check `POST`:** Strip payload client-side to the metadata allowlist and ingest the Review Passport metadata + VerisKit verdict.

**Token scoping & fail-safe rules:**
- The CI token is scoped strictly to **(1) `GET` policy + bypass status for `(repo, pr_number, head_commit_sha)`** and **(2) `POST` metadata ingest**. It can **never** read historical passports, team audit logs, or other repositories' records.
- Tokens are stored hashed server-side, displayed once on creation, revocable, and scoped to one team.
- **Unreachable control plane behavior:** If the control plane is unreachable or returns 5xx/timeout, the Action logs a warning, **normal gate evaluation proceeds unaffected**, and **bypass approvals fail closed** (no bypass is honoured when the control plane cannot be verified).

---

## 4. Free vs. Paid Boundary

### Free Forever
- **ProjScan (MIT):** Repository scans, review gate, MCP server, `init team` starter files, single-repo merge-gate Action (`abhiyoheswaran1/projscan/gate`).
- **AgentLoopKit (MIT):** Task scope, checks, stop rules, loop runs, token receipt per step.
- **AgentFlight (Apache-2.0):** Session guard, verification runs, Review Passport (JSON + Markdown).
- **VerisKit (MIT):** `verified` / `failed` / `partial` verdict, PR comment, Check Run, affected checks, local flaky log, MCP server.
- **TokenTrace (MIT, active full support):** Local cost dashboard by model, project, and session.

### Paid Candidate Verdicts (Two-Hour Test)

| Candidate | Draws On | Verdict | Rationale |
| --- | --- | --- | --- |
| Custom rule packs | ProjScan | **Cut** | Config file any team can write |
| Signed passports | AgentFlight | **Cut** | GitHub artifact attestations already sign artifacts |
| Individual Pro tier | All | **Cut** | Single developer scripts everything locally |
| Central policy file | AgentLoopKit, Gate | **Bundle only** | GitHub org rulesets already enforce workflows; sold alongside bypass approvals |
| Cross-repo flaky-check trends | VerisKit | **Bundle only** | Useful in history view, not a standalone buyer trigger |
| **Bypass approvals (recorded approver + reason)** | Gate | **Keep** | Strongest buyer signal; no free equivalent leaves an immutable audit trail |
| **Passport history (search, retention, auditor export)** | AgentFlight | **Keep** | Requires durable store + auditor-ready export |
| **Cost per merged PR across team/repos** | TokenTrace, AgentLoopKit | **Keep** | Requires aggregation across developers and repositories |
| **Cross-repository risk trends** | ProjScan | **Keep** | Requires stored multi-repo history |
| **SSO, self-hosting, DPA, support SLA** | Suite | **Keep** | Enterprise tier only |

**Rule for future features:** A feature may be paid **only** if it requires durable cross-repo/time-series state, an approval by someone other than the PR author, or a contractual commitment from Baseframe Labs.

---

## 5. Licensing & Seats

### Access by Stage
| Customer Type | Access Mechanism | Built When |
| --- | --- | --- |
| Design partner (pre-Stage 3) | Stripe subscription + written terms; nothing technical | Now |
| Hosted Team / Business | Scoped team token tied to active Stripe subscription | 2 teams committed to pay (Stage 3) |
| Self-hosted Enterprise | Offline signed Ed25519 licence file read by `@baseframe/pro` | Signed Enterprise deal (Stage 4) |

### Offline Licence File (Self-Hosted `@baseframe/pro` Only)
- **Format:** `<base64url(json_payload)>.<base64url(ed25519_signature)>` supplied via `baseframe.lic` or `BASEFRAME_LICENSE`.
- **Payload fields:** `v`, `licence_id`, `customer`, `tier`, `max_developers`, `features`, `issued_at`, `expires_at`.
- **Verification:** `@baseframe/pro` embeds the Ed25519 public key and verifies signature and expiry locally with **zero network calls**.
- **Expiry & grace:** 12-month term; admin banner 30 days before expiry; 14-day grace period; after grace, paid extras stop while stored audit data stays readable and exportable, and the free merge gate continues working.
- **Revocation:** Handled via 12-month terms and non-renewal (no revocation list / phone-home).
- **Issuance:** Minimal offline signing script (~50 lines) run by Abhi with the private key kept strictly offline (never in any git repo, CI secret, or agent session). Evaluate Keygen (free self-hosted edition) only beyond ~10 self-hosted customers.
- **Tamper stance:** Accepting that a self-hosted customer could patch code; enterprise procurement and contracts enforce compliance without DRM or machine binding.

### Seats (Team-Size Bands)
- A **developer seat** is a human developer who authored a PR merged through the gate in the trailing **90 days**.
- Computed server-side solely from GitHub author logins in PR metadata already sent by the Action (developer machines report nothing).
- **CI runners, bots, and service accounts are never counted or charged** in any tier.
- Soft band overage: admins receive a notice with **30 days** to upgrade bands; ingest and the merge gate continue uninterrupted.

---

## 6. Hosted Control Plane Architecture (Stage 3 — Locked Until 2 Paying Teams)

### Build Order (Stop Early If Design Partners Say the Rest Can Wait)
1. **Ingest:** Strict allowlist HTTPS endpoint (`POST`) validating Review Passport metadata + VerisKit verdict with team CI token; rejects unknown fields and oversized payloads.
2. **History & Auditor Export:** Filterable list by repository, PR, status, author login, agent, and date range, with auditor-ready CSV and JSON export.
3. **Bypass Approvals:** Named approver (must be present in the active team policy's approver list **at approval time**) records a written reason to allow a failing gate to pass as `bypassed`.
   - **Strict binding:** Every bypass approval is bound to the exact **`(repo, pr_number, head_commit_sha)`**. Pushing any new commit changes `head_commit_sha` and **automatically invalidates the bypass**.
   - **Fail-closed on outage:** If the control plane is unreachable during a CI run, no bypass can be honoured.
4. **Cost Roll-Up:** Aggregate token counts and cost estimates from `AgentLoopKit` receipts and `TokenTrace` data per PR, repository, agent, and month.
5. **Shared Policy:** Versioned team policy fetched via `GET` before checks run; sets readiness requirements and authorized bypass approvers; every policy edit records author login and timestamp.
6. **Risk & Flaky Trends:** ProjScan risk scores and VerisKit flaky checks charted across repos (only if partners request it).

### Data Model
- `Team`: `id, name, tier, subscription_status, region`
- `Token`: `id, team_id, token_hash, scope, created_at, last_used_at, revoked_at`
- `Repository`: `id, team_id, host, owner, name`
- `Passport`: `id, repository_id, pr_number, head_commit_sha, author_login, agent, readiness, verdict, proof_gap_counts, check_names_and_statuses, token_counts, cost_estimate, timestamps, integrity_hash`
- `Bypass`: `id, repository_id, pr_number, head_commit_sha, passport_id, approver_login, policy_version_id, reason, created_at`
- `PolicyVersion`: `id, team_id, content, author_login, created_at`

### Security & Hosting Controls
- **Metadata allowlist:** File contents, diffs, stdout, stderr, and command excerpts are never accepted fields. Client-side stripping in `gate/action.yml` enforces the same allowlist before transmission.
- **Minimal identity:** GitHub logins only (no email addresses, no real names, no passwords). Dashboard read access uses GitHub OAuth restricted to members of the customer's GitHub organisation.
- **Tenant isolation:** Every query scoped by `team_id` at the data layer with automated cross-tenant isolation tests.
- **Encryption, region & retention:** TLS in transit, provider encryption at rest, EU/Switzerland hosting (explicitly disclosed on website), 12-month default retention, full export + complete deletion within 30 days on request.
- **Budget & repo boundary:** Private repository separate from all public tool repos and site repo; managed hosting/DB under **CHF 200/month**; detailed stack/schema documented in `docs/suite/hosted-design.md` for Abhi's approval before writing Stage 3 code.

---

## 7. Pricing, Billing & Upgrade Prompts

### Pricing Tiers (Hypotheses Validated on Customer Calls)
| Tier | Price | Band | Includes |
| --- | --- | --- | --- |
| **Team** | **USD 149 / month** (first 10 design partners, locked for 12 months); **USD 299 / month** standard | Up to 15 developers | Hosted history (planned), bypass approvals (planned), cost roll-up (planned), shared policy (planned), direct support & hands-on rollout |
| **Business** | **USD 799 / month** | Up to 50 developers | Everything in Team, longer retention for hosted history (planned), priority support ("Talk to us") |
| **Enterprise** | **From USD 15,000 / year** | More than 50 developers | SSO (planned), self-hosted `@baseframe/pro` (planned), DPA (planned), support SLA, invoice billing ("Talk to us") |

- Annual billing: 2 months free. CI runners: free and unlimited in every tier.
- Billing stack: existing Stripe payment link now; evaluate Merchant of Record (Polar or Stripe Managed Payments) as VAT/sales-tax volume grows. (Lemon Squeezy is closed to new sellers and shutting down on 31 March 2027.)

### Proposed Upgrade Prompts (Not Built Until >= 3 Customer Calls Confirm Each Pain Point)
Every prompt is one static line linking to `https://www.baseframelabs.com/team`, makes zero network calls, is hidden in CI unless noted, and respects `BASEFRAME_NO_WORK_HINT=1`:
1. **Shared policy:** Shown in `projscan init team` output using signals strictly **inside the current repository only** (never scanning sibling or parent directories outside the current checkout).
2. **Bypass approvals:** Shown in the Gate Action job summary when a prior failing gate was overridden or skipped.
3. **History & auditor export:** Shown in `agentflight finish` output when an export flag is used.
4. **Team cost roll-up:** Shown in the TokenTrace dashboard footer when viewing cost data for multiple projects.

---

## 8. Gated Build Sequence & Checkpoints

| Stage | Gate | Deliverables |
| --- | --- | --- |
| **Stage 1 (Now -> 8 Jan 2027)** | None | Remove ProjScan telemetry (`v5.2.0` with no-op CLI subcommands); narrow `gate/action.yml` upload to metadata-only `.json`/`.md` passports + regression tests; keep `partial-ok` default `false` + job summary notice when `true`; align `"four verification tools plus TokenTrace"` across READMEs; delete wider artifacts from `baseframe-verify-demo`; write `docs/suite/pro-architecture.md`; build git-ignored `leads-cold.csv` (~100 ranked public leads); ship website update (`baseframelabs.com/team` 3 tiers + remove `/api/projscan/telemetry`); Abhi sends warm/cold outreach & confirms employer side-activity clause |
| **Stage 2** | **1st paying team** | Written design-partner terms; Abhi runs hands-on rollout; engineering fixes only customer rollout blockers |
| **Stage 3** | **2 teams committed to pay** | Approve `docs/suite/hosted-design.md`; build hosted control plane (ingest -> history -> bypass approvals -> cost roll-up -> shared policy); add `team-token` & `endpoint` to `gate/action.yml`; wire Stripe subscription status |
| **Stage 4** | **Signed Enterprise deal** | Package `@baseframe/pro` for self-hosting; offline Ed25519 signing script + verifier; SSO; lawyer-reviewed commercial licence & DPA |

### Hard Checkpoints
- **5 February 2027 (Day 45 Kill Check):** At least 10 calls held and 1 team committed to pay, or all feature work stops.
- **22 March 2027 (Day 90 Target):** CHF 500 MRR.
