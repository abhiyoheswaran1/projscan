# Baseframe Verification Suite — Toolchain Audit

*Audit date: 2026-12-23 · Baseline commits audited on `main` across all five repositories (no code modified in this task).*

## 1. Repository Inventory

| Repository | npm Package(s) | Version | Licence | Node Engine | CLI Bin(s) | MCP Server / Registry Name | Posture | Baseline `main` Commit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `projscan` | `projscan` | `5.0.4` | MIT | `>=18` | `projscan` | 51 tools · `io.github.abhiyoheswaran1/projscan` | Active (suite home repo) | `b820c33` |
| `AgentLoopKit` | `agentloopkit` | `1.2.0` | MIT | `>=20` | `agentloop`, `agentloopkit` | stdio MCP · `io.github.abhiyoheswaran1/agentloopkit` | Active | `4ee8c738` |
| `AgentFlight` | `agentflight` | `0.16.1` | Apache-2.0 | `>=20` | `agentflight` | None (CLI + JSON/HTML/MD artifacts) | Stable (bug fixes & security only) | `08c1146` |
| `veris` | `veriskit` + `veriskit-mcp` (workspace `mcp/`) | `0.8.0` (`veriskit`) / `0.7.0` (`veriskit-mcp`) | MIT | `>=20` | `veris`, `veriskit-mcp` | stdio MCP · `io.github.abhiyoheswaran1/veriskit` | Active | `81bcb69` |
| `tokentrace` | `tokentrace` | `0.21.3` | MIT | `>=20.9.0` | `tokentrace` | stdio MCP · `io.github.abhiyoheswaran1/tokentrace` | Maintenance mode (security & breaking bugs only) | `6497f2a` |

### Local-First & Licence Verification
- All five tools preserve their existing OSS licences (MIT for `projscan`, `agentloopkit`, `veriskit`/`veriskit-mcp`, `tokentrace`; Apache-2.0 for `agentflight`).
- None of the five CLIs require an account, make LLM calls, or send source code off the local machine.
- `projscan` telemetry is off by default (`TELEMETRY.md`, `PRIVACY.md`). `veris verify --github` makes GitHub REST API calls only when explicitly passed `--github` with `GITHUB_TOKEN` in a PR context. `tokentrace pricing refresh` fetches public model-rate data only when explicitly invoked.

---

## 2. Baseline Test, Lint, Build & CI Status

| Repository | CI Workflows (`.github/workflows/`) | Typecheck | Lint | Build | Test Baseline (2026-12-23) | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `projscan` | `ci.yml` (Ubuntu Node 20/22/24 + macOS Node 22 + `node18-packed-smoke`), `release.yml` | PASS (`tsc --noEmit`) | PASS (`eslint src/`) | PASS (11 WASM adapters, 51 MCP tools) | 508/510 files passed (3,158 passed, 4 skipped); 2 `fs.watch` tests (`watcherNode18Fallback.test.ts`, `crossCutting.test.ts`) failed in this macOS FSEvents host env | `upgradePreview.checkRegistry.test.ts` (5/5) passes with localhost access; `node18-packed-smoke` runs `npm ci` on Node 18 against Node >=20 `devDependencies` (see Conflict #5). |
| `AgentLoopKit` | `ci.yml` (Ubuntu Node 22, pnpm 10.12.1), `docker.yml`, `publish.yml`, `publish-mcp.yml`, `smoke.yml` | PASS (`tsc --noEmit`) | PASS (`eslint .`) | PASS (`tsup` + assets) | **PASS**: 90/90 test files (1,251 passed, 1 skipped), including CLI `--help` and `--json` contract locks | Uses `pnpm@10.12.1` (`pnpm-lock.yaml`). |
| `AgentFlight` | `ci.yml` (Ubuntu Node 20: `verify` + `format:check`), `release.yml` | PASS (`tsc --noEmit`) | PASS (`eslint .` + Prettier `format:check`) | PASS (`tsc -p tsconfig.build.json`) | **PASS**: 34/34 test files | Clean pass across all checks. |
| `veris` | `pr-verify.yml` (Ubuntu Node 24 dogfood `veris verify --github`), `release.yml` | PASS (`tsc --noEmit`) | 2 Biome warnings (`noNonNullAssertion` in `policy.test.ts:67`, `ed25519.test.ts:21`) | PASS (`tsup`) | 64/65 files passed (297/298 tests); `src/watch/watcher.test.ts` `fs.watch` test timed out on macOS | `pr-verify.yml` dogfoods `veris verify --github`; `release.yml` only watches root `package.json`, not `mcp/package.json`. |
| `tokentrace` | `tests.yml` (Ubuntu Node 24: `build:runtime`, `coverage`, `tsc --noEmit`, `lint`), `security.yml`, `npm-publish.yml` | PASS (`tsc --noEmit`) | PASS (`eslint .`) | PASS (`build:runtime`) | **PASS**: 166/166 test files (632/632 tests) | 2 localhost HTTP tests (`chatgpt-app-prototype.test.ts`, `chatgpt-app-release-check.test.ts`) require loopback socket binding. |

---

## 3. `.baseframe/` JSON Contract & Schema Versions

ProjScan, AgentLoopKit, and AgentFlight exchange versioned local JSON files under `.baseframe/` without importing each other's internals. VerisKit and TokenTrace currently operate independently outside `.baseframe/`.

### Shared Directory Layout

```text
.baseframe/
  agent-workflow.json
  evidence/
    <task-id>/
      projscan-assessment.json
      agentloopkit-task.json
      agentflight-result.json
```

### Schema Inventory

| Artifact | Path | Schema Version | `kind` | Owner / Producer | Consumers | Key Fields |
| --- | --- | --- | --- | --- | --- | --- |
| Workflow manifest | `.baseframe/agent-workflow.json` | `"1.0"` | *(none)* | Shared (`projscan`, `AgentLoopKit`, `AgentFlight`) | All three | `schemaVersion`, `taskId`, `intent`, `createdAt`, `updatedAt`, `tools.{projscan,agentloopkit,agentflight}` |
| ProjScan assessment | `.baseframe/evidence/<task-id>/projscan-assessment.json` | `"1.0"` | `"projscan-assessment"` | `projscan` (`src/core/baseframeAssessment.ts`, `src/types/baseframe.ts`) | `AgentLoopKit`, `AgentFlight` | `producer`, `taskId`, `intent`, `generatedAt`, `repository`, `verdict` (`proceed\|caution\|block\|unknown`), `summary`, `repositoryType?`, `impactedAreas[]`, `reviewFocus[]`, `risks[]`, `suggestedChecks[]`, `artifacts?` |
| AgentLoopKit task contract | `.baseframe/evidence/<task-id>/agentloopkit-task.json` | `"1.0"` | `"agentloopkit-task"` | `AgentLoopKit` (`src/core/baseframe.ts`) | `AgentFlight`, `AgentLoopKit` (`check-gates`) | `producer`, `taskId`, `intent`, `title`, `createdAt`, `sourceAssessment`, `scope` (`allowedPaths`, `reviewFirst`, `excludedPaths`), `acceptanceCriteria[]`, `verificationGates[]`, `risks[]`, `status` (`draft\|active\|blocked\|complete`), `nativeTaskPath?` |
| AgentFlight result | `.baseframe/evidence/<task-id>/agentflight-result.json` | `"1.0"` | `"agentflight-result"` | `AgentFlight` (`src/core/baseframe.ts`, `src/types/index.ts`) | `AgentLoopKit` (`check-gates --from-agentflight`), `AgentFlight` (`guard`, `finish`, `passport`) | `producer`, `taskId`, `generatedAt`, `readiness`, `changedFiles[]`, `scopeDrift[]`, `verification[]`, `proofGaps[]`, `reviewFocus[]`, `artifacts[]`, plus AgentFlight-emitted `source`, `summary`, `gates[]` (see Conflict #1) |

### Independent Evidence Artifacts (Non-`.baseframe/`)

| Tool | Local Artifact Path(s) | Schema / Format | Notes |
| --- | --- | --- | --- |
| `AgentFlight` | `.agentflight/sessions/<id>/passport.json` (`.md`), `.agentflight/current/session.json` | `ReviewPassportV1` (`schemaVersion: "1.0"`), `AgentFlightGuardSummary` (`schemaVersion: "1.0"`) | `.agentflight/.gitignore` ignores `sessions/`, `reports/`, `evidence/`, `current/` by default. |
| `projscan` | `.projscan/proof-contract.json`, `.projscan/passport.json`, `.projscan/review-gate.json` | `kind: "review-gate"`, proof contract & passport JSON | Independent from `.baseframe/`; `passport --emit-baseframe` bridges into `.baseframe/`. |
| `veris` | `.veris/config.json`, `.veris/runs/<id>/evidence.json`, `*.attestation.json`, `*.bundle.json` | `veriskit/evidence@1`, `veriskit/bundle@1`, DSSE attestation v2 | `veris verify --github` posts PR Check Run + sticky comment. |
| `tokentrace` | Local SQLite DB (`<appDataDir>/tokentrace.db` or `TOKENTRACE_DB`) | JSON CLI outputs: `query --json`, `digest --json`, `status --json`, `report --json`, `preflight --json`, `tokentrace.handoff.v1` | Read-only cost data can be queried via `tokentrace query --json` / `digest --json` without modifying TokenTrace features. |

---

## 4. Cross-Tool Conflicts & Breaking Interop Findings

### Conflict 1 (CRITICAL): `agentflight-result.json` rejected by `AgentLoopKit` `.strict()` validation
- **Where:** `AgentFlight/src/core/baseframe.ts:163-204` (`AgentFlight/src/types/index.ts:496-546`) vs. `AgentLoopKit/src/core/baseframe.ts:139-174`.
- **Conflict:** `AgentFlight` emits top-level `source`, `summary`, and `gates` fields (plus `proofGaps[].relatedFiles` and `reviewFocus[].sources`). `AgentLoopKit` parses `agentflight-result.json` with `AgentFlightResultV1Schema = z.object({ ... }).strict()`, which does not declare `source`, `summary`, or `gates`.
- **Impact:** Running `agentloopkit check-gates --baseframe-task-id <id> --from-agentflight <path>` on any real `agentflight-result.json` fails with `BASEFRAME_INVALID_AGENTFLIGHT_RESULT`.
- **Resolution path:** Allow optional `source`, `summary`, `gates`, `proofGaps[].relatedFiles`, and `reviewFocus[].sources` in `AgentLoopKit`'s `AgentFlightResultV1Schema` (keeping `AgentFlight`'s internal callers working and preserving schema `"1.0"` compatibility).

### Conflict 2 (CRITICAL): `AgentFlight` corrupts `.baseframe/agent-workflow.json` shape
- **Where:** `AgentFlight/src/core/baseframe.ts:289-308` vs. `projscan/src/types/baseframe.ts:52-77` and `AgentLoopKit/src/core/baseframe.ts:178-209`.
- **Conflict:** `projscan` and `AgentLoopKit` store per-tool entries under `tools.{projscan,agentloopkit,agentflight}` and require `schemaVersion`, `taskId`, `intent`, `createdAt`, `updatedAt`. `AgentFlight`'s `updateBaseframeWorkflowManifest()` writes `agentflight: { status, resultPath, version }` at the **top level** of `.baseframe/agent-workflow.json` and never updates `tools.agentflight` or `updatedAt`.
- **Impact:** Any workflow manifest touched by `agentflight finalize`/`finish` fails `AgentLoopKit`'s `BaseframeAgentWorkflowV1Schema.strict()` with `BASEFRAME_INVALID_WORKFLOW_MANIFEST`.
- **Resolution path:** Update `AgentFlight` to write under `tools.agentflight` and maintain `schemaVersion`, `taskId`, `intent`, `createdAt`, `updatedAt`.

### Conflict 3 (HIGH): `AgentFlight` prints and documents wrong `agentloopkit check-gates` flag
- **Where:** `AgentFlight/src/core/baseframe.ts:318-325` and `AgentFlight/docs/integrations/baseframe-suite-v1.md:40-42` vs. `AgentLoopKit/src/cli/commands/check-gates.ts:61-65`.
- **Conflict:** `AgentFlight` emits `agentloopkit check-gates --task <id> --from-agentflight <path>`, while `AgentLoopKit` only defines `--baseframe-task-id <task-id>`.
- **Impact:** Copy-pasting AgentFlight's next-action command fails with `error: unknown option '--task'`.
- **Resolution path:** Fix `AgentFlight` output and docs to emit `--baseframe-task-id`.

### Conflict 4 (HIGH): `agentflight guard --once` behavior in CI pull requests (blocks Task 4 if unfixed)
- **Where:** `AgentFlight/src/commands/guard.ts:68-97,183-191`, `AgentFlight/src/core/git.ts:34-47`.
- **Conflict:**
  1. `listChangedFiles()` only inspects working-tree changes (`git status --porcelain -uall`), which is empty on a checked-out PR commit, causing `guard --once` to evaluate `clean_worktree` and exit `0` even when PR commits changed source files without proof.
  2. `guardExitCode()` ignores `baseframe.readiness` and blocking `signals`, exiting `0` even on blocking Baseframe scope drift or missing required gates.
  3. Read-only `status`/`guard` overwrites `.baseframe/evidence/<task-id>/agentflight-result.json` with `artifacts: []`.
- **Resolution path:** Support optional `--base <ref>` in `AgentFlight` `guard`/`status`, fail `guardExitCode` on blocking Baseframe readiness/signals, and stop read-only `status`/`guard` from clobbering `agentflight-result.json`.

### Conflict 5 (MEDIUM): Task ID validation regex diverges across the three Baseframe tools
- **Where:**
  - `projscan/src/core/baseframeAssessment.ts:45`: `/^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,126}[A-Za-z0-9])?$/` (1–128 chars, no `.`, must end with alphanumeric)
  - `AgentLoopKit/src/core/baseframe.ts:281`: `/^[A-Za-z0-9][A-Za-z0-9._-]*$/` (allows `.`, no length limit, allows trailing `-`/`_`)
  - `AgentFlight/src/core/baseframe.ts:1018`: `/^[A-Za-z0-9._-]+$/` (allows leading `.`/`-`/`_`)
- **Impact:** Task IDs containing dots (e.g., `release-v1.2`) are accepted by `AgentLoopKit` and `AgentFlight` but rejected by `projscan`.
- **Resolution path:** Standardize suite quickstarts and generators on `projscan`'s strictest subset (`^[A-Za-z0-9][A-Za-z0-9_-]*[A-Za-z0-9]$`, <=128 chars) so every generated ID is accepted by all three tools.

### Conflict 6 (MEDIUM): Stale sibling `devDependencies` and version drift
- `projscan/package.json` lists unused `devDependencies`: `"agentflight": "^0.4.1"` (current: `0.16.1`) and `"agentloopkit": "^0.47.1"` (current: `1.2.0`), which also require Node `>=20` while `projscan`'s `ci.yml` runs `npm ci` on Node 18.
- `AgentFlight/package.json` lists `"agentloopkit": "^0.35.2"` and `"projscan": "^4.5.0"` in `devDependencies`.
- `veris/mcp/package.json` (`veriskit-mcp`) is at `0.7.0` with `"veriskit": "^0.7.2"` (cannot resolve `veriskit@0.8.0` under `0.x` semver), and `mcp/src/server.ts` hardcodes `"0.7.0"`.

### Conflict 7 (MEDIUM): `AgentLoopKit` vs `projscan` workflow manifest overwrite semantics
- `projscan/src/core/baseframeAssessment.ts:471-475` throws when `.baseframe/agent-workflow.json` belongs to a different `taskId`, and writes `projscan-assessment.json` *before* checking the manifest (leaving an orphaned file on error).
- `AgentLoopKit/src/core/baseframe.ts:569-598` overwrites `taskId`/`intent` without checking `existing.taskId`, mixing the previous task's `createdAt`, `tools.projscan`, and `tools.agentflight` into the new task's manifest.

---

## 5. Repo-Specific Security & Bug Findings Summary

Detailed fixes are tracked per repository on dedicated bug-pass branches (outside Task 1):

- **`tokentrace` (Security / Breaking — Maintenance Mode):**
  - **HIGH Security:** `middleware.ts` (loopback `Host` & CSRF protection on `/api/*`) is omitted from `package.json#files` and `copyDashboardSource()` (`src/cli/runtime.ts`), leaving published `tokentrace serve` instances unprotected.
  - **Breaking:** `mcp`, `agent`, and `chatgpt-app` commands pass `{ env: process.env }`, opening `<packageRoot>/.tokentrace/tokentrace.db` instead of `<appDataDir>/tokentrace.db`.
  - **Breaking:** `status --json` overcounts `interactions` and `unknownCostInteractions` on empty sessions; `serve --hostname ::1` fails URL formatting; `agent --handoff` suggests nonexistent `tokentrace doctor refresh-prices` and divides unknown-cost interactions by `totalTokens`.
- **`veris` (Security / Reliability):**
  - **Security:** `verifyBundle()` does not bind `manifest.record` to `bundle.record.digest` or `bundle.logs[id]` hashes to `bundle.record.checks[i].logDigest`; `signatureKeyId()` throws uncaught on malformed `publicKey`.
  - **Reliability:** `veris watch`/`veris test` create evidence-less run dirs that shadow `latestRunDir()`; `veris verify --github` couples PR comment and Check Run in one `try/catch` and ignores `GITHUB_API_URL`; `cac` async rejections escape `main()`'s `try/catch` and unknown subcommands exit `0`; `VERISKIT_SIGNING_KEY` overrides explicit `--key`; Playwright writes `browser.log` instead of `browser-js.log`; `veris_plan` MCP ignores `base`; 2 Biome `noNonNullAssertion` warnings.
- **`projscan` (Correctness / Security):**
  - `baseframeAssessment.ts` `mapVerdict()` short-circuits on `preflight === 'proceed'` and drops blocking quality verdicts; non-atomic assessment write before manifest check; `assess --intent`/`--task-id` ignored without `--emit-baseframe`; `passport --contract --emit-baseframe` ignores contract's `intent`; `reviewGate` crashes on non-git dirs; `guard` downgrades `proofSufficiency === 'failed'` to `attention` (exit 0); `mcp/serverDispatch.ts` prototype-property dispatch bug (`toString`/`constructor`); `mcp/serverStdio.ts` closes before in-flight handlers finish; `proofLedger.ts` crashes on rows missing `completedAt`.
- **`AgentLoopKit` (Correctness):**
  - `verify --post-verification-gates` executes placeholder text as a shell command; `evaluateAgentFlightResult` traps `blocked` contracts and skips blocking `draft` contracts; `loop create` parenthetical notes in `forbiddenFiles` never match; `status`/`next` skip verified-state fingerprint; `reconcileCriteriaCoverage` masks `failing` as `not-run`; `harden --json` emits plain-text stderr errors; Windows `.exe`/`.cmd` denylist bypass in `loop-runner.ts`.
- **`AgentFlight` (Correctness / CI Gate):**
  - In addition to Conflicts #1–#4: `globToRegExp()` breaks `**/` zero-directory matching in scope drift and ignore filters; `parseGitStatusFiles()` leaves Git quotes/octal escapes; duplicate `stale-verification-proof` gaps under default `projectReviewContract`; passport integrity hash mismatches serialized payload and `stableStringify` mishandles `undefined`; timed-out verification commands drop error diagnostics.
