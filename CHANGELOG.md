# Changelog

All notable changes to projscan are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [5.3.0]

2026-12-28 - "Balanced Health Scoring, node:test Script Detection, and Next.js/Tailwind Dependency Accuracy"

### Changed

- **Balanced health scoring (Option A) with capped non-error penalties:**
  - `error`: `-20` points each (uncapped).
  - `warning`: `-10` points each, **capped at `-25` total**.
  - `info`: `-3` points for the first finding of a rule family, `-1` per repeat of the same rule family, **capped at `-15` total**.
  - Because `warning` + `info` penalties cap at `40` total (`25 + 15`), error-free repositories always score **`>= 60` (Grade D or better)** — **Grade F (`< 60`) is strictly reserved for projects with at least one error**.
  - `scoreBreakdown.bySeverity` now includes an optional `cap` field when a severity penalty is capped, and console breakdown output clearly shows repeat dampening and active caps.
  - **CI Score Migration Note:** If your CI uses `projscan ci --min-score <threshold>`, scores on repositories with many warnings or repeated `info` findings will rise (for example, 0 errors / 5 warnings / 85 infos moves from `0/F` to `60/D`). Review your `--min-score` thresholds if you rely on them to block warning-heavy PRs, or combine with `--fail-on warning`.

### Fixed

- **Test detection recognizes `test`/`test:*` scripts and `node:test`:** `src/analyzers/testCheck.ts` now treats non-empty `test` and `test:*` scripts in `package.json` (ignoring npm's default `"Error: no test specified"` placeholder) and direct `node:test` imports (`import`, `require`, dynamic `import()`) as valid test setups instead of emitting `missing-test-framework` or `no-test-files`.
- **Unused dependency detection recognizes PostCSS plugins, CSS `@import`/`@plugin`, and required peer dependencies:** Added `src/analyzers/unusedDependencyContext.ts` to read PostCSS config plugins (`package.json#postcss`, `.postcssrc`, `.postcssrc.json`, and JS/TS `postcss.config.*` parsed statically via `@babel/parser`), CSS/SCSS/SASS/LESS/PCSS `@import` and `@plugin` package names (ignoring comments, relative paths, and URLs), and required (non-optional) `peerDependencies` of used packages (resolving local/hoisted `node_modules` with `package-lock.json` fallback). Fixes false positives on `react-dom`, `@tailwindcss/postcss`, and `tailwindcss` in Next.js + Tailwind v4 projects.

## [5.2.3]

2026-12-28 - "String-Aware tsconfig JSONC Parser and Path-Alias Fix"

### Fixed

- **Fixed string-aware JSONC comment and trailing-comma stripping in `javascriptProjectConfig.ts`:** Replaced the regex-based `stripJsonCommentsAndTrailingCommas()` helper with a string-aware tokenizer so glob patterns such as `"@/*"` and `"**/*.ts"` in `tsconfig.json` / `jsconfig.json`, URLs (`"https://..."`, `"http://..."`), escaped quotes, and comma-brace sequences inside strings are no longer corrupted. Previously, `/*` inside `"@/*"` paired with `*/` inside `"**/*.ts"` silently deleted `paths` aliases across `doctor`, `impact`, dead-code checks, and every other import-graph command.
- **Unparseable config warnings and `extends` arrays:** Added deduplicated `stderr` warnings when a `tsconfig.json`, `jsconfig.json`, or extended config cannot be read or parsed (keeping JSON `stdout` clean), rejected non-object JSON roots and unterminated block comments, and added support for TypeScript 5+ array `extends` entries.
- **Regression tests:** Added `tests/core/javascriptProjectConfig.test.ts` and CLI integration tests in `tests/cli/impact.test.ts` covering the minimal reproduction, default `create-next-app` tsconfigs, real line/block comments, trailing commas, URLs, escaped quotes, `extends`, workspace `package.json` URLs, parse-error warnings, `doctor` unused-exports accuracy, and `impact` alias resolution.

## [5.2.2]

2026-12-26 - "28-Pass Hardening, Tree-Sitter WASM Leak Fix, and MCP/Reporter Security"

Completed 28 feature-by-feature hardening and bug-fix passes (Passes 55–82; **120 verified fixes** across 27 pass commits + final gate commit; `gate/action.yml` audited clean):

### Performance & Reliability

- **Fixed tree-sitter WASM memory leak (~587 MB RSS over 2,000 parses):** Added `parseWithTreeSitter()` guaranteeing `tree.delete()` in `finally` across all 10 tree-sitter language adapters, enforced `maxFileSize` before grammar load/parse (including watch mode), replaced recursive AST traversal with iterative `TreeCursor`-backed `walkNamed()`, and stopped caching rejected loader promises.
- **Workplan/claims concurrency:** Serialized `claims.json` updates with exclusive `O_CREAT|O_EXCL` advisory lockfiles, dead-PID stale recovery, expired TTL filtering, and corrupt-store preservation; added `inFlight` tick guard to `coordinate --watch`.
- **MCP framing & budgets:** Added 4 MiB inbound JSON-RPC message limit, memoized graceful `SIGINT`/`SIGTERM` shutdown, scalar ID / plain-object validation, `safeCompactStringify` fallback, `NaN`/negative pagination cursor protection, and nested-array/flat-map `tokenBudget` trimming.

### Security

- **Auto-fixes & init/hook safety:** Added `resolveNoSymlinkPath()` and `atomicWriteFile()` across `applyFix` and all four fix generators (`editorconfigFix`, `eslintFix`, `prettierFix`, `testFix`), reversed rollback order with deepest-first parent pruning, and hardened `init`/`install-hook` with `fs.lstat` and realpath containment.
- **HTML, Markdown & SARIF reporters:** Added strict Content-Security-Policy `<meta>` header, nullish `escapeHtml` guard, enum/SHA escaping, truncation bounds, overflow notices, URL scheme validation in `markdownAuditReporter`, SARIF 2.1.0 `line`/`column >= 1` validation, and Markdown table/HTML escaping.
- **Secret scanning, config & git safety:** Fixed multi-secret early-return & inline-suppression bypass in `scanFileForSecrets()`, added `OPENSSH`/`ENCRYPTED` headers, added prototype-pollution key guards and `!Array.isArray` checks in config loaders, added `isValidGitRef()` + `--end-of-options` across `changedFiles`/`prDiff`/`reviewRefs`, blocked traversal keys in `dependencyAnalyzer`/`outdatedDetector`, and enforced `followSymbolicLinks: false` in monorepo discovery.

### Fixed

- Rejected unknown subcommands instead of falling through to `analyze`, switched to `program.parseAsync().catch(...)`, routed `logger.debug` to stderr, fixed `--quiet`/banner suppression for `semantic-graph --query`, and synced `showHelp()` options.
- Fixed `outdated --format sarif`, scoped `@scope/pkg` script binaries, `supplyChainCheck` parent `resolved` leakage, PEP 503 Python name normalization, `coverage` 0–100 percentage scale in `htmlCoverageReporter`, `--package` pre-limit filtering in `hotspots`/`coverage`/`structure`, `[tool.ruff.lint]` detection, and `crossPackageImportCheck` overflow/negation rules.
- Fixed `--replace-workflow` corrupt-manifest replacement and standalone exit code in `assess`, `diff --save-baseline` format/path flags, `preflight --head-ref`, `merge-risk` missing-ref reporting, fractional `--min-score` thresholds, case-insensitive `--fail-on`, `loadBaseline` validation, `review-gate` piped stdout drain, `file`/`simulate`/`impact` JSON error parity, and `prove`/`passport` contract validation.
- Fixed `session.json`/`memory.json` nested-entry validation, `disableRules` recording in `doctor`/`watch`, `watch` debounced flush error handling, `NaN`/`Infinity` guards across console reporters, `file.ts` bounded reads, and MCP `preflight`/`assess`/`audit`/`reviewGate` validation.

## [5.2.1]

2026-12-25 - "Multi-PR Baseframe Workflow Rollover"

### Added

- Added `--replace-workflow` to `projscan assess --emit-baseframe` (and `replaceWorkflow?: boolean` on `createBaseframeAssessment`) so subsequent pull requests on a repository with an existing `.baseframe/agent-workflow.json` can cleanly start a fresh Baseframe task without manually deleting the previous workflow manifest.
- Improved the task-ID collision error message to explicitly recommend `--replace-workflow` (or removing `.baseframe/agent-workflow.json`).

## [5.2.0]

2026-12-25 - "Zero Telemetry, Metadata-Only Gate Artifacts, and Commercial Architecture Brief"

### Changed

- **Telemetry removed:** Removed ProjScan's opt-in telemetry subsystem, local queue, network sender, and interactive `projscan init team` prompt. Legacy `projscan telemetry`, `status`, `enable`, `disable`, and `explain` subcommands remain as non-breaking no-ops printing `telemetry was removed in this version` (exit `0`). Updated `PRIVACY.md`, `TELEMETRY.md`, and `projscan privacy-check` accordingly.
- **Narrowed merge-gate artifact upload:** Narrowed `gate/action.yml` artifact uploads strictly to metadata-only Review Passports (`*-review-passport.json`, `*-review-passport.md`, `passport.json`, `passport.md`) and `.baseframe/` metadata (`.baseframe/agent-workflow.json`, `.baseframe/evidence/**/*.json`), removing `.agentflight/reports/**` (which previously uploaded full handoff/proof/replay/resume reports) and `.veris/runs/**/evidence.json`. Earlier wider artifacts were deleted from `abhiyoheswaran1/baseframe-verify-demo`.
- **`partial-ok` visibility:** Kept `partial-ok` defaulting to `false` (a VerisKit `partial` verdict fails the merge gate by default) and added a visible `partial verdict accepted by configuration` notice to the GitHub Actions job summary whenever `partial-ok: true` is configured.

### Added

- Commercial architecture and staged build brief at `docs/suite/pro-architecture.md`.
- Regression tests in `tests/gate/action.test.ts` verifying both `.json` and `.md` Review Passports contain metadata only (no source contents, diffs, stdout, or stderr) and validating `partial-ok` behavior and job summary disclosure.
- Aligned suite wording across docs to `four verification tools plus TokenTrace`.

## [5.1.1]

2026-12-24 - "Security, Cross-Tool Interop, and Merge-Gate Hardening"

### Security

- Enforced repo-root containment and symlink checks (`resolveContainedReadPath`)
  on `feedback_path` and `mission_dir` across all 6 MCP tools (`projscan_prove`,
  `projscan_assess`, `projscan_passport`, `projscan_proof_broker`,
  `projscan_review_gate`, `projscan_start`) and core callers, including macOS
  canonicalized root paths.
- Eliminated catastrophic ReDoS in `reportPathRedaction.ts` and replaced
  regex-based glob matching in `prove.ts` and `configIssueRules.ts` with a
  linear/polynomial DP glob matcher (`globMatch.ts`) supporting `**/foo.ts` and
  `**/a/**.ts`.
- Hardened `readSuiteConfig()` against symlinked `.baseframe` directories and
  neutralized CSV formula injection in `scripts/collect-leads.mjs`.

### Fixed

- Fixed `gate/action.yml` to pass `include-hidden-files: true` to
  `actions/upload-artifact@v4` (so dot-directory Review Passports upload
  reliably) and guard `--github` on non-empty `GITHUB_TOKEN`.
- Scoped `getChangedFiles()` to subdirectories in monorepos so `--changed-only`
  no longer drops subdirectory issues.
- Fixed `ci --min-score 0` resetting to `70` and rejected non-numeric thresholds
  in `ci` and `install-hook`.
- Fixed `runAudit()` dropping advisory `url`, `cve`, and `title` from npm 7+
  `via` objects and silently reporting `{"error": ...}` audit failures as clean.
- Suppressed compact banners and work-hint footers on all machine-readable CLI
  outputs (`start --resume-json`, `--mission-script`, `--pr-comment`,
  `mission-proof --write *.json`).
- Fixed MCP `projscan_session { action: "reset" }` being clobbered by stale
  in-memory state, hardened `session.json` / `memory.json` / `graph.json`
  validation and atomic writes, prevented `Object.prototype` mutation on
  prototype-key paths, and honored explicit `head` refs in `computePrDiff` and
  `computeReview` as well as `package` scoping in the `review_this_pr` MCP prompt.
- Fixed `scanRepository()` non-ASCII/quoted filenames via `git ls-files -z`,
  cross-platform `file.directory` splitting in `architectureCheck` and
  `architectureLayers`, `fixSuggest` dead-code (`unused-exports-*`) and
  monorepo `unused-dependency-*` matching, non-git fallback in `proof-broker`,
  and marking advisory `projscan` exploration commands non-required in
  `baseframeAssessment.ts`.

## [5.1.0]

2026-12-23 - "Baseframe Verify Suite, Merge Gate, and Hardening"

### Added

- Baseframe Verify suite front door (`docs/suite/index.md`), 5-minute fresh-repo
  quickstart (`docs/suite/quickstart.md`), toolchain audit (`docs/suite/audit.md`),
  and shared optional suite config `.baseframe/config.json` (`suiteConfig.ts`).
- Free composite merge-gate GitHub Action (`gate/action.yml`) running
  `veris verify --github` and `agentflight guard --once`, failing on missing
  proof, and uploading Review Passport workflow artifacts.
- Public lead collector script (`scripts/collect-leads.mjs`) with `leads.csv`
  git-ignored.
- Static, zero-network "Using this at work?" README section and post-run CLI
  hint (hidden in CI, via `BASEFRAME_NO_WORK_HINT=1`, via `--no-work-hint`, and
  on machine-readable output).

### Fixed

- Combine `preflight` and `assess.verdict` with worst-case precedence in
  Baseframe assessment export and validate `.baseframe/agent-workflow.json`
  before writing `projscan-assessment.json`.
- Honor `--task-id` / `--intent` on `assess`, fall back to loaded contract
  intent on `passport --contract ... --emit-baseframe`, and support non-git
  directories cleanly in `review-gate`.
- Escalate failed `proofSufficiency` to `blocked` in `guard` and fix summary
  wording when `proofStatus` is `passed`.
- Guard MCP method dispatch against `Object.prototype` keys, drain in-flight
  MCP stdio handlers before closing on EOF, and ignore malformed proof-ledger
  rows missing `completedAt`.

## [5.0.4]

2026-11-24 - "Changed-File Hygiene and Dependency Security"

### Fixed

- Exclude ProjScan's own cache and memory artifacts from changed files (#70).

### Security

- Resolve development-dependency audit findings from 28 to 0 (#71).
- Override sharp to 0.35.5 in the development Transformers dependency tree,
  retaining `@xenova/transformers` 2.17.2 without a forced downgrade.

### Chore

- Add weekly Dependabot updates for npm dependencies and GitHub Actions.

## [5.0.3]

2026-07-19 - "Component-Aware Dead-Code Analysis"

### Fixed

- Dead-code analysis now parses `.astro`, `.vue`, and `.svelte` script regions
  (Astro frontmatter and Vue/Svelte `<script>` blocks) when building its import
  graph, so a module imported only from a single-file component is no longer
  reported as having unused exports (#68). A new component adapter extracts
  those script regions while preserving byte offsets and reuses the existing
  JavaScript/TypeScript parser, resolver, and tsconfig path aliases. Component
  files feed the graph as importers but are never themselves flagged as dead.

### Added

- Single-file-component imports now feed the shared code graph, so `impact`,
  `coupling`, `hotspots`, and `search` see `.astro`, `.vue`, and `.svelte`
  imports in addition to dead-code analysis.
- Dead-code findings append a coverage caveat that names code files the analyzer
  could not parse (no language adapter) when those files could plausibly import
  the flagged module, so "nothing imports this file" is no longer asserted when
  reachability could not be fully determined. Findings stay unqualified when
  coverage is complete.

## [5.0.2]

2026-07-14 - "Dependency-Intent Scope Patch"

### Fixed

- `prove --intent` contracts for dependency or tooling version changes (for
  example "upgrade projscan to 5.0.1") now place `package.json` and
  `package-lock.json` in `allowedFiles` instead of `forbiddenFiles`, so an
  upgrade contract no longer blocks its own intent. Unrelated intents keep the
  manifests forbidden by default.
- Harness-evidence classification now normalizes leading `./` prefixes and
  backslash separators before matching, so externally supplied changed-file
  paths (MCP, imported proof) are recognized as sanctioned `.agentloop/` and
  `.agentflight/` writes the same way contract glob patterns are. Changed files
  are also normalized and de-duplicated at intake, so a single harness write can
  no longer be counted twice in scope drift.
- Team Proof Recipe `forbiddenFiles` entries now receive the same harness-path
  guard as Proof Contract `forbiddenFiles`, so a recipe forbidding
  `.agentloop/**` or `.agentflight/**` no longer flags sanctioned harness
  evidence as forbidden scope drift.

## [5.0.1]

2026-07-13 - "Baseframe Suite Interop Patch"

### Fixed

- Proof Receipts now classify writes under sibling Baseframe harness
  directories (`.agentloop/`, `.agentflight/`) as informational harness
  evidence instead of forbidden scope drift, so AgentLoopKit and AgentFlight's
  sanctioned mid-session writes no longer block `prove --changed` or flip
  `review-gate` to `stop`. Auto-generated Proof Contracts stop listing those
  directories in `forbiddenFiles`, and receipts ignore such entries in
  contracts saved by older versions.
- Proof Ledger matching now normalizes package-runner prefixes (`npx`,
  `npm exec`, `pnpm exec`/`dlx`, `yarn exec`/`dlx`, `bunx`, and
  `node_modules/.bin/`), so `npx projscan assess --mode fix-first --format
  json` satisfies a required `projscan assess --mode fix-first --format json`
  instead of reporting `missing proof-command`. Ledger rows recorded by older
  versions are re-normalized at read time.

## [5.0.0]

2026-07-06 - "Proof-First Review Loop"

### Added

- Added `--bootstrap-contract` to `projscan proof-broker` so reviewers can
  explicitly mint the next scoped Proof Contract, then immediately pivot into
  the post-bootstrap proof loop without running proof commands implicitly.
- Added `--bootstrap-contract` to `projscan review-gate` with the same explicit
  contract-write behavior and reviewer follow-up guidance.
- Added shared bootstrap metadata to Proof Broker and Review Gate JSON and
  embedded Markdown outputs so console, JSON, and PR-comment surfaces all
  report the same contract-write result.

### Changed

- Upgraded the repo-local AgentLoopKit workflow to `agentloopkit@0.47.1` and
  refreshed repo guidance, task flow, verification, handoff, and reviewer
  evidence around the newer loop idioms.
- Proof Broker and Review Gate now surface the bootstrap result in their
  Markdown handoff output instead of keeping bootstrap state as CLI-only text.
- The repo's proof-phase release posture now has an explicit, task-scoped exit
  path for the approved 5.0.0 cut instead of a blanket no-release stop.

## [4.18.0]

2026-06-29 - "Proof Broker, PR Passport, and Review Gate"

### Added

- Added `projscan review-gate` for a reviewer-readiness gate over Proof Broker
  and Agent Change Passport evidence, with status, allow-review decision, proof
  debt, recontract guidance, required reviewers, next commands,
  PR-comment Markdown, and CI failure switches.
- Added `.projscan/review-gate.json` and
  `.projscan/review-gates/<name>.json` artifact writes with traversal, symlink,
  and unrelated-file overwrite guards.
- Added exported `computeReviewGate()` plus Review Gate report, decision,
  proof-debt, recontract, artifact, and PR-comment TypeScript types.
- Added MCP tool `projscan_review_gate`, bringing the MCP server to 51 tools.
- Added `projscan proof-broker` to broker Agent Change Passport evidence into
  PR Passport Markdown with reviewer action, required proof, proof gaps,
  required reviewers, risky changed files, next commands, and artifact paths.
- Added exported `computeProofBroker()` plus Proof Broker report, proof row,
  gap, and PR Passport TypeScript types.
- Added MCP tool `projscan_proof_broker`.

### Changed

- Updated README, guide, website prompt, stability docs, MCP Registry metadata,
  and public count tests for Review Gate.
- Review Gate reuses Proof Broker, Agent Change Passport, Proof Contract, Proof
  Receipt, Proof Replay, Proof Sufficiency, and Team Proof Recipes without
  executing proof commands.
- Updated README, guide, website prompt, stability docs, MCP Registry metadata,
  and public type tests for the Proof Broker workflow.
- Proof Broker reuses Proof Contract, Proof Receipt, Proof Replay, Proof
  Sufficiency, Team Proof Recipes, and Agent Change Passport reviewer-action
  logic without executing proof commands.

## [4.17.0]

2026-06-27 - "Agent Change Passport and Live Guard"

### Added

- Added `projscan passport` to package a Proof Contract and Proof Receipt into
  one local Agent Change Passport with boundary, changed files, proof replay,
  Proof Sufficiency, reviewer action, and next commands.
- Added `.projscan/passport.json` and `.projscan/passports/<name>.json` artifact
  writes with traversal, symlink, and unrelated-file overwrite guards.
- Added `projscan guard` to check the current working tree against a saved Proof
  Contract and report clear, attention, drift, or blocked states. The command
  supports `--watch` and `--fail-on-drift`.
- Added exported `computePassport()` and `computeGuard()` TypeScript APIs plus
  Agent Change Passport and guard report types.
- Added MCP tool `projscan_passport`, bringing the MCP server to 49 tools.

### Changed

- Updated README, guide, website prompt, and MCP Registry metadata for the
  passport and guard workflow.
- `projscan passport` can attach Baseframe assessment evidence when called with
  `--task-id <id> --emit-baseframe`.

### Security

- Passport writes stay local, use atomic writes, reject traversal and symlink
  output paths, and refuse to overwrite files that are not Agent Change
  Passports.

## [4.16.0]

2026-06-26 - "Baseframe Suite Assessment Export"

### Added

- Added `projscan assess --intent <text> --task-id <id> --emit-baseframe`
  to write `.baseframe/evidence/<task-id>/projscan-assessment.json`.
- Added the exported `createBaseframeAssessment()` TypeScript API and
  Baseframe v1 assessment and workflow manifest types.
- Added Baseframe Suite v1 integration docs and an AgentLoopKit-consumable
  assessment fixture.

### Changed

- `projscan assess --output <path>` now supports explicit ProjScan-owned
  Baseframe assessment output paths.
- `.baseframe/agent-workflow.json` is created or updated with relative paths
  while preserving AgentLoopKit, AgentFlight, and unknown manifest fields.

### Security

- Baseframe assessment writes validate task IDs, reject traversal paths and
  symlinked Baseframe directories, use atomic writes, and refuse to overwrite
  unrelated artifacts.

## [4.15.0]

2026-06-25 - "Proof Replay Trust Loop"

### Added

- Added richer Proof Replay receipts with timeline events, changed-after-proof
  files, replay command, receipt fingerprint, and proof sufficiency status.
- Added Team Proof Recipes through `.projscanrc.json` `proofRecipes`, letting
  teams require path-matched proof commands, reviewers, and forbidden files for
  sensitive areas.
- Added Proof Sufficiency reporting for strong, adequate, weak, missing, stale,
  and failed proof across changed risk surfaces.

### Changed

- `projscan evidence-pack --pr-comment` now includes proof replay, proof
  sufficiency, recipe gaps, required reviewers, changed-after-proof files, and
  receipt fingerprints when a Proof Receipt is available.
- Updated README, guide, stability docs, decisions, and website prompt for the
  4.15.0 proof replay trust loop.
- Split proof, start, adoption, workplan, and intent-routing internals into
  smaller focused helpers with architecture tests.

### Security

- Proof Contract and Proof Ledger reads now reject symlink escapes.
- Proof log redaction covers more standalone token and private-key shapes.
- Saved Mission Control scripts reject shell control syntax before running proof
  commands.

### Fixed

- Kept release and MCP Registry metadata aligned with package version `4.15.0`.
- Hardened slow proof replay tests against full-suite contention.

## [4.14.0]

2026-06-24 - "Executed Proof Runner"

### Added

- Added `projscan prove --run -- <command...>` to execute an explicit local
  proof command, capture exit code and duration, write a redacted proof log
  under `.projscan/proof-logs/`, and append a `prove-run` Proof Ledger row.
- Added `--run-timeout-ms <ms>` for bounded proof-command execution.
- Added executed-proof Markdown output so reviewers can see command, source,
  status, exit code, duration, log path, changed-file fingerprint, and Verified
  Workflow without parsing JSON.
- Added start routing for agent-permission intents such as
  `projscan start --intent "is my agent allowed to change billing retry logic?"`,
  sending those workflows directly to `projscan prove`.

### Changed

- Updated the daily proof path to `start -> prove -> run -> changed`.
- Kept `projscan prove --record-command` for imported CI or external evidence,
  while docs now prefer `--run` when projscan should execute the local command.
- `prove --changed` now replays executed `prove-run` rows through the same
  passed, missing, failed, partial, and stale proof receipt logic.
- Local `.projscan/` proof artifacts no longer count as scope drift in Proof
  Receipts.

### Security

- `projscan prove --run` executes the supplied command vector with shell
  execution disabled and redacts captured proof output before saving summaries
  or logs.

## [4.13.0]

2026-06-24 - "Proof Replay"

### Added

- Added `projscan prove`, an executable Proof Contract workflow that creates
  allowed-file scope, forbidden-file scope, risky contracts, likely tests,
  proof commands, rollback notes, confidence, evidence gaps, Trust Memory
  signals, and reviewer guidance before editing.
- Added `projscan prove --record-command "<command>" --exit-code <code>` for
  local Proof Ledger rows with command, duration, changed-file fingerprint,
  redacted output summary, and optional log path.
- Added `projscan prove --changed` Proof Receipts that validate the current
  working tree against the saved contract and local ledger, then report scope
  drift, forbidden touches, proof status, stale proof, failed proof, risk delta,
  reviewer decision, and commit readiness.
- Added MCP tool `projscan_prove`, bringing the MCP server to 48 tools.

### Changed

- Mission Control proof scripts now append local Proof Ledger rows while they
  run the existing proof queue.
- `projscan evidence-pack --pr-comment` now includes the latest Proof Receipt
  summary when a contract and ledger are available.
- Trust Memory feedback now records proof outcomes such as accepted, rejected,
  reverted, suppressed, and noisy, then feeds those outcomes into future Proof
  Contract confidence.
- Updated README, guide, website prompt, screenshots, and terminal demos for
  the Proof Replay workflow.

### Fixed

- Constrained custom Proof Ledger paths to the project root so wrappers and MCP
  callers cannot write proof records outside the scanned repository.

## [4.12.1]

2026-06-22 - "Simulator Precision Patch"

### Fixed

- Tightened `projscan simulate --plan` candidate ranking so short filenames
  such as `s.ts` do not match broad plan text by single-letter substring.
- Filtered generated agent/cache paths and weak planning terms from simulator
  term-overlap evidence, so logs or proof artifacts do not appear as likely
  files when the plan names no concrete repo target.

## [4.12.0]

2026-06-22 - "Proof Cards V2 Daily Trust Loop"

### Added

- Added Proof Cards V2 evidence fields: evidence strength, confidence reason,
  evidence gaps, ranking reasons, Trust Memory context, and AgentLoopKit-ready
  handoff packets.
- Added `projscan assess --feedback <path>` so local reviewer feedback,
  accepted recommendations, noisy findings, false positives, and suppressions
  can affect future Proof Card ranking and confidence.
- Added simulator alternatives for `projscan simulate --plan`, including
  bounded extraction, regression test first, leave unchanged, and a recommended
  option based on risk reduction versus blast radius.

### Changed

- Routed `projscan start --intent "is this safe to commit?"` through
  `projscan assess --mode fix-first` as the primary daily safe-commit action,
  while keeping preflight as proof.
- Expanded assess Markdown and simulate console output so engineers can see
  trust evidence and the recommended simulator option without opening JSON.
- Updated README and guide content with the proof-first trust loop and a local
  architecture diagram.

### Fixed

- Removed a duplicate preflight scan from `projscan assess` by reusing the
  before-commit preflight verdict already carried by bug-hunt evidence.

## [4.11.1]

2026-06-22 - "Proof Cards README Media"

### Changed

- Added a dedicated Proof Cards screenshot to the README so the proof-first
  `projscan assess` and `projscan simulate` workflow has visible evidence in
  the public package page.
- Regenerated README screenshots so the Mission Control media shows the current
  47-tool MCP surface.
- Updated website handoff guidance to point the 4.11 proof-first story at
  immutable `v4.11.1` media URLs.

## [4.11.0]

2026-06-21 - "Proof-First Engineering Command Center"

### Added

- Added `projscan assess`, a proof-first assessment workflow that answers what
  is risky, why it matters, what to fix first, how to fix it safely, which
  commands prove it, what risk the fix removes, and whether the repo is ready
  to ship.
- Added Proof Cards with local evidence, impact, safe change shape,
  verification commands, confidence, feedback or suppression paths, and risk
  delta.
- Added `projscan simulate --plan "<change plan>"`, a read-only risk delta
  simulator that predicts likely touched files, affected tests, contract
  surfaces, rollout steps, proof commands, and before/after risk.
- Added MCP tools `projscan_assess` and `projscan_simulate` so agents can use
  the same proof-first workflows through the 47-tool MCP server.

### Changed

- Updated hotspot Proof Cards to point refactor-style fixes toward
  `projscan simulate` before editing.
- Updated README, guide, stability policy, registry metadata, and website
  update guidance around the proof-first command center direction.

### Fixed

- Fixed simulator false confidence where vague plans could inherit quality or
  graph evidence without matching a concrete file or symbol.
- Fixed simulator dotfile matching so files such as `.gitignore` cannot match
  every plan through an empty basename.
- Tightened likely-test ranking so simulator output prefers direct matching
  tests instead of broad same-directory or alphabetical noise.

## [4.10.0]

2026-06-21 - "Trustworthy Daily Engineering Gates"

### Added

- Added targeted suppressions for noisy findings, including config-level
  suppressions and inline ignore directives with reasons.
- Added `failOn` severity floors, full CI issue locations/details, and score
  breakdowns so teams can tune gates without hiding real defects.
- Added feedback-intake routing for false positives, install warnings,
  docs-overclaim notes, and workflow-focus feedback so reviewer reports become
  actionable follow-up work.

### Changed

- Split intent-router keyword weights into focused modules for search,
  regression, workflow, trust feedback, file impact, architecture, dependency,
  security, and operational routing.
- Calibrated bug-hunt, hotspot, quality-scorecard, and release-readiness
  wording so cautions separate concrete fixes from manual review gates.
- Tightened dogfood proof commands, file inspection next actions, release
  summary lookup, and no-publish release-readiness routing.

### Fixed

- Fixed git setup diagnostics, project-memory git-status hygiene, first-party
  `prepare` lifecycle noise, generated command shell escaping, and npm pack JSON
  parsing.
- Fixed change-planning, change-summary, AI-review, install-warning, and
  feedback intents so Start routes each prompt to the intended proof workflow.
- Split oversized router/start tests so the release suite stays reliable under
  the normal full `npm run test` gate.

## [4.9.3]

2026-06-20 - "README And Demo Refresh"

### Changed

- Reworked the README around install, three daily workflows, MCP setup, command
  map, and the local-first trust model so the documentation matches the
  demonstrated workflow.
- Regenerated Playwright screenshots and VHS terminal demos from current CLI
  output for the Mission Control and Mission Proof flows.
- Updated website release guidance and raw media URLs for the 4.9.3 tag.

### Fixed

- Removed stale version-specific README guidance and oversized narrative sections
  that made the docs sound broader than the proven daily workflows.

## [4.9.2]

2026-06-19 - "Trust Patch And Release Readiness"

### Added

- Added feedback-intake classification so reviewer notes can turn into
  fix-candidate evidence instead of staying in chat.
- Added Daily PR Workflow evidence to approval comments so teams see context,
  gate, fix-first, review-packet, and feedback commands in one place.

### Changed

- Compact `### Developer Feedback` in evidence-pack PR comments to three
  reviewer actions: record usefulness, minutes saved, and noisy or false-positive
  signals.
- Rank preflight cautions into fix-now, review-only, and manual-signoff buckets
  so release comments avoid mixing concrete blockers with human review gates.
- Overlap independent preflight evidence collection to reduce local preflight
  runtime without changing the report schema.

### Fixed

- Fixed unused-export false positives for TypeScript path aliases, local package
  aliases, and Next.js App Router framework entrypoints.
- Fixed Start, workplan, handoff, CLI shortcut, and MCP resume proof commands so
  before-edit gates use `projscan preflight --mode before_edit --format json`
  instead of the ambiguous generic preflight command.
- Updated release-readiness fixtures so the full source test suite validates the
  current compact feedback and explicit-proof behavior before publishing.

## [4.9.1]

2026-06-19 - "Release CI Compatibility"

### Changed

- Aligned CI with the current Vitest/Vite source test harness by running full
  source tests on Node 20, 22, and 24.
- Added a separate Node 18 packed-install smoke job so published-package
  compatibility remains covered without running the Node 20+ source harness.
- Updated README and website release guidance to describe the 4.9.1 release
  candidate and the current CI support boundary.

### Fixed

- Fixed the 4.9.0 release-candidate CI blocker where the Node 18 source-test
  leg failed before tests started because Vitest's Rolldown dependency imports
  `node:util.styleText`, which is not exported by Node 18.

## [4.9.0]

2026-06-18 - "Daily Workflow Proof Hardening"

### Added

- Added Daily Workflows output to `projscan start` so agents see before-edit,
  handoff, and release-candidate proof commands before the wider command
  catalog.
- Added visible `privacy-check --offline` support so the CLI help exposes the
  local-only trust boundary.
- Added release-train caution actions that separate read-only release review
  from tag, publish, deploy, push, merge, and version-bump actions.

### Changed

- Focused Start console output around ready commands, proof queues, handoff
  prompts, and review gates while removing duplicate ready-action sections.
- Calibrated bug-hunt and preflight wording so large release trains report
  manual sign-off as review work when no concrete health, supply-chain, plugin,
  taint, or dataflow blocker remains.
- Updated README copy and regenerated Playwright/VHS media so trust, network,
  and dependency claims match demonstrated workflows.
- Split Start intent routing, search target catalogs, bug-hunt report assembly,
  and package-target extraction into smaller modules.

### Fixed

- Fixed global install parser warnings by keeping tree-sitter grammar packages
  out of runtime dependencies.
- Fixed stale Start handoff console expectations after duplicate ready sections
  were removed.
- Fixed install-warning, handoff-readiness, Python upgrade coverage, and
  improvement-planning intents so they route to the right local proof workflow.

### Security

- Local-first trust wording now names the explicit network-capable paths:
  `audit`, registry checks, opt-in telemetry, and optional semantic model
  downloads.
- Release-candidate proof remains read-only until an explicit reviewer action
  approves tagging, publishing, deploying, pushing, merging, or version bumps.

## [4.8.0]

2026-06-18 - "Agent Research And Release Hardening"

### Added

- Added SvelteKit request-source coverage for `RequestEvent` handlers, hooks,
  URL reads, params, cookies, and request body/header access in
  framework-gated dataflow analysis.
- Added clearer agent brief merge-order hints and coordination proof paths so
  parallel-agent handoffs carry the local evidence behind merge sequencing.
- Added user and team persona research notes for platform owners, security
  reviewers, agent-orchestrating engineers, and OSS adopters.

### Changed

- Split Mission Control route criteria, public start types, framework source
  resolution, plugin loading/runtime helpers, telemetry storage/flushing, review
  computation, preflight reports, code graph indexing, AST parse results, and
  HTML reporters into focused modules.
- Updated build-next and no-release continuation routing so autonomous
  improvement prompts produce bounded workplans without unlocking release,
  publish, deploy, push, merge, or version-bump actions.
- Improved scoped evidence routing so shareable redacted evidence prompts can
  infer top-level directory scopes such as `tests`.

### Fixed

- Fixed Python dependency evidence for numeric-looking package names, Poetry
  dependency source lines, nested requirements, and nested constraints.
- Fixed SvelteKit dataflow coverage and the suite structure guard so the new
  fixtures stay focused under the architecture threshold.
- Fixed coordination dirty-worktree evidence wording and preflight coordination
  proof paths for clearer release-scale review packets.

### Security

- SvelteKit request-source additions remain framework/import/handler gated with
  focused false-positive coverage.
- Scoped evidence routing remains local-only and path-redacted; it does not add
  telemetry, network calls, or secret-value reads.
- No-release continuation routing keeps release, publish, deploy, push, merge,
  and version-bump actions blocked until an explicit release task is active.

## [4.7.0]

2026-06-17 - "Roadmap Validation And Release Readiness"

### Added

- Added Remix route request-source coverage for `request` body readers,
  headers, URL, signal, and params in framework-gated dataflow analysis.
- Added local Python requirements include traversal for `-r` requirement files
  and `-c` constraint files so upgrade previews can use split requirements
  layouts without network access.
- Added release-train roadmap routing and read-only roadmap preview evidence for
  build-next product-planning prompts.

### Changed

- Extracted dataflow traversal, dataflow risk assembly, plugin manifest
  validation, file-inspection report assembly, fix-suggest previews, search
  index helpers, release evidence shaping, and bug-hunt preflight/hotspot
  findings into focused modules.
- Simplified telemetry command categorization and flush orchestration while
  preserving explicit opt-in, no-network, queueing, and sender behavior.
- Split Python lockfile, framework dataflow, intent router, preflight, MCP, and
  start coverage into focused suites with architecture guards for high-risk
  entrypoints.

### Fixed

- Fixed build-next docs and legacy intent-router tests to match the accepted
  release-train roadmap route.
- Fixed telemetry review false positives by keeping no-network env checks out
  of the command-recording path that reaches queue cleanup.
- Fixed release-readiness blocker handling so large-train warnings are reported
  as manual sign-off cautions when no concrete taint, dataflow, health, plugin,
  or supply-chain defects remain.

### Security

- Framework source additions remain handler/import gated with false-positive
  fixtures.
- Python requirements include traversal stays local to scanned files and does
  not read secrets, expand telemetry, or add network calls.
- Telemetry refactors preserve explicit opt-in and no-network behavior.

## [4.6.0]

2026-06-17 - "Agent Coordination And Routing Hardening"

### Added

- Added framework-gated request-source coverage for Next `nextUrl`, Hono URL
  reads, Express URL reads, Koa URL reads, and Fastify URL reads in dataflow
  analysis.
- Added coordination evidence to agent hints so multi-agent workflows can show
  the concrete local command path behind coordination decisions.
- Exported code graph result types for public consumers.

### Changed

- Split the largest Mission Control start, intent router, review, CLI, and MCP
  test surfaces into focused suites while preserving public behavior.
- Decomposed intent routing, code graph parsing/indexing, release evidence,
  Python/npm upgrade preview, CLI config/reporting, and MCP transport helpers
  into smaller modules.
- Reduced `tests/core/start.test.ts` from a very large routing matrix to a
  small default/workspace/ownership/coupling suite with focused companion files.

### Fixed

- Fixed MCP watch IDs to use UUIDs and ignored MCP request notifications that
  are not actionable server work.
- Fixed no-release continuation and agent harness proof intents so they route
  to the expected local workflow evidence.
- Fixed Python upgrade evidence selection when npm install evidence is absent.
- Fixed scoped dependency workspace path redaction and path-safe file inspection
  issue links.
- Fixed unresolved review head refs and inspector purpose false positives.

### Security

- Expanded framework request-source detection remains import/handler gated and
  fixture-backed to avoid broad lookalike matches.
- Scoped dependency redaction remains local-only and does not add telemetry,
  network calls, or secret-value reads.

## [4.5.0]

2026-06-16 - "Review-Ready Intelligence Train"

### Added

- Added a post-4.4 release-train catalog so `projscan release-train` defaults to the current 4.5.x through 4.9.x product lines for 4.4.x and newer projects.
- Added adoption workflow docs for agent orchestration, package ownership, custom policy plugins, swarm coordination, and shareable evidence controls.
- Added scoped and redacted evidence export controls for `analyze`, `doctor`, and `ci`: `--report-policy`, `--report-scope`, `--redact-paths`, and reusable `.projscanrc` `reportPolicies` presets.
- Added offline Python upgrade previews for `projscan upgrade` and MCP `projscan_upgrade`, including manifest declarations, Poetry lockfile and pinned-requirements current-version evidence, drift, source lines, and importers.
- Added framework-gated Fastify and Koa request-source detection for dataflow, with qualified member reads and false-positive fixtures.

### Changed

- Updated README, Guide, Stability, and roadmap docs to reflect Python upgrade support, scoped evidence exports, adoption examples, and post-4.4 planning.
- Included the new adoption example docs in the npm package contents.
- Extracted Mission Control start next-action assembly into a focused helper while preserving public behavior.

### Fixed

- Fixed taint internal function identity so multiple same-named inline handlers in one file do not overwrite each other during flow traversal.
- Fixed stale roadmap text that still described validating 3.6 and preparing 4.0 after those lines had already shipped.

### Security

- Scoped/redacted report controls remain local-only and do not add network calls, telemetry, or secret-value reads. Redaction replaces paths with stable per-report labels for shareable review artifacts.

## [4.4.0]

2026-06-16 - "Agent Release Harness"

### Added

- Added repo-local AgentLoopKit and AgentFlight development harnesses so agent work can use task contracts, verification evidence, and local handoffs through `npm exec agentloop -- ...` and `npm exec agentflight -- verify`.
- Added Mission Control start guidance that surfaces existing AgentLoop and AgentFlight harness commands as read-only proof/coordination hints when their repo files are present.
- Added team and user personas plus research notes in `docs/PERSONAS.md` so agent decisions have an explicit review frame for platform owners, security reviewers, agent-orchestrating engineers, and OSS adopters.
- Added public-type module coverage and a `typecheck:public-types` gate for focused package entrypoint contract checks.

### Changed

- Split large Mission Control, CLI registration, MCP payload, reporter, public-type, and review public-surface code into focused modules while preserving the existing CLI, MCP, and package entrypoint surfaces.
- Updated product-planning and improvement intents so broad "build next" and "improve next" prompts route to bug-hunt/action planning instead of generic orientation.
- Clarified bug-hunt, release-train, evidence-pack, and review wording so release-scale queues are described as manual sign-off actions when they are not concrete code defects.
- Upgraded the dev test infrastructure from Vite 6 to Vite 8, which is supported by the existing Vitest 4 range and removes the vulnerable esbuild dev chain from the install graph.

### Fixed

- Fixed same-SHA dirty-worktree review so local staged, unstaged, and untracked changes are still reviewed instead of returning an empty no-change result.
- Fixed directory-only changed paths in verification guidance so they no longer create false direct-test confidence.
- Fixed preflight-derived bug-hunt routing so release sign-off findings carry bounded, review-useful changed-file context and prioritize package/source/test files ahead of runtime evidence directories.
- Fixed public-review contract-change detection so internal helper exports are not mislabeled as public API while entrypoint re-exports remain visible.

### Security

- Cleared the release `npm audit` gate by updating Vite to `^8.0.16` and refreshing transitive protobuf packages to non-vulnerable versions with install scripts disabled during the audit fix.

## [4.3.1] - 2026-06-10 - "Mission Proof Polish"

### Added

- Added paste-ready Markdown Mission Proof reports, saved report output, local baseline helpers, newest/all-bundle selection, attention filters, and one-line proof summaries for release and CI handoffs.
- Added reproducible VHS terminal demos for Mission Control and Mission Proof, plus `npm run docs:demos` and `npm run docs:assets` so release media can be regenerated from checked-in scripts.

### Fixed

- Fixed Markdown `mission-proof --list` output so it includes totals and copyable resume/proof commands.
- Updated README, guide, website prompt, and npm package contents so the 4.3.1 release carries the new proof workflow media.

## [4.3.0] - 2026-06-10 - "Mission Outcome Loop"

### Added

- Added `projscan start --mission <dir>` and MCP `projscan_start` `mission_dir` input so agents can resume from a saved Mission Control bundle and include proof outcome in the start report.
- Added `missionControl.outcome` with proof status, command counts, reruns, failed command details, review decisions, remaining work, and a version-candidate recommendation.
- Added `projscan mission-proof` to summarize local Mission Control proof across one or more bundles and compare it with an optional manual baseline JSON file.

### Changed

- Start handoff prompts now include saved proof evidence when a mission bundle is supplied, so the next agent starts from the latest pass/fail state instead of rereading the full mission.
- Clarified public language support copy as 11 AST adapters covering 12 named languages, keeping README, website prompt, and MCP Registry wording aligned.

## [4.2.0] - 2026-06-10 - "Mission Control Handoffs"

### Added

- Added `missionControl.executionPlan` to `projscan start` / MCP `projscan_start`: a phased, machine-readable plan with ready commands, blocked inputs, follow-up steps, proof commands, and done criteria derived from Mission Control.
- Added `missionControl.runbook`, a compact Markdown handoff with ready commands, blocked inputs, proof commands, and done criteria for agents or humans continuing the task.
- Added step dependency metadata (`dependsOn`, `blockedBy`, `unlocks`) to Mission Control execution-plan steps so agents can tell which ready command or input unlocks each blocked follow-up.
- Added `missionControl.executionPlan.cursor`, a direct pointer to the next ready command, blocked input, proof command, or done criterion so agents do not need to traverse the full phase graph.
- Added the execution cursor to `missionControl.handoff.currentStep` and `missionControl.runbook.currentStep`, plus a `Current Cursor` section in Markdown runbooks.
- Added `missionControl.resume`, copied into handoff and runbook payloads, with a runnable command block or instruction plus a compact resume prompt.
- Added resolved `resume.unlocks` / `resume.blockedBy` references so resumed agents can see labels and instructions for the steps unlocked or blocking the current cursor.
- Added a resume-aware `missionControl.handoffPrompt` so the smallest copyable handoff starts from the current cursor and includes labeled unlocks, blockers, done criteria, and ready proof.
- Added optional `missionControl.resume.toolCall` so MCP agents can call the current cursor step directly without reverse-engineering CLI commands.
- Added optional `missionControl.resume.followUps` so resumed agents can see the placeholder follow-up templates unlocked by the current step without traversing the full execution plan.
- Added optional `missionControl.resume.inputBindings` so resumed agents can map placeholders like `<symbol-from-search>` to unlocked input steps before calling follow-up templates.
- Added optional `missionControl.resume.checklist`, an ordered resume task card with the current command, inputs, follow-ups, remaining proof commands, and done criteria.
- Added optional `missionControl.resume.remainingProofItems`, a complete ordered proof queue with step ids, status, commands, and optional MCP tool calls.
- Added optional `missionControl.resume.remainingProofCommands` so handoff prompts and agents can run proof that remains after the current resume command without duplicating work.
- Added optional `missionControl.resume.remainingProofToolCalls` so MCP agents can run mapped remaining proof steps directly without reverse-engineering CLI commands.
- Added `missionControl.taskCard`, exposing the paste-ready Mission Task Card Markdown to JSON and MCP clients.
- Added `missionControl.reviewGate`, a structured stop-and-review boundary with approval checklist, evidence commands, and Markdown for JSON and MCP clients.
- Added `missionControl.reviewGate.worktree`, carrying current worktree availability, changed-file count, base ref, visible files, and a human summary into review-gate handoffs.
- Added `missionControl.reviewGate.proof`, carrying the remaining proof queue into stop-and-review handoffs.
- Added `missionControl.reviewGate.doneWhen`, carrying mission success criteria into stop-and-review handoffs.
- Added `missionControl.reviewGate.decisions`, a structured reviewer decision menu for approving another slice, requesting changes, or reviewing a version candidate without publishing.
- Added copyable `reply` text to `missionControl.reviewGate.decisions` so reviewers can approve another slice, request changes, or request a version-candidate review without inventing permission wording.
- Added reviewer replies to the default `projscan start` review-gate output and saved mission bundle `README.md` files, so first-open review surfaces show the copyable approval text.
- Added the Mission Review Gate stop condition and reviewer reply choices to `missionControl.handoffPrompt`, `--handoff-prompt`, and saved `handoff-prompt.txt` so copy-only handoffs keep the no-release boundary.
- Added `projscan start --review-replies` and saved `review-replies.txt` mission bundle files so reviewers can copy approval or change-request replies without opening Markdown or JSON.
- Added `projscan start --review-gate-json` and saved `review-gate.json` mission bundle files so agents can read the full review packet without parsing full handoff JSON.
- Added `missionControl.reviewGate.policy`, a machine-readable approval boundary listing actions blocked until review: another slice, release, publish, deploy, push, merge, and version bump.
- Added `projscan start --review-policy` and saved `review-policy.json` mission bundle files so agents can read the review approval boundary without parsing full handoff JSON.
- Added `projscan start --shortcuts-json` and saved `shortcuts.json` mission bundle files so agents can discover shortcut commands without parsing console text.
- Added `projscan start --shortcuts`, a console index of copyable Mission Control shortcut commands for the current intent.
- Added `projscan start --mission-script` and saved `mission.sh` mission bundle files for running the current cursor command and remaining proof queue from one shell script.
- Added saved mission bundle `proof-logs/status.jsonl`; saved `mission.sh` writes current-command and proof-command logs plus exit-code rows under `proof-logs/`.
- Added saved mission bundle `proof-logs/run-report.md`; saved `mission.sh` now refreshes a Markdown pass/fail proof report with log links and review gate commands.
- Added saved mission bundle `proof-logs/summary.json`; saved `mission.sh` now records `not_run`, `running`, `passed`, or `failed` mission state for wrappers and agents.
- Added `nextAction` to saved mission bundle `proof-logs/summary.json` so agents can read the next command without parsing `status.sh` output.
- Added saved mission bundle `status.sh`, an executable status gate for `proof-logs/summary.json` with CI-friendly exit codes.
- Added saved mission bundle `review.sh`, an executable review surface that prints mission status, review gate text, run report evidence, review commands, and reviewer reply choices.
- Added quick commands to saved mission bundle README files so developers can run `./mission.sh`, `./status.sh`, and `./review.sh` without scanning the manifest.
- Added next-action guidance to saved mission bundle `status.sh` output so not-run, running, failed, and passed states point to the next command.
- Added `quickCommands` to saved mission bundle manifests so agents can read the `./mission.sh`, `./status.sh`, and `./review.sh` workflow without parsing README Markdown.
- Added `projscan start --handoff-prompt`, a console shortcut that prints only the concise Mission Control handoff prompt for piping or copy/paste.
- Added `projscan start --next-command`, a console shortcut that prints only the current runnable Mission Control cursor command.
- Added `projscan start --next-tool-call`, a console shortcut that prints only the current Mission Control cursor MCP tool call as compact JSON.
- Added `projscan start --ready-tool-calls`, a console shortcut that prints the current cursor and remaining MCP-callable proof queue as compact JSON.
- Added `projscan start --proof-commands`, a console shortcut that prints only ready Mission Control proof commands.
- Added `projscan start --checklist`, a console shortcut that prints only the Mission Control resume checklist.
- Added `projscan start --resume-json`, a console shortcut that prints only the structured Mission Control resume object.
- Added `projscan start --handoff-json`, a console shortcut that prints only the structured Mission Control handoff object.
- Added `projscan start --save-mission <dir>`, which writes a Mission Control handoff bundle with a quickstart README, next-step command and MCP-call files, copyable handoff/resume prompt files, Markdown, JSON, proof commands, and a manifest.
- Added `projscan start --runbook`, a console shortcut that prints only the Mission Control Markdown runbook.
- Added `projscan start --task-card` and `task-card.md` in saved mission bundles for paste-ready PR, issue, and handoff checklists.
- Added `projscan start --review-gate` and `review-gate.md` in saved mission bundles so agents can finish the current mission, report proof, and wait for approval before another slice, release, publish, or deploy.
- Added the same review gate to `missionControl.handoff.reviewGate`, `--handoff-json`, saved `handoff.json`, and default console output.

### Changed

- `projscan start --intent "<goal>"` console output now includes an `Execution Plan` section so humans can scan the same phase model agents receive over MCP.
- `projscan start --intent "<goal>"` console output now includes a `Run Cursor` section with the single current step, its command or input instruction, and any blockers or unlocks.
- `missionControl.executionPlan.currentPhase` now matches the execution cursor phase so agents do not see `next_action` while the runnable cursor is in `ready_now`.
- `missionControl.executionPlan.cursor` now includes MCP `tool` / `args` metadata when the current cursor step is callable, and console/runbook cursor sections render that MCP call.
- `missionControl.executionPlan` proof steps and `missionControl.resume.checklist` `run_proof` rows now include MCP `tool` / `args` metadata when a proof command is MCP-callable.
- `missionControl.handoff.readyProof.commands` now uses the resume remaining-proof queue when available, avoiding duplicate proof of the current cursor command.
- `missionControl.handoff.readyProof.toolCalls` now carries MCP-native remaining proof calls when available.
- `missionControl.handoff.readyProof.items` now mirrors the complete remaining-proof item queue, including CLI-only proof steps.
- Default console `Ready Proof` now renders the resume-aware remaining proof commands so it does not repeat the current cursor command.
- `projscan start --intent "<goal>"` console output now renders `Proof Queue` under `Ready Proof`, showing MCP-callable proof steps and CLI-only proof steps without requiring `--include-handoff`.
- `projscan start --intent "<goal>"` console output now renders a `Resume Checklist` task card with MCP-call annotations and CLI-only proof markers without requiring `--include-handoff`.
- `projscan start --intent "<goal>"` console output now renders the concise `Handoff Prompt` without requiring JSON or `--include-handoff`.
- Mission runbooks now render the concise handoff prompt as a dedicated `## Handoff Prompt` section.
- Mission task cards and runbooks now render the review-gate decision menu, so paste-ready handoffs show how a reviewer can approve another slice, request changes, or review a version candidate without publishing.
- Mission runbooks now render a `Proof queue` from remaining proof items, marking each step as MCP-callable or `CLI only`.
- Mission runbook `Resume checklist` rows now render inline MCP call annotations for callable checklist items and `CLI only` for unmapped proof commands.
- Mission task cards and runbooks now render a `Review Gate` section with approval and working-tree evidence steps.
- `projscan start --include-handoff` now prints an `Agent Runbook` section for the full Markdown handoff.

### Fixed

- Escaped `$` and backtick characters in generated `projscan start` shell commands so copied commands and saved `mission.sh` bundles treat freeform intent text as literal arguments.

## [4.1.0] - 2026-06-09 - "Mission Control"

### Added

- Added `projscan start --intent "<goal>"` Mission Control routing: inferred workflow mode, route confidence, matched keywords, ready actions, alternatives, done criteria, proof commands, and a compact handoff prompt.
- Expanded deterministic intent coverage across privacy, repo orientation, local setup, change planning, public contracts, file impact, package importers, ownership, PR evidence, release readiness, coordination, and session handoff workflows.
- Added local setup discovery for npm scripts, lint/typecheck, e2e, Storybook, Cypress, Playwright, Docker Compose, migrations, and seed/reset commands.
- Added Playwright-generated README screenshots for Mission Control and the intent/proof workflow, plus `npm run docs:screenshots` to regenerate them from `docs/demos/projscan-4-1-demo.html`.

### Changed

- `projscan route` now reports weighted confidence and matched keywords, making tool selection more explainable to agents and humans.
- `projscan semantic-graph` now supports targeted CLI lookups for imports, exports, importers, symbol definitions, and package importers.
- `projscan dependencies` now reports license summaries, copyleft risk, installed package sizes, and package importer guidance.
- Verification-oriented intents such as "which tests should I run?" now route to proof planning instead of generic regression planning, while failing/flaky/build questions still route to focused regression workflows.

### Fixed

- Await Project Memory recording so remembered session context is less likely to race with command completion.
- Await MCP close teardown so watcher/session cleanup is less likely to race with process shutdown.

## [4.0.0] — 2026-06-05 — "Consolidation"

> **Breaking.** The first major since 1.0. Two redundant tools deprecated in
> 3.8.0 are removed. Both have drop-in replacements — see
> [docs/MIGRATION-4.0.md](docs/MIGRATION-4.0.md). 47 → 45 MCP tools.

### Removed

- **`projscan_explain` (MCP) / `projscan explain` (CLI).** Use `projscan_file` / `projscan file` — a strict superset (same purpose/imports/exports, plus risk, ownership, churn, CC, coupling).
- **`projscan_graph` (MCP).** Use `projscan_semantic_graph` with a `query` (see Changed below).

### Changed

- **`projscan_semantic_graph` gains a `query` mode** that subsumes the removed `projscan_graph`: `{ query: { direction, file?, symbol?, limit? } }` answers a single targeted lookup (`imports`, `exports`, `importers`, `symbol_defs`, `package_importers`) instead of serializing the whole graph. With no `query` it returns the full v3 semantic graph as before — so existing callers are unaffected.

## [3.8.0] — 2026-06-05 — "Graceful Deprecations"

### Deprecated

- `projscan_explain` / `projscan explain` → use `projscan_file` / `projscan file` (a strict superset: same purpose/imports/exports plus churn, risk, ownership, and related health).
- `projscan_graph` → use `projscan_semantic_graph` (the stable v3 successor with the same nodes/edges behind a versioned contract).

  Both still work and are unchanged in 3.x; they are slated for removal in 4.0. Deprecated MCP tools carry a `[DEPRECATED …]` description prefix plus a structured `deprecated` field; the deprecated CLI command prints a one-line notice to stderr. See [docs/MIGRATION-4.0.md](docs/MIGRATION-4.0.md).

## [3.7.0] — 2026-06-05 — "Coordination Hardening"

### Added

- `projscan collisions --transitive` (and MCP `projscan_collision { transitive: true }`): opt-in multi-hop dependency overlap detection — flags when one worktree changes a file another worktree's change _transitively_ imports, with the `distance` (hops). The 1-hop default stays precise; `--max-distance` bounds the walk.
- `projscan coordinate --watch` (`--interval <seconds>`): re-evaluates swarm coordination on an interval and re-emits only when the state changes (console summary, or NDJSON with `--format json`) — a live coordination feed for long-running agent sessions.
- MCP `projscan_coordinate_watch` (`start` / `stop` / `list`): the MCP counterpart — polls the in-flight worktrees and emits a `notifications/projscan/coordination_changed` notification whenever the swarm state changes, so an agent can react to other agents' work without re-asking.

### Changed

- `projscan agent-brief` / `projscan_agent_brief` now surfaces a `swarm-coordination` hint when parallel worktrees are in flight — folding the collision / contended-claim / merge-order signal into the brief's `coordinationHints` so the next agent sees swarm state without a separate call. No-op for single-worktree repos.
- `projscan preflight` / `projscan_preflight` now includes a `coordination` evidence bucket and, when in-flight worktrees collide, a `coordination`-source reason — advisory only (raises `caution`, never a hard `block`). No-op for single-worktree repos, so existing verdicts are unchanged.

## [3.6.0] — 2026-06-05 — "Swarm Coordination"

### Added

- `projscan collisions` and MCP `projscan_collision`: detect change collisions across the repo's in-flight git worktrees (parallel agents). Flags same-file edits and dependency overlaps — where one worktree changes a file another worktree's change imports, via the import graph — before the branches merge. Local-first; needs at least two worktrees. First step of the 4.x agent-swarm coordination arc.
- `projscan claim` and MCP `projscan_claim`: advisory claims/leases over files, directories, or symbols, shared across the repo's git worktrees so parallel agents see who owns what. Adding a claim surfaces contention when another agent already holds an overlapping target; claims can carry a lease (`--ttl` / `ttl_seconds`) so a crashed agent's claim auto-expires, and `prune` clears expired leases. Claims list and release explicitly. Local-first.
- `projscan merge-risk` and MCP `projscan_merge_risk`: merge-risk preflight across in-flight worktrees — a safe integration order (merge the least-entangled branch first) and the files where conflict risk concentrates (changed by two or more worktrees). Builds on collision detection. Local-first.
- `projscan route` and MCP `projscan_route`: map a stated goal (e.g. "what breaks if I rename X", "coordinate parallel agents") to the right projscan tool with the exact call, or list the full capability catalog. A discovery entry point over the tool surface — deterministic keyword routing, no inference.
- `projscan coordinate` and MCP `projscan_coordinate`: one-call swarm coordination read that composes collisions, claims, and merge-risk into a `readiness` verdict (clear / caution / conflicted) with counts and the recommended integration order — the single entry point for the 4.x coordination arc.

### Fixed

- Semantic search now degrades to BM25 when the embedding model can't be loaded (offline, model-host rate limits, or a corrupt cache) instead of throwing, and a transient load failure no longer poisons the in-process model cache.

## [3.5.0] — 2026-06-04 — "Plugin Trust"

### Security

- `projscan fix` now installs dev tooling (ESLint, Prettier, Vitest) with `npm install --ignore-scripts`, so applying a fix in an untrusted repository can no longer execute that repo's `preinstall`/`postinstall`/`prepare` lifecycle scripts. The install also no longer goes through a shell.
- Local plugins now require explicit trust-on-first-use approval in addition to `PROJSCAN_PLUGINS_PREVIEW=1`: a plugin module only executes after you approve its exact bytes with `projscan plugin trust <name>`. If the module changes, it reverts to untrusted until re-approved. Untrusted plugins are still discovered and listed but never run.

### Added

- `projscan plugin trust <name>` / `projscan plugin trust --all` / `projscan plugin untrust <name>` to manage approved plugin modules. `projscan plugin list` and the MCP `projscan_plugin` list action now report a per-plugin `trust` status (`trusted` / `untrusted` / `changed`). Approving a plugin is a deliberate CLI action and is intentionally not exposed over the MCP server.

## [3.4.1] — 2026-06-04 — "Security Hardening"

### Security

- `projscan plugin test` now validates statically by default and imports/runs plugin code only when `--execute` or `--confirm-execute` is passed with `PROJSCAN_PLUGINS_PREVIEW=1` already set.
- MCP `projscan_workplan` `enable_plugins` now only requests plugin evidence when the server process already has `PROJSCAN_PLUGINS_PREVIEW=1`; preflight no longer mutates `PROJSCAN_PLUGINS_PREVIEW` internally.
- MCP `projscan_plugin validate` now rejects absolute paths, `..` traversal, and manifests outside `<root>/.projscan-plugins/` after realpath resolution.
- Cross-repo workspace graph now reads locally trusted registrations from `.projscan-cache/workspace.json`, ignores project-root `.projscan-workspace.json`, canonicalizes sibling repo paths, caps registered repos, and avoids unbounded trusted workspace graph scans.
- Upgraded Vitest to `^4.1.8` and changed the release gate to run a full dependency audit, including dev dependencies.

## [3.4.0] — 2026-06-04 — "Repo Understanding"

### Added

- Added `projscan understand`, a repo-comprehension command for working engineers that produces cited repo maps, runtime flow maps, contract maps, change-readiness guidance, and verification proof plans.
- Added MCP tool `projscan_understand` with `map`, `flow`, `contracts`, `change`, and `verify` views for agent-facing repo understanding.
- Added file/symbol-backed `claims`, `readFirst`, `entrypoints`, `boundaries`, `flows`, `contracts`, `changeReadiness`, `verification`, `risks`, `unknowns`, and exact next commands to the understand report.
- Added change-readiness output that ties an optional intent to blast radius, first safe edit, owner state, rollback command, and verification commands.
- Added verification tiers that separate minimal, focused, and full proof commands while surfacing source files without direct filename-matched tests.

### Changed

- Generated MCP tool manifest now includes 41 tools with `projscan_understand` as the repo-comprehension surface.
- Website update guidance now highlights repo understanding, cited claims, unknowns, change readiness, and verification maps as the primary 3.4.0 product story.

## [3.3.0] — 2026-06-03 — "Roadmap Evidence Polish"

### Added

- Added adoption proof gates and `marketValidation.nextProofStep` output so dogfood and trial reports identify the next missing proof step before public adoption claims.
- Added reviewer-decision evidence to generated PR comments, including decision, reason, owner state, and first command.
- Added top-level `coordinationHints` to `projscan start` output so start reports expose current-worktree checks and remembered-session follow-up commands.
- Added full first-ten-minutes and coordination-hint sections to human `projscan start` console output.
- Added generated GitHub Action validation for the `### Reviewer Decision` PR-comment section.

### Changed

- Dataflow framework-source detection recognizes Hono route-context request reads such as `c.req.json()` while preserving ordinary Hono-shaped helper false-positive guards.
- `projscan plugin test --format json` returns trust reminders, validation commands, enablement commands, and graph/dataflow context guidance for local plugin authors.
- PR comment rendering and validation now live in `src/core/evidenceComment.ts`, keeping release evidence orchestration smaller while preserving the existing public exports.

## [3.2.0] — 2026-06-03 — "Roadmap Train"

### Added

- Added the canonical 3.2.x through 3.9.x roadmap train to `projscan release-train`, covering roadmap canonicalization, adoption proof polish, PR evidence quality, first-ten-minutes UX, maintainability hardening, graph/dataflow precision, plugin ecosystem guidance, and multi-agent coordination.
- Added `firstTenMinutes` to `projscan start`, `projscan first-run`, and the adoption MCP first-run response so the first trust, orientation, preflight, MCP, evidence, feedback, and dogfood commands stay in one shared order.
- Added `marketValidation.proofGates` and `marketValidation.nextProofStep` to dogfood/trial adoption proof output.
- Added `trust`, `commands`, and `context` guidance to `projscan plugin test --format json`.
- Added `coordinationHints` to session resources and agent briefs so agents can distinguish current worktree checks, remembered session context, and conflict resolution commands.

### Changed

- PR comment evidence now includes a `### Reviewer Decision` section with a ship/review/fix-first decision, reason, owner state, and first command.
- Dataflow framework-source detection now recognizes Hono route-context request reads such as `c.req.json()` while guarding ordinary Hono-shaped helpers.
- Roadmap data and first-ten-minutes onboarding guidance now live in focused core helpers instead of being embedded only in orchestration modules.

## [3.1.0] — 2026-06-02 — "Trust Boundary Hardening"

### Added

- Added `projscan privacy-check`, a visible trust report that shows telemetry status, offline mode, scan root, Git ignore handling, ignored-file count, `.env` content scanning, plugin execution, local write surfaces, report export sensitivity, and known network-capable endpoints.
- Added `--offline` / `PROJSCAN_OFFLINE=1` / `scan.offline: true` to block known network-capable features across telemetry, npm audit, registry checks, and optional semantic model loading.
- Added explicit opt-ins for trust-sensitive scanning: `--include-ignored` / `scan.includeIgnored: true` for ignored files and `--scan-env-values` / `scan.scanEnvValues: true` for `.env*` value scanning.
- Added a fast `npm run test:trust-smoke` gate covering privacy, offline, MCP start/preflight/watch, Git ignore behavior, session/worktree split, telemetry, and secret-scanning defaults.

### Changed

- Repository scanning now respects Git's visible-file boundary by default: tracked files plus untracked non-ignored files from `git ls-files --cached --others --exclude-standard`.
- `.env*` files are path-only by default: tracked environment files can be flagged by filename without reading their values unless the user explicitly opts in.
- `projscan start` and `projscan preflight` now separate current Git/worktree evidence from remembered session context so old agent-session touches do not look like current risk.
- Local analyzer/reporter plugin trust is surfaced in `privacy-check`; plugins remain disabled unless `PROJSCAN_PLUGINS_PREVIEW=1` is explicitly set.
- The README and first-run guide now lead with the opinionated adoption path: `privacy-check`, `start`, `preflight`, and `evidence-pack` before the larger command catalog.

### Fixed

- Fixed self-scan false positives from trust test fixtures while preserving coverage for explicit `.env` value scanning.
- Fixed changed-file normalization so porcelain status prefixes such as `M ` do not leak into current-worktree paths.
- Fixed MCP file-change notification readiness so watch tests and file-change events are deterministic.

## [3.0.9] — 2026-06-01 — "Opt-in Product Telemetry"

### Added

- Added explicit `projscan telemetry status|enable|disable|explain` controls with default-off anonymous product-health telemetry.
- Added fixed-allowlist telemetry events for command category, success/failure, duration buckets, version/platform, setup booleans, repeat-use buckets, and optional feedback buckets without source code, file paths, repo names, branch names, package names, usernames, raw findings, or secrets.
- Added `TELEMETRY.md` and updated onboarding so `projscan init team` asks teams to make a clear telemetry choice.

### Changed

- `projscan feedback add` can now contribute sanitized usefulness buckets to opted-in telemetry while keeping the structured feedback artifact local and explicit.
- Privacy, README, stability, guide, first-10-minutes, adoption proof, roadmap, and website prompt docs now describe the opt-in telemetry boundary.

## [3.0.8] — 2026-06-01 — "Legal and Trust Hardening"

### Added

- Added public security, privacy, disclaimer, trademark, and third-party notice documents so teams can review vulnerability reporting, local-first data handling, mark usage, warranty limits, and redistributed dependency notices before adoption.
- Added a DCO-backed pull request template and contribution guidance to make contribution provenance explicit for future community changes.
- Added the official projscan icon to the npm package allowlist so downstream documentation and websites can use the canonical asset.

### Changed

- README and issue templates now point developers to the legal and vulnerability-reporting surfaces instead of leaving those expectations implicit.
- The npm package allowlist now ships the legal/trust documents alongside the CLI and existing public documentation.

## [3.0.7] — 2026-05-31 — "Trial Adoption Report"

### Added

- Added `projscan trial`, a local adoption-readiness report that combines onboarding checks, multi-repo validation, reviewer feedback, trust signals, and website-ready proof into one verdict.
- Added `projscan feedback` with `init`, `add`, and `summary` subcommands so teams can capture minutes saved, prevented bad edits, false positives, owner clarity, next-command clarity, and repeat PR use as structured evidence.

### Changed

- `projscan dogfood --feedback` now marks market validation as `proven` only when repo coverage, three or more useful reviewer responses, measured value, false-positive balance, and repeat PR feedback are all present.
- Updated adoption, first-10-minutes, market-validation, guide, README, and website prompt docs around the measured feedback workflow.

## [3.0.6] — 2026-05-31 — "Market Validation Loop"

### Added

- Added structured market-validation evidence to `projscan dogfood --feedback`, including reviewer usefulness, minutes saved, prevented bad edits, false-positive tracking, and website-ready proof markdown.
- Added market-validation docs with the first-PR feedback schema and proof loop.
- Added Baseframe Labs umbrella brand assets, README family-brand footer, and a web-ready RFC 9116 security disclosure file using support@baseframelabs.com.

### Changed

- First-run adoption guidance and PR comments now point teams to the feedback-backed dogfood loop so repeat use is measured instead of assumed.

## [3.0.5] — 2026-05-28 — "Proof of Usefulness"

### Added

- Added an end-to-end team adoption harness that proves `projscan init team` through baseline, generated GitHub Action, PR evidence comment, preflight, and owner routing as one workflow.
- Added a five-scenario PR comment benchmark suite covering docs-only, auth/API ownership, dataflow/security, large release, and generated-code PRs.
- Added `projscan dogfood` to run adoption proof across real repos, reporting PR-comment readiness, repeat-use readiness, MCP readiness, and first-PR feedback questions.
- Added explicit fix-first recommendations across bug-hunt, workplan, start, quality-scorecard, and evidence-pack PR comments so agents know what to fix first, who owns it, and which command proves it.
- Baseline trend memory now records risk direction, quality-score before/after, new/resolved issue counts, and a compact "changed since baseline" summary for PR comments.
- Framework-aware dataflow now recognizes Express request body/query/params/header/cookie sources and keeps JavaScript DB query sinks receiver-sensitive to reduce cache/query false positives.

### Changed

- Evidence-pack PR comments now include required "First Fix" and "Developer Feedback" sections and route changed files through CODEOWNERS/package ownership even when the top risk list is clean.
- `projscan start` now includes an every-PR repeat-use loop with adoption metrics and next commands.
- Large release preflight calibration now labels configured scale-threshold risk as manual release sign-off when no concrete taint, dataflow, health, plugin, or supply-chain blocker exists, including before-merge summaries.
- The generated GitHub Action PR-comment validator now requires the first-fix and suggested-action sections plus at least one exact actionable command.

### Fixed

- Generated-code PR comment benchmarks guard against default generated taint/dataflow anxiety while preserving custom source/sink visibility.
- Dataflow DB sink detection avoids treating unrelated cache-style `query` calls as database sinks unless the receiver/import context is database-like.

## [3.0.4] — 2026-05-28 — "Team Adoption Loop"

### Added

- `projscan init team` bootstraps team policy, GitHub PR evidence workflow, CODEOWNERS starter, baseline memory, a first `projscan start` report, and an onboarding checklist for the first team PR.
- `projscan mcp doctor` verifies client setup and returns paste-ready MCP config for Codex, Claude, Cursor, Continue, Windsurf, Cline, Zed, Gemini, or all clients.
- Evidence-pack PR comments now lead with a reviewer-facing verdict, trust calibration, baseline trend, top risks, team routing, verification commands, exact next commands, and suggested next actions.
- Evidence-pack PR comments now include a validator for required sections, GitHub comment size, render sanity, and actionable commands; generated GitHub workflows run it before posting.
- Baseline diffs now include trend memory for score direction, new hotspots, and recurring noisy rules.
- Workplans now route tasks and top risks through CODEOWNERS or package-owner metadata when ownership is available.
- Added practical analyzer plugin examples for API route ownership, security-sensitive file review, and monorepo boundary checks.
- `projscan start` / `projscan_start` provide a read-only first-60-seconds repo orientation with setup diagnostics, recommended workflow, top risks, adoption gaps, next commands, and optional handoff payload.
- `projscan init policy` writes team policy starter kits for frontend, platform, security, and monorepo teams with conservative overwrite protection.
- `projscan handoff --write <file>` persists the next-agent handoff as a markdown artifact.
- `projscan evidence-pack --pr-comment` renders approval evidence as a concise GitHub PR comment with suggested next actions.
- `projscan init github-action` writes a pull-request workflow that runs projscan, posts PR evidence automatically, and fails only when preflight returns `block`.
- `projscan recipes` now includes team-bootstrap and PR-automation playbooks so teams can install policy, CI, and first-run habits from one catalog.
- `projscan preflight --mode before_commit` now treats scale-only review blocks as manual sign-off cautions while preserving hard blocks for concrete taint, dataflow, health, plugin, supply-chain, and before-merge release gates.

### Fixed

- Release-scale review blocks in evidence-pack PR comments are now labeled as manual release gates instead of actual-defect blockers when preflight reports no concrete taint, dataflow, health, plugin, or supply-chain blocker.
- Bug-hunt now treats pure hotspot churn as a watchlist/top-suspect signal instead of an immediate fix queue when doctor, preflight, and session evidence are clean.

## [3.0.3] — 2026-05-27 — "Agent Review Precision"

### Added

- Package-scoped review now runs inside `computeReview` before verdict calculation, so CLI and MCP callers get scoped cycles, taint, dataflow, contract, graph evidence, summaries, and verdicts consistently.
- Dataflow now recognizes Next-style route request body readers (`request.json()`, `request.formData()`, `request.text()`, `request.arrayBuffer()`) as framework request sources only inside route handlers.
- `projscan dataflow` / `projscan_dataflow` now expose an explicit generated-code opt-in while suppressing default generated/codegen risks by default.
- Ownership lookup now falls back to workspace package owner metadata when CODEOWNERS does not match.

### Fixed

- Package-scoped review no longer blocks on cycles or taint/dataflow risks introduced in other workspace packages, and no longer leaks unrelated package entrypoint contract changes.
- Framework request-source detection now requires a route handler request parameter receiver, avoiding false positives from response helpers such as `Response.json()`.
- Graph caches now rebuild for receiver-sensitive function metadata so framework request-source detection does not use stale bare-call data.
- Review-time generated-code filtering now matches dataflow filtering: default generated risks are quiet, while custom source/sink risks remain visible.
- CI and release workflows use `actions/checkout@v5` and `actions/setup-node@v5`, addressing the Node 20 action runtime deprecation warning.

## [3.0.2] — 2026-05-27 — "Agent Graph Readiness"

### Added

- Release readiness, CI, and the tag-triggered release workflow now run the graph corpus baseline gate so parser, semantic-graph, and dataflow fixture regressions are caught before publish.
- Cross-repo impact boundary summaries now prefer CODEOWNERS-derived owners when sibling repositories expose ownership metadata, falling back to the repo name when no owner matches.
- `projscan_release_train` / `projscan release-train` now understand `3.0.x` graph-readiness and `3.1.x` graph-expansion product lines.

### Fixed

- Custom dataflow sources and sinks are no longer hidden by the broad default file-I/O filter; user-configured flows stay visible unless callers explicitly filter them downstream.
- `npm run release:check` now blocks when an existing remote version tag resolves to a commit other than `HEAD`, including annotated tags via peeled refs.

## [3.0.1] — 2026-05-26 — "Graph Operations Platform"

### Added

- `projscan_review` now includes compact `graphEvidence` so agents can see changed-file count, changed functions, call-edge count, package count, and dataflow-risk count without fetching the full semantic graph.
- Workplans and agent briefs now consume graph/dataflow context directly, including semantic-graph follow-up commands and compact graph metrics for next-agent handoff.
- `computeImpact` now includes cross-repo `boundarySummary` evidence for package and ownership boundaries when sibling repository graphs import target-matching packages.
- Analyzer plugins now receive an optional third `context` argument with lazy read-only `getCodeGraph()`, `getSemanticGraph()`, and `getDataflow()` helpers while keeping manifest schema v1.
- Added `computeGraphCorpus` to produce deterministic semantic-graph/dataflow quality metrics over bundled language fixtures.
- Added `npm run check:graph-corpus` plus `docs/graph-corpus-baseline.json` so parser/dataflow fixture regressions fail only when graph coverage drops or risk counts increase.
- Added a graph-context analyzer plugin example that consumes `context.getSemanticGraph()` and `context.getDataflow()`.
- Preflight now includes optional `evidence.releaseScale` for large platform changes so agents can distinguish expected scale/complexity sign-off from concrete health, taint, dataflow, plugin, or supply-chain blockers.

### Changed

- Split dataflow and review-time dataflow filtering into smaller internal modules while preserving the public CLI, MCP, and npm surfaces.

### Fixed

- Dataflow bridge detection no longer joins collision-prone generic names such as `parse` and `exec` across unrelated files, fixing false review blockers from impossible `env -> exec` paths.
- Default dataflow scans now suppress test-file paths, broad file-IO noise, and misidentified JavaScript child-process sinks unless callers explicitly opt into the broader scan.

## [3.0.0] — 2026-05-23 — "Deep Graph Platform"

### Added

- `projscan_semantic_graph` and `projscan semantic-graph` expose a stable v3 semantic graph contract with file, function, package, and symbol nodes plus imports, package imports, exports, definitions, and calls edges.
- `projscan_dataflow` and `projscan dataflow` report direct, propagated, and bridge source-to-sink risks over the function graph.
- `projscan_review` now surfaces `newDataflowRisks` for bridge-helper patterns and blocks PRs that introduce a new bridge from a source reader to a dangerous sink.
- The npm public API now exports `buildSemanticGraph`, `computeDataflow`, and the associated semantic graph, dataflow, and review dataflow risk types.

### Changed

- Stability docs now define the v3 semantic graph contract, the dataflow risk contract, and the 39-tool MCP surface.
- README, Guide, Roadmap, MCP Registry metadata, and website prompt copy now focus the major release on graph/dataflow adoption by AI coding agents.

## [2.9.0] — 2026-05-23 — "Adoption Layer"

### Added

- `projscan init mcp` now prints ready-to-paste MCP client configuration for Claude Desktop, Claude Code, Cursor, Codex, Continue, Windsurf, Cline, Zed, Gemini, or all supported clients.
- `projscan recipes` now prints adoption workflow recipes for before-edit, bug-hunt, release approval, handoff, and pre-merge agent loops.
- `projscan first-run` now diagnoses first-run setup across Node.js, package metadata, Git state, `.projscanrc`, Tree-sitter runtime presence, local plugin manifests, and MCP stdio startup.
- `projscan_adoption` exposes the same MCP configuration snippets, workflow recipes, and first-run diagnostics to agents through one structured MCP tool.
- Added a packaged Plugin Gallery with policy, team health, security radar, and release readiness examples.

### Changed

- `projscan doctor` console output now ends with adoption-oriented next commands for preflight, bug-hunt, and recipe discovery while keeping machine-readable formats unchanged.
- `projscan preflight` console output now shows required checks and an agent-workflow follow-up while keeping the JSON report shape unchanged.
- README, Guide, Stability, package smoke tests, and website prompt copy now describe the adoption-layer workflows and 37-tool MCP surface.

## [2.8.0] — 2026-05-22 — "Agent Mission Control"

### Added

- `projscan_workplan` now composes preflight, review, session, hotspot, plugin, and supply-chain signals into an ordered agent execution plan with priorities, evidence, suggested tools, verification commands, and short handoff text.
- `projscan workplan` exposes the same planner through the CLI with modes for `before_edit`, `before_commit`, `before_merge`, `refactor`, `release`, `bug_hunt`, and `hardening`.
- `projscan handoff` prints a concise next-agent handoff from the current workplan, including the next tasks and coordination recommendation.
- `projscan_release_train` / `projscan release-train` plan upcoming product lines in one readiness view with version, preflight, scope, and next-action evidence.
- `projscan_bug_hunt` / `projscan bug-hunt` compose doctor, preflight, hotspot, and session signals into a prioritized fix queue with verification commands for each target.
- `projscan_evidence_pack` / `projscan evidence-pack` assemble planning, bug-hunt, workplan, preflight, changelog, and optional website prompt evidence into one approval packet.
- `projscan_regression_plan` / `projscan regression-plan` build smoke, focused, or full regression matrices from bug-hunt, preflight, and product risk.
- `projscan_agent_brief` / `projscan agent-brief` create compact next-agent context packets with focus items, guardrails, repo context, and suggested next actions.
- `projscan_quality_scorecard` / `projscan quality-scorecard` summarize health, security, tests, maintainability, coordination, top risks, and verification commands.

### Fixed

- Full-suite test stability now uses a 60s Vitest test/hook budget and guards git-heavy temp-repo cleanup paths, preventing false negatives under subprocess load.

## [2.2.0] — 2026-05-21 — "Supply-Chain Trust Gate"

### Added

- `projscan doctor`, `projscan preflight`, and MCP `projscan_preflight` now surface supply-chain findings for known malicious TanStack Mini Shai-Hulud indicators, hidden editor persistence hooks, risky install lifecycle scripts, pinned GitHub commit dependencies, and large obfuscated JavaScript payloads.
- `projscan preflight` now includes `evidence.supplyChain`, supply-chain reason sources, and a dedicated required check so agents can distinguish dependency trust issues from general health or plugin policy failures.
- Release validation now runs a built-artifact supply-chain gate, `npm audit`, npm signature verification, and emits a CycloneDX SBOM attached to GitHub releases.
- `npm run release:check` now gives maintainers a local release-readiness report covering version metadata, changelog presence, git worktree state, local/remote tag state, release gates, and the exact next action.

### Fixed

- Lockfile IOC scanning now catches malicious `resolved` URLs even when a package entry has no nested dependency map.
- Lockfile IOC scanning now reads normal large npm lockfiles instead of silently skipping supply-chain checks after the first 2 MB.
- Root `node_modules/<pkg>` package-lock entries are parsed correctly for both supply-chain analysis and SBOM component names.
- `projscan_review` now short-circuits identical base/head refs instead of doing a full head scan, hotspot pass, and temporary base worktree for an empty diff.
- `prepare` lifecycle filtering now flags direct package execution such as `npx`, `npm exec`, `pnpm dlx`, and `yarn dlx` while preserving the existing `npm run build` allowance.
- Updated the `brace-expansion` and `protobufjs` overrides and lockfile to the safe transitive ranges used by the release gate.

## [2.1.0] — 2026-05-18 — "Agent Trust"

### Added

- `projscan preflight` and MCP `projscan_preflight` now return an agent-sized `proceed` / `caution` / `block` verdict with evidence, required checks, and suggested next tool calls.
- Added MCP resources `projscan://session/summary`, `projscan://handoff`, and `projscan://risk-now` for multi-agent coordination over the shared session.
- `projscan plugin init` and `projscan plugin test` now scaffold local analyzer/reporter plugins and validate their runtime behavior with structured diagnostics.
- `projscan_review` now includes optional `contractChanges` for exported symbol renames/additions/removals and Node package entrypoint/public export changes.
- `projscan analyze --format html` now emits a self-contained HTML analysis report instead of falling through to console output.
- `npm run smoke:packed-install` now installs the packed npm tarball into a fresh temp project and verifies the CLI, MCP stdio startup, plugin loading, and core JSON commands outside the repo checkout.
- Command format support is now machine-readable from one shared source and rendered by `projscan help`.
- Added a website update prompt for downstream site refreshes after npm/GitHub/MCP Registry releases.

### Fixed

- Unsupported CLI `--format` combinations now fail with a clear command-specific diagnostic instead of silently rendering console output.
- Default repository scanning now ignores projscan's own local state directories (`.projscan-cache/`, `.projscan-memory/`) and OS metadata files (`.DS_Store`, `Thumbs.db`).
- Local plugin modules now load through Node's runtime importer so file-based plugins continue to work under Vite/Vitest-backed environments.
- Local plugin load failures now explain missing modules, syntax errors, missing analyzer/reporter exports, and unsupported reporter commands with actionable manifest/module hints.
- Upgraded the dev Vitest/Vite test stack to a Node 18-compatible safe range so `npm audit` no longer reports the esbuild dev-server advisory.

### Documentation

- Refreshed CLI help, README, Guide, and Stability docs so command-dependent format support includes HTML and reflects the 2.0 Plugin Platform release.
- Audited README trust copy, MCP Registry metadata, and registry republish instructions for the 2.0 release line.

## [2.0.0] — 2026-05-18 — "Plugin Platform"

projscan 2.0 stabilizes the local plugin platform and uses the major-version
boundary to clean up deferred 1.x public API surfaces. MCP tool names and input
schemas remain stable.

### Added

- Stable local analyzer/reporter plugin contract for `.projscan-plugins/*.projscan-plugin.json` manifests with `schemaVersion: 1`.
- Machine-readable plugin manifest schema at `docs/plugin.schema.json`, plus tested analyzer and reporter examples under `docs/examples/plugins/`.
- CLI JSON `schemaVersion: 2` metadata on built-in JSON reporters.
- `BuiltinLanguageId` for the closed set of bundled adapters while keeping `LanguageId` extensible for plugin-provided languages.

### Changed

- CLI/MCP file explanations now use the multi-language AST graph path instead of deprecated JS/TS-only regex helpers.
- Custom presentation, white-label reports, and team-branded output are documented as reporter-plugin responsibilities rather than core HTML theming flags.
- Release validation now opts GitHub Actions JavaScript actions into the Node 24 runtime and keeps MCP Registry descriptor constraints under test.
- Stability baseline refreshed for the 2.x public CLI/MCP surface.

### Removed

- Deprecated regex `extractImports` and `extractExports` helpers from the npm public API.

### Migration

- See [2.0 Migration Guide](docs/2.0-MIGRATION.md).

## [1.11.0] — 2026-05-18 — "Reporter Plugins"

Reporter plugin preview for CLI output, docs, and demo media. No MCP wire breakage.

### Added — reporter plugin preview

- Local plugin manifests may now declare `kind: "reporter"` with `commands: ["doctor" | "analyze" | "ci"]`. Reporter modules export `render(context)`, returning the CLI output string for a supported command.
- New CLI flag **`--reporter <name>`** on `projscan doctor`, `projscan analyze`, and `projscan ci`. Reporters stay behind **`PROJSCAN_PLUGINS_PREVIEW=1`**, matching the analyzer preview gate.
- Reporter execution is isolated: unsupported commands, missing exports, non-string returns, and thrown render errors produce clear CLI failures without changing the default console or JSON output paths.

### Changed

- **`projscan_plugin`** and `projscan plugin list | validate` now understand analyzer and reporter manifests. The MCP tool remains structured and validation-oriented; reporter rendering is intentionally CLI-only.
- Plugin diagnostics now distinguish analyzer-specific `category` requirements from reporter-specific `commands` requirements.
- `projscan ci --reporter <name>` preserves CI policy behavior: reporter output can customize the console view, but threshold failures still exit non-zero.

### Documentation

- README now leads with a generated macOS-style reporter plugin demo (`docs/projscan-reporter-plugin.png` / `.gif`) and includes a reporter quick-start.
- [Plugin Authoring](docs/PLUGIN-AUTHORING.md) now documents reporter manifests, `render(context)`, supported commands, and CLI-only behavior.

## [1.10.0] — 2026-05-13 — "RC for 2.0"

Analyzer plugin API preview, live cost-summary streaming, and five fixes.

### Added — analyzer plugin API preview

- New MCP tool **`projscan_plugin`** + CLI **`projscan plugin list | validate <manifest>`**. Discovers and validates `.projscan-plugins/*.projscan-plugin.json` manifests against the 1.10 schema. The tool is always registered (so agents can probe for it), but plugins only load when **`PROJSCAN_PLUGINS_PREVIEW=1`** is set in the environment — without the flag, `enabled: false` is returned and the issue stream is unchanged.
- Plugin shape: `{ schemaVersion: 1, name, kind: "analyzer", module, category, description? }`. Modules export `{ check: (rootPath, files) => Promise<Issue[]> }`. Issue ids from plugins are prefixed `plugin:<name>:` so two plugins emitting the same local rule id can't collide.
- One plugin crashing or returning malformed `Issue` records is isolated — other plugins still load and contribute.
- Path-traversal guard on `module`: absolute paths and `..` segments are rejected at validation time.
- The schema may shift before 2.0 — that's what the preview gate is for. 2.0 will commit it under the stability contract.

### Added — live cost-summary streaming

- `projscan_cost_summary` gains `action: "start_stream" | "stop_stream" | "list_streams"`. The existing snapshot mode is `action: "snapshot"` and remains the default, so existing callers see no change.
- `start_stream` registers a watch; every `interval_seconds` (default 10, range 2–600) the server polls the session log and emits **`notifications/projscan/cost_delta`** when new tool calls have accrued. Ticks with no new activity are silent.
- Notification payload: `{ streamId, sessionId, perTool: [{ tool, callsAdded, tokensAdded, cumulativeCalls, cumulativeTokens }], cumulative: { totalCalls, totalEstimatedTokens } }`.

### Fixed

- **`projscan_apply_fix` rollback now removes parent dirs that the forward `op:'create'` brought into existence**, deepest-first via `rmdir` (which silently no-ops on non-empty dirs, so unrelated siblings survive). The rollback record carries a new optional `createdParentDirs` field; older records written by 1.9 and earlier still roll back the file the old way.
- **`projscan_apply_fix` rollback of `op:'delete'` `mkdir -p`'s the parent dir before re-creating the file.** Previously, if a separate process had pruned the now-empty parent dir between apply and rollback, `atomicWriteFile`'s `fs.open(tmp, 'wx')` would `ENOENT` and the rollback would partial-fail silently.
- **`incrementallyUpdateGraph` no longer derives package-root context from a pre-update graph view.** Adapter contexts are now computed after the parse pass, so a newly-added manifest (`pyproject.toml`, `Cargo.toml`, `go.mod`) batched with source files influences that batch's import resolution instead of staying stale until the next tick.
- **`git diff --name-only` output larger than the 10MB buffer is surfaced with a specific reason** (`git diff against "X" exceeded the 10MB output buffer ... use --base-ref to pin a closer ref`) instead of falling through to a misleading "no usable base ref found".
- **`projscan_taint` BFS caps the per-step frontier at 5000 candidates.** Wide-fan-out graphs (Java/TS with prevalent `get` / `set` / `toString` bare-name collisions) previously could balloon the frontier exponentially when each bare-name callee resolved to thousands of same-named functions. The source is surfaced in `truncatedSources` when the cap fires, matching how `MAX_DEPTH` truncation is reported.
- **`startWatcher` no longer fires `onChange` after `close()`.** An in-flight debounce flush that raced past the top-of-function `closed` check now re-checks before invoking the callback, so a stopped watcher never delivers a stale event. A new `WatchHandle.closed` promise lets orderly-shutdown callers await full quiet after `close()` returns.

### Changed

- `ApplyChange` gains optional `createdParentDirs?: string[]` for `op:'create'` records.
- `WatchHandle` gains `closed: Promise<void>` alongside the existing `close(): void`.

## [1.9.0] — 2026-05-12 — "Intent + Polish"

Headline: **intent-grounded review** — agents can hand projscan a free-text PR description and get each finding labelled `expected` / `unexpected` / `out-of-scope`. No LLM involved.

### Added — intent-grounded review (`projscan_review` + `intent`)

- `projscan_review` accepts a new optional **`intent`** string argument. projscan parses it rule-driven — no LLM — into:
  - an **action type** (`feature` / `fix` / `refactor` / `perf` / `test` / `docs` / `chore` / `remove` / `unknown`), and
  - a list of **scope tokens** (identifiers, file paths, module names) extracted from the prose with English stopwords + generic path components (`src`, `lib`, `dist`, ...) + action keywords filtered out.
- Every changed file, risky function, new cycle, new taint flow, and dependency-change record gets an **`intentAlignment`** field: `expected` (in scope + typical for the action), `unexpected` (in scope but atypical — e.g. docs PR that introduces a new taint flow), `out-of-scope` (outside the area the agent named), or `unknown` (action could not be classified).
- The report carries an **`intent` echo** (raw + parsed action + scope tokens) and an **`intentAnalysis`** block with per-alignment totals and up to 5 "notable" findings biased toward unexpected.
- The verdict (`ok` / `review` / `block`) is **deliberately unaffected** by intent — verdict stays structural. Intent is an extra narration layer on top so the agent can say "you intended X, you also got Y."
- **Path-boundary scope matching.** Token "auth" matches `src/auth/index.ts` and `use_auth_hook` (boundary on each side) but NOT `authority/database.ts` (no boundary). A naive substring match would have declared nearly every file in-scope.
- **Type-rooted intents**: `docs` + a docs path (README, `.md`, `docs/**`) is intrinsically in scope even without an explicit token hit. Same for `test` + a test path. Agents don't have to enumerate every file.
- The summary array picks up one or two extra bullets when intent is set: `Intent: "feature" (scope: auth, session).` plus a `N finding(s) unexpected for this intent — e.g. …` when applicable.
- **Pathological-input cap**: intent argument is capped at 8K chars before any regex passes run, to prevent catastrophic backtracking on hostile input.

### Added — Project Memory loop #4: per-rule severity drift

- New `computeSeverityDrift(memory, ruleId)` returning `'stable' | 'noisy' | 'cry-wolf'`:
  - **cry-wolf**: rule surfaced ≥ 10 runs with zero fixes. Driving agents should drop the rule's severity one level (error → warning, warning → info, info → drop).
  - **noisy**: rule surfaced ≥ 5 runs with fix-rate < 0.2. De-emphasize.
  - **stable**: any other case.
- Surfaced via `projscan_memory action: confidence` — each tracked rule now carries a `drift` field and the response includes a `driftCounts` summary alongside the existing `counts`.
- Suppressed-in-config rules (`.projscanrc disableRules`) are excluded — that's a deliberate signal, not drift.

### Added — `projscan_review_watch` signature deepening

- The change-detection signature was previously a flat string of verdict + SHAs + counts. Replaced with a structured **`WatchSnapshot`** that fingerprints cycles (sorted file lists), risky functions (file + name keys), taint flows (source-fn::sink-fn keys), and dependency changes split into adds / removes / bumps.
- The `notifications/projscan/pr_changed` payload now carries a **`delta`** field with:
  - `changeKinds`: which buckets actually moved (`verdict` / `baseSha` / `headSha` / `changedFiles` / `cycles` / `risky` / `taint` / `deps`)
  - per-bucket counts: `cycles: { added, removed }`, `risky: { added, removed }`, `taint: { added, removed }`, `deps: { added, removed, bumped }`
- Lets agents react to a specific dimension without re-reading the full report. A dep-only change can trigger a `projscan_audit` re-run; a verdict change can short-circuit to "rebuild the review summary."
- Bucket semantics: each counter reports records that NEWLY appeared. Reverts (records that vanished) trigger `changeKinds.push('deps')` so the agent knows something moved, but they don't increment counters — counting them would conflate "PR newly adds foo" with "PR no longer removes foo," which mean different things to a reviewer.

### Added — cross-arch CI (macOS leg)

- CI matrix now includes `macos-latest` on Node 22 alongside `ubuntu-latest` × Node {20, 22, 24}. Catches the wasi-sdk + tree-sitter wasm build chain differences across darwin and linux without bloating the matrix (the macOS leg exists to validate the grammar-build chain, which one Node version exercises as well as three).

### Fixed

- **`projscan_doctor` no longer crashes with EMFILE on large repos.** `securityCheck.ts` was using unbounded `Promise.all` over filtered files; a 50K-file repo opened 50K concurrent `fs.readFile` and tripped macOS's default 256 ulimit. Routed through the existing `mapWithConcurrency(128)` helper.
- **`git` invocations now have a 30s default timeout.** Previously a hung git operation (credential prompt against a dead remote, blocking git hook, slow NFS) could hang the MCP server forever. Added `DEFAULT_GIT_TIMEOUT_MS` to both `prDiff.runGit` and `review.runGit`. Stdin is now also detached (`stdio: ['ignore', 'pipe', 'pipe']`) so hooks/prompts see EOF and exit instead of waiting.
- **Watcher noise from atomic writes.** The `shouldSkip` filter now matches `.projscan-tmp-` so `atomicWriteFile` siblings don't generate redundant rename/create/unlink events. Previously every `projscan_apply_fix` write in the repo body fired three watcher events per file.
- **Rollback record is now atomic.** The recovery oracle (`.projscan-cache/rollbacks/<id>.json`) was being written with non-atomic `fs.writeFile`. A crash mid-write left corrupt JSON that `rollback` parsed as null, stranding the user with applied changes and no way to revert. Now uses `atomicWriteFile` like the rest of the apply pipeline.
- **`repositoryScanner.totalDirectories` off-by-one on some walkers.** Empty-string `directory` keys (from file walkers that emit `''` instead of `'.'` for root files) inflated the count by one. Now filtered.
- **`computeFanOut` perf hoist.** The inner-loop `bareName(fn.name)` was re-computed per callee — on a 50K-file repo with average fan-out, ~30M redundant string-slice ops per scan. Hoisted to per-function constant.

### Changed

- `ReviewReport` type gains optional `intent` and `intentAnalysis` fields. Absent when no `intent` arg was passed — strict addition, no break.
- `ReviewFile` / `ReviewFunction` / `ReviewCycle` / `ReviewTaintFlow` / `ReviewDependencyChange` each gain an optional `intentAlignment` field. Same — absent when no intent.
- `reviewWatchTool` description updated to mention the deepened signature + `delta` payload.
- `memoryTool` description updated to mention the new `drift` field surfaced in `confidence` action.

## [1.8.1] — 2026-05-08

Documentation patch. Surfaces the MCP clients we already work with but didn't document.

### Added

- README integration sections for **Codex CLI (OpenAI)** and **Gemini CLI (Google)**. projscan implements the MCP 2025-03-26 spec; both Codex and Gemini are conformant MCP clients, so the protocol-level support has been there since 1.0.0 — only the setup snippet was missing. No code changes.
- Tagline + commands table now mention both alongside Claude Code, Cursor, Windsurf, Cline, Continue, and Zed.

## [1.8.0] — 2026-05-08 — "Resilience + Live"

Adds the Swift language adapter and the `projscan_review_watch` long-running PR review tool.

### Added — Swift adapter (`.swift`)

- Full tree-sitter integration. Imports (incl. `import struct Foo.Bar`, `@testable import`), visibility-aware exports (private / fileprivate hidden; public / internal / open visible), per-function CC with `switch`-arm counting (default not counted) and guard / for / while / do / catch handling, call-site extraction across navigation expressions, package-root detection from SwiftPM `Package.swift` / `Sources/` layout. **11 languages now**.
- **Build chain**: tree-sitter-swift's `parser.c` (540k LoC) trips a hard `you must have emcc/docker/podman on PATH` check inside the `tree-sitter` cli even when wasi-sdk is locally available. `scripts/copy-wasm.mjs` now bypasses the cli and invokes wasi-sdk's clang directly with the same flags the cli uses internally (`-Os -fPIC -shared -nostdlib -Wl,--no-entry --target=wasm32-unknown-wasi`). The path probe honors `TREE_SITTER_WASI_SDK_PATH` and falls back to the OS-conventional cache (`~/.cache/...` on Unix; `%LOCALAPPDATA%\tree-sitter\wasi-sdk` on Windows).

### Added — `projscan_review_watch` (long-running PR review)

- New MCP tool. Polls a `base + head` ref pair on a configurable interval (default 30s, range 5–600s) and emits `notifications/projscan/pr_changed` whenever the review verdict, base/head SHAs, changed-file count, new-taint-flow count, or risky-function set changes. The capstone for the agent-substrate arc — `projscan_review` is a snapshot, this is the stream.
- Actions: `start` (returns initial review + watchId), `stop` (cancels by watchId), `list` (enumerate active watches).
- Server-side lifecycle: each watch is registered with the MCP server's tool-watch registry; `close()` cancels all timers so polling can't outlive the server. Single-flight per watch — overlapping ticks during a slow `computeReview` are dropped, not queued.
- Tool-side context plumbing: `McpToolHandler` signature is now `(args, rootPath, context?: McpToolContext)`. Existing tools ignore the third arg and continue to operate as before.

### Added — Project Memory + cost analytics deepening

- **Taint depth reporting**: `projscan_taint` now returns `truncated: boolean`, `truncatedSources: string[]`, and `maxDepth: number` so agents know when the BFS hit its cap. The cap is also raised from 8 → 12 (real user repos average 10–11 hops between an HTTP handler and a shell-exec sink); the BFS data structures and visited-set are unchanged.
- **Cost p95 saturation guard**: `projscan_cost_summary` returns `observedP95Tokens: null` plus `observedP95InsufficientSamples: true` when fewer than 20 samples are available. Saturating at the observed max for tiny samples misled agents into budgeting on a worst-case spike rather than a representative high-water mark.

### Fixed — bug-hunt round (audit-driven)

- **Atomic session save**. `session.saveSession` now uses the same `atomicWriteFile` (tmp + fsync + rename + parent-dir fsync) that `applyFix` has used since 1.6.0. Crashes mid-write can no longer truncate `.projscan-cache/session.json` to zero bytes, and concurrent writers can't half-clobber each other. The atomic-write helper is extracted to `src/utils/atomicWrite.ts` and shared. Cleanup on rename failure unlinks the abandoned tmp file so retries don't accumulate disk droppings.
- **Embeddings pipeline LRU**. The pipeline cache is now bounded at 2 cached models with LRU eviction. Long-running MCP servers that switch models (or test runs that thrash) no longer accumulate ~200 MB per model indefinitely.
- **Templated C++ qualified-id translation**. `translateScopeOperator` walks chars while tracking angle-bracket depth, so `Foo<std::pair<int,int>>::bar` now correctly emits `Foo<std::pair<int,int>>.bar` instead of `Foo<std.pair<int,int>>.bar`. The previous bare `replace(/::/g, '.')` would corrupt template-argument types in declarators.
- **review_watch race conditions** caught in the bug hunt: (1) `watchId` is now assigned BEFORE the `setInterval` is armed (was: timer fires capturing a `null` watchId in the closure for ≥ 5000 ms); (2) `runTick` is single-flight per watch (was: overlapping ticks during slow `computeReview` could deliver out-of-order notifications); (3) `stop` always cleans the module-level `watches` map regardless of whether the server registry knew about it (was: orphaned state across cross-transport stops).

## [1.7.0] — 2026-05-07 — "Reach + Visibility"

Adds Kotlin and C++ language adapters, Project Memory's per-rule confidence loop, and a cost-summary MCP tool.

### Added — language adapters

- **Kotlin (`.kt`, `.kts`)** — full tree-sitter adapter: imports (incl. wildcards + aliases), visibility-aware exports (private / internal hidden), per-function CC with `when`-arm counting (else not counted), call-site extraction, package-root detection from Gradle / Maven layouts. Closes the JVM gap that previously stopped at Java. Bumps the supported-languages count from 9 to 10.
- **C++ (`.cpp`, `.cc`, `.cxx`, `.c`, `.h`, `.hpp`, `.hxx`)** — full tree-sitter adapter: `#include` resolution (quoted relative-to-importer + project include roots), top-level decl exports (functions, classes, structs, enums, type aliases), per-function CC with `case`-label counting (default not counted) and out-of-line method qualified-name handling (`Foo::bar` → `Foo.bar`), call-site extraction across qualified, field, and template expressions. Closes the systems-languages gap.
- **Build chain**: `tree-sitter-kotlin` doesn't ship a prebuilt wasm; `scripts/copy-wasm.mjs` now invokes `tree-sitter build --wasm` at install time using the bundled wasi-sdk. `tree-sitter-cli` is a new devDep — runtime users pay nothing.
- **Swift adapter** is **deferred to 1.7.1**: tree-sitter-swift's parser size requires emcc / docker that we couldn't bring online from this build environment. Design is preserved and will ship in the next patch.

### Added — Project Memory loop #3 (per-rule confidence)

- New `computeRuleConfidence(memory, ruleId)` and `computeRuleConfidenceScore(...)` in `src/core/memory.ts`. Returns `'high'` when the user has actively fixed instances of a rule (`fixedCount > 0`), `'low'` when the rule has surfaced over ≥ STABLE_RULE_RUN_COUNT runs spanning ≥ STABLE_RULE_DAYS days without ever being fixed, and `'medium'` otherwise. Numeric score in `[0, 1]` for ranking.
- `projscan_fix_suggest` MCP tool now attaches a `confidence: { level, score }` sidecar to every result so agents can deprioritise rules the user has historically tolerated.
- `projscan_memory` gains a new `confidence` action that returns every tracked rule labelled and ranked, plus per-level counts (high / medium / low). Pairs with the existing `stable` and `accepted` views.

### Added — cost visibility (aggregate analytics)

- New MCP tool **`projscan_cost_summary`** that aggregates the `_cost` sidecar (1.5+) across the session event log: total tokens, top spenders, per-tool typical / p95 token estimates, plus a static `expectedTokens` catalog so an agent can budget pre-call.
- The MCP server now folds the post-budget `estimatedTokens` into each `tool-call:*` session event (1.7+), so the cost summary can derive per-tool stats automatically. Older sessions without cost data are handled gracefully (typical / p95 read as 0). Aware of the bounded log (last 500 calls) — documented in the tool description.

### Fixed — bug-hunt round (audit-driven)

- **Kotlin / C++ branch detection** — `when_entry` else-arm and `case_statement` default-arm detection switched from text-regex (fragile around comments / whitespace) to structural checks (`when_condition` child presence; tree-sitter-cpp's `value` field). Caught a real CC-by-one in the kotlin classify integration test.
- **Future-dated timestamps in confidence math** — `computeRuleConfidence` now requires `ageMs > 0` before classifying a rule as `'low'`, so clock skew or corrupt memory falls back to `'medium'` instead of silently ageing into a low-confidence cliff.
- **Memory tool error-message drift** — the unknown-action error now lists `confidence` alongside the other actions; matches the input-schema enum.
- **Concurrent ensureSession race** — multi-request bursts could each load and save their own session copy, last-write-wins dropping touches and events. The MCP server now gates `ensureSession()` behind a single in-flight `Promise`, so concurrent callers share the loaded session.
- **Session event-log overflow race** — `recordEvent` now bounds-then-pushes (rather than push-then-bound), so two interleaved calls can't briefly leave the array one-over MAX_EVENTS or drop a different entry depending on order.
- **`looksLikePath` substring `..` check** — the session touch scanner rejected legitimate filenames like `before..after.txt` and `..hidden` with a substring check; switched to a segment-based check matching `session.normalizeFile` and `applyFix.isSafeRelativePath`.

## [1.6.2] — 2026-05-06

Hardening release fixing seven bugs surfaced after 1.6.0.

### Fixed

- **`projscan_review` no longer emits false-positive risky-functions on JS files with multiple anonymous arrows.** `findRiskyFunctions` keyed `baseByName` by `fn.name`, so all `<anonymous>` callbacks (the dominant real-world case — every unbound arrow gets that name from `ast.ts:nameForFunctionNode`) collapsed into a single map entry. Every head `<anonymous>` then compared against the LAST base `<anonymous>`'s CC, producing false-positive `crossed-threshold` / `jumped` rows on essentially every file with ≥2 anonymous arrows of differing CC. Live since 0.13.0. Fixed by switching to a multimap and skipping the CC-delta check when EITHER side has more than one function with that name.
- **`projscan_apply_fix` rejects path-traversal in `rollback_id`.** `readRollbackRecord` joined an unvalidated `rollback_id` into a path, so a hostile MCP client passing `rollback_id: "../../foo"` could read any `*.json` under cwd through `path.join`'s relative-segment collapse. Fix: strict UUID v4 regex validation (pinned to v4 since `crypto.randomUUID()` always emits v4) before the read.
- **`projscan_session` accepts legitimate filenames containing `..` substrings.** `normalizeFile` rejected any file whose path contained the literal `..` substring anywhere — wrong shape of guard. Names like `before..after.txt` and `..hidden` were silently dropped. Fix: segment-based check matching `applyFix.isSafeRelativePath`.
- **`projscan_file` rejects absolute paths and resolves symlinks before the inside-root check.** The MCP tool's docs claim "relative to project root" but the prior implementation silently honored absolute paths. Worse: a symlink under the repo (e.g. `cache/keys.pem` → `/etc/passwd`) passed the prefix check but read attacker-chosen content. Fix: reject absolute paths up front; canonicalize both root and target via `realpath` before the inside-root check (which also fixes a subtle macOS regression where `mkdtemp` returns `/var/folders/...` but the canonical form is `/private/var/folders/...`).
- **`atomicWrite` is now crash-durable and TOCTOU-resistant.** Three hardenings to `applyFix.atomicWrite`: tmp filename uses `crypto.randomUUID()` instead of `pid + Date.now()` (was predictable to ~µs); open with `'wx'` (`O_CREAT | O_EXCL`) so a planted symlink at the tmp path is rejected with EEXIST; `fsync` the file before rename and best-effort `fsync` the parent dir after — the docstring claimed partial-state-not-allowed, but without fsync the rename can survive a crash with empty content.
- **`git worktree add` argv adds `--` separator.** Defensive: `baseSha` is verified through `rev-parse --verify ... ^{commit}` upstream, so refs starting with `-` can't slip through today, but the separator means a future caller passing an unverified ref can't argument-inject (e.g. `--upload-pack=evil`).
- **`applyFix.ts:147` `.reverse()` mutation.** Latent bug — `[...completedIdx].reverse()` instead of `completedIdx.reverse()` in the rollback loop. Only iterated once today, but a footgun for any future maintainer.
- **`src/mcp/prompts.ts:472` lint cleanup.** Stray escaped backticks inside a single-quoted string emitting `no-useless-escape`. CI on `main` had been red since the 1.5.0 security commit; nobody noticed because lint isn't part of the local pre-commit gate. Fixed and added to the gate.

### Added — performance

- **Bounded file-I/O concurrency.** `buildCodeGraph`, `buildSearchIndex`, and `attachExcerpts` previously did `Promise.all(files.map(async))` — an unbounded fan-out that opened an FD per file. On a 10K-file repo this issued 10K concurrent `fs.stat + fs.readFile`, far exceeding macOS's default 256 open-files ulimit and tripping EMFILE on cold scans. New helper `mapWithConcurrency` (default 128) batches the work. Zero behavior change for small repos; correctness fix on large ones.
- **Skipped redundant `JSON.stringify` per non-truncated MCP tool call.** Every tool result re-stringified the post-budget payload to compute the `_cost` sidecar — but `applyBudget` already produced exactly that number for the non-truncated case. Now reuses the cached value. For a 200KB response that's ~4MB of throwaway string work saved per call.

### Added — release pipeline

- **Tag-triggered Release workflow.** Pushing `vX.Y.Z` now: validates `package.json` + `server.json` versions match the tag; runs the full build/test/lint/stability gate; slices the matching CHANGELOG entry; publishes to npm with provenance; creates the GitHub Release with `dist/tool-manifest.json` attached. Replaces the old release-published-triggered workflow. Manual surfaces left: MCP Registry republish (interactive OAuth, can't run safely in CI today) and the website edits. See `CONTRIBUTING.md` for the new ritual.

## [1.6.1] — 2026-05-06

Patch release. Two fixes that surfaced after 1.6.0 went out, plus the release pipeline that should have been part of 1.6.0.

### Fixed

- **`projscan_review` no longer false-positive-blocks safe PRs when the base graph fails to parse.** 1.6.0's new-taint-flow detection diffed `(sourceFn, sinkFn)` pairs between base and head; if the base graph couldn't be parsed (worktree problem, transient adapter failure), `baseFlowKeys` was empty and _every_ head flow was flagged as new — the verdict avalanched to `block`. A flow is now only "new" if at least one file in its path is in the PR's changed-file set. Strictly tighter — any genuinely-introduced flow must touch a modified file by construction (the new source-fn, sink-fn, or intermediate hop), so this never drops a real flow. Thanks to a post-1.6.0 review pass for catching it.
- **`src/mcp/prompts.ts` lint cleanup.** Stray `\\\``-style escapes inside a single-quoted string were emitting `no-useless-escape` errors that CI had been failing on silently since 1.5.0. Real bug: not user-visible, but main was red.

### Added

- **Tag-triggered Release workflow (`.github/workflows/release.yml`).** Replaces the old `publish.yml` (which fired on `release.published`). Pushing `vX.Y.Z` now: validates `package.json` + `server.json` versions match the tag, runs the full build/test/lint/stability gate, slices the matching CHANGELOG entry, publishes to npm with provenance, and creates the GitHub Release with `dist/tool-manifest.json` attached. Idempotent on re-run via `workflow_dispatch`. Strict-semver gate rejects prerelease tags up front. The MCP Registry republish stays manual (mcp-publisher needs interactive OAuth).

## [1.6.0] — 2026-05-06 — "Operator"

projscan grows from a _report-and-suggest_ tool into a _report-and-act_ tool, and learns to look across repository boundaries. Three pillars: cross-repo intelligence over registered sibling repos, an apply layer that mechanically executes the safest fix templates with rollback support, and a security-aware review that surfaces newly-introduced source-to-sink taint flows.

### Added — cross-repo intelligence (Pillar 1)

- **`projscan workspace add | list | remove` CLI.** Register sibling repository paths under a workspace root. State persists at `<root>/.projscan-workspace.json` (auto-gitignored), schema-versioned for forward evolution. Each registered repo gets a stable name (defaults to its directory name) and an absolute path; duplicates are detected up-front.
- **`projscan_workspace_graph` MCP tool.** Cross-repo intelligence over the registered siblings. Three subactions:
  - `list` — registered repos with parsed-file counts and exported-symbol counts.
  - `graph` — every symbol exported by ≥ 2 registered repos (a candidate refactor / API contract surface).
  - `file_importers` — given a file in one registered repo, list every other repo whose graph imports it.
- **`projscan_impact` cross-repo mode.** New `cross_repo: true` arg (CLI: `--cross-repo`) folds the registered sibling graphs into impact analysis: the response gains a `repo` field per node and a `totalReachableByRepo` aggregate, so an agent can answer "if I rename this exported function, what changes across every registered repo?"
- **`projscan coverage --changed-only`** + **`--base-ref <ref>`.** Restrict the coverage report to files changed against a git base ref (auto-detected when omitted). Speeds up the per-PR loop where you only want hotspots in the diff.

Naming note: `projscan_workspaces` (plural) remains the intra-repo monorepo tool — workspace packages within a single codebase. `projscan_workspace_graph` (singular concept, "the workspace graph") is the new cross-repo tool. The split is deliberate; the docs call it out so agents pick the right one.

### Added — apply layer (Pillar 2)

The diagnose-fix loop closes mechanically for the safe templates.

- **`projscan_apply_fix` MCP tool + `projscan apply-fix <issue_id>` CLI.** Default is dry-run — returns the would-change list without writing. Pass `confirm: true` (`--confirm`) to actually mutate disk. Atomic writes (write-to-tmp + rename), per-apply rollback record persisted at `.projscan-cache/rollbacks/<id>.json`. Reverse with `action: "rollback", rollback_id: ...` or `projscan apply-fix --rollback <id>`. Refusal guards reject absolute paths, `..` traversal, create-over-existing, and modify-non-existent.
- **Apply support for six mechanical fix templates.** `unused-dependency-*` (patches the right `package.json`), `missing-test-framework` (vitest config + smoke test), `missing-eslint` (`eslint.config.js`), `missing-prettier` (`.prettierrc`), `missing-editorconfig` (`.editorconfig`), `missing-readme` (README skeleton). Templates without apply support return `applicable: false` and point at `projscan_fix_suggest` for the structured guidance — no codemods, no semantic rename, no inference.
- **`projscan init` CLI.** Scaffolds `.projscanrc.json` with sensible defaults (`{minScore: 70, hotspots: {limit: 10}, ignore: [], disableRules: []}`). Idempotent — refuses to overwrite an existing config without `--force`.
- **`projscan install-hook --threshold <n>` CLI.** Writes `.git/hooks/pre-commit` running `npx projscan ci --changed-only --min-score <n>`. One-line CI gate without touching CI config.

### Added — security-aware review (Pillar 3)

- **`projscan_taint` MCP tool + `projscan taint` CLI.** Source-to-sink reachability over the per-function call graph. Each flow lists `sourceFn`, `sinkFn`, the matched source/sink names, the path, and the files it traverses. BFS over per-function `callSites` + member-expression reads, capped at 8 hops, deduped by `(sourceFn, sinkFn)`.
- **Built-in source/sink defaults.** Common JS / Python sources (`process.env`, `req.body`, `req.query`, `req.params`, `req.headers`, `req.cookies`, `readFile`, `readFileSync`, `process.stdin`, `getInput`) and sinks (`exec`, `execSync`, `spawn`, `spawnSync`, `eval`, `Function`, `writeFile`, `writeFileSync`, `unlink`, `rm`, `rmSync`, `query`, `execute`, `os.system`, `subprocess`, `innerHTML`).
- **`.projscanrc.json` `taint` block.** `taint.sources` and `taint.sinks` arrays MERGE with the defaults — they don't replace them. Use this to add project-specific names: `runRawSql`, `dangerouslyEval`, `customSecretReader`, etc. To suppress a default, list `taint-flow-detected` under `disableRules`.
- **`projscan_review` taint integration.** The review now diffs taint flows between base and head: any `(sourceFn, sinkFn)` pair that exists at head and didn't at base surfaces as `newTaintFlows`. **A new taint flow forces the verdict to `block`** — the strongest signal in the review verdict. Surfaced in the `summary` line as the lead concern (e.g. `2 new taint flow(s) detected: env→exec (run), body→query (handler), …`).
- **`review_this_pr` prompt updated.** Taint flows are now the lead concern in the PR review template — agents are asked to name the flow, explain the exploit shape, and demand neutralization or justification before approving.

### Changed

- **MCP tool count: 22 → 25** (added `projscan_workspace_graph`, `projscan_apply_fix`, `projscan_taint`).
- **CLI commands: 24 → 28** (added `projscan workspace`, `projscan apply-fix`, `projscan init`, `projscan install-hook`, `projscan taint`).
- **`ReviewReport` gains required `newTaintFlows: ReviewTaintFlow[]` field** (1.6+). New type `ReviewTaintFlow` exported.
- **`ImpactReport` gains optional `totalReachableByRepo?: Record<string, number>`** (1.6+, present only when `cross_repo: true`).
- **`ImpactNode` gains optional `repo?: string`** (1.6+).
- **`ProjscanConfig` gains optional `taint?: { sources?: string[]; sinks?: string[] }`** (1.6+).
- **`FunctionInfo` gains optional `references?: string[]`** (1.6+) — rightmost identifiers from member-expression reads in non-callee position. Powers taint source detection (e.g. `process.env.X` registers `env`). JavaScript / TypeScript only at this release; other adapters omit it and taint matches call-shaped sources only for those files.
- **Cache version bump v4 → v5.** `.projscan-cache/graph.json` written by 1.5 is discarded on first 1.6 run so the new `references` field is populated for every parsed function.
- New public exports from `src/core/taint.ts`: `computeTaint`, `TaintConfig`, `TaintFlow`, `TaintReport`, `DEFAULT_TAINT_SOURCES`, `DEFAULT_TAINT_SINKS`.
- New public exports from `src/core/applyFix.ts`: `executePlan`, `rollback`, `ApplyResult`, `ApplyPlan`, `ApplyChange`.
- New public exports from `src/core/workspace.ts`: `loadWorkspace`, `loadOrCreateWorkspace`, `addRepo`, `removeRepo`, `saveWorkspace`, `Workspace`, `WorkspaceRepo`.
- `buildApplyPlanForIssue(issue, rootPath)` and `pickManifestPath(rootPath, issue)` exported from `src/core/fixSuggest.ts`.

### Notes

- Taint analysis is intentionally heuristic: it answers "does some call chain reach from a function reading a source to a function calling a sink?" not "is this variable actually tainted at the sink?" False positives are expected for functions that launder taint safely; false negatives happen for flows through `eval`'d strings or plugin loaders. Tune by adding sinks under `.projscanrc.json` `taint.sinks` and silencing rules under `disableRules`.

## [1.5.0] — 2026-05-05

Theme: **"Budgeted by default"** — every tool reports a token-cost estimate, `projscan_review` adapts its response shape to the budget the caller asks for, a new set of specialist prompts lets agents invoke a tested composition of tools by name, and projscan now learns from how you use it on this specific repo and quiets down the noise over time.

### Added — cost-aware tool composition

- **`_cost` sidecar on every tool result.** The MCP server attaches `_cost: { estimatedTokens: N }` to every `tools/call` response automatically. Agents can see what they paid for a call without counting tokens themselves, which makes it cheap to budget tool sequences. Cost is the chars-divided-by-4 approximation of the serialized payload — within roughly ±15% of GPT/Claude tokenizers for code-shaped output.
- **`max_cost_tokens` arg on `projscan_review`** — adaptive shape budget. The tool picks a tier and reshapes the response _before_ serializing, so an agent on a tight budget gets a response sized to fit instead of a truncated full one. Three tiers:
  - **full** (no budget, or budget ≥ 7000): everything — full structural diff, per-changed-file lists, all cycles, all risky functions, all dependency changes.
  - **summary** (3000-6999): verdict + summary + top-5 changed files + top-3 of each list (cycles, risky functions, deps), with the heavy per-file expansion arrays (exports added/removed, imports added/removed, calls added/removed) stripped. Aggregate `totals` included.
  - **verdict-only** (<3000): verdict + summary + base/head + aggregate `totals`. Roughly 500 tokens, suitable for very tight budgets.
    The chosen tier is surfaced as a top-level `tier` field on the response and lifted into `_cost.tier` so an agent sees it in one place.
- **Coexistence with `max_tokens`.** `max_cost_tokens` shapes; `max_tokens` truncates. Agents can use either, both, or neither. When both fire, the shaped result is also truncated, and both `_cost` and `_budget` sidecars appear on the response.

### Added — specialist prompts

Four new MCP prompts that compose existing tools into a single agent-callable recipe. Each returns a templated user message pre-filled with live project data, so the agent gets a primed prompt instead of having to orchestrate the underlying tools itself:

- **`refactor_hotspot`** — given a hotspot file, produces a step-by-step refactor plan. Pulls the file detail (purpose, risk score, ownership, per-function CC, related issues) and asks for ordered changes plus risk acknowledgement. Args: `file` (required).
- **`triage_doctor_issues`** — orders the open health issues by what to fix first. Groups by category, surfaces score impact, and asks for a "critical / important / backlog" plan with a concrete next-action per item. Args: `severity` (optional: `error` / `warning` / `info` / `all`).
- **`review_this_pr`** — primes the agent with the structural diff, per-file risk, new cycles, risky function additions, and the verdict from `projscan_review`. Asks for a PR-comment-ready review in priority order with an approve / request-changes / comment recommendation. Args: `base`, `head`, `package` (all optional).
- **`safely_rename_symbol`** — produces an ordered safe-rename checklist for an exported symbol. Pulls the definition site(s), every direct caller, and the transitive blast radius via `projscan_impact`, then asks for a sequenced plan that minimizes risk. Args: `symbol` (required), `to` (optional new name).

### Added — Project Memory

A local feedback loop that learns which analyzer rules this specific repo has been carrying across many runs and surfaces them as candidates to silence — without phoning home, without an LLM, without ever leaving your machine.

- **Persistent on-disk store at `.projscan-memory/memory.json`** (auto-gitignored). Records, per analyzer rule id: when it first surfaced, when it was last seen, how many runs surfaced it, how many runs _fixed_ it (rule appeared then disappeared), and whether the user explicitly suppressed it via `.projscanrc disableRules`. Schema is versioned for forward evolution.
- **Auto-recorded on every `projscan doctor` / `projscan ci` / `projscan analyze` run.** The issue engine folds the run's rule ids into memory as a best-effort side effect; transient disk failures are swallowed so memory never breaks the analyzer pipeline. Stale rules (unseen for ≥ 90 days) are aged out automatically.
- **`projscan_memory` MCP tool + `projscan memory` CLI.** Subactions:
  - `current` — aggregate counts (total runs, rules tracked, stable-rule count, last update).
  - `stable` — rules surfaced across ≥ 3 runs over ≥ 7 days without ever being fixed and not already suppressed. Returns the list plus a ready-to-paste `.projscanrc.json` `disableRules` snippet so you can quiet them in one move.
  - `runs` — every tracked rule with its full observation history.
  - `forget` — drop a single rule's history. Useful when you genuinely want a rule to start over.
- **Privacy-preserving by design.** Memory only stores rule ids and timestamps. No source content, no agent identity, no machine identifiers. The store is a sibling of `.projscan-cache/` and follows the same privacy posture: local-only, gitignored, deletable.

### Changed

- `ReviewReport` gains optional `tier` field (1.5+; absent for legacy callers that don't pass `max_cost_tokens`).
- New public functions `selectReviewTier(maxCostTokens)` and `shapeReviewForTier(report, tier)` exported from the review module.
- New public functions `loadMemory(rootPath)`, `saveMemory(rootPath, memory)`, `recordRun(memory, ids, suppressed)`, `findStableRules(memory)`, `forgetRule(memory, ruleId)` exported from the memory module.
- **MCP tool count: 21 → 22** (added `projscan_memory`).
- **CLI commands: 23 → 24** (added `projscan memory` with three subcommands).
- **MCP prompt count: 2 → 6.**

### Added — extending the loop

- **`projscan_doctor` adaptive shaping.** Same three-tier pattern that `projscan_review` shipped with: pass `max_cost_tokens` and the doctor reshapes its response _before_ serializing. <3000 returns verdict-only (score + grade + per-severity counts); <7000 returns a summary (top-5 issues by severity, no descriptions); otherwise the full issue list. The chosen tier is surfaced as `tier` and lifted into `_cost.tier`.
- **Doctor surfaces stable-rule tip from Project Memory.** When memory has accumulated ≥ 1 stable rules, the console doctor output includes a one-line tip: "N rules have been open across enough runs to count as accepted. Run `projscan memory stable` to review and silence them." Closes the feedback loop without requiring the agent to know about `projscan_memory`.
- **`quiet_the_doctor` specialist prompt** _(prompt #7)_. Reads Project Memory's stable-rule list, frames a PR-ready proposal: per-rule rationale, the exact `.projscanrc.json` patch, a verification command, and a rollback note. Single MCP call → committable change.
- **Hotspot acceptance memory (Project Memory's second loop).** `projscan hotspots` now records the top-K into memory on every run. Files that have ranked top-K for ≥ 5 runs over ≥ 7 days without their CC/churn improving are marked `accepted` — the hotspot reporter tags them as `[accepted]` instead of repeated noise. Surfaced via the new `projscan_memory { action: "accepted" }` subaction.

### Security

- **Pulled in CVE patches via `package.json` overrides.** Five transitive vulnerabilities patched without bumping any direct dependency: `protobufjs` 6.11.5 → 7.5.6 (CVE-2026-41242, RCE in protobuf decoders), `picomatch` 2.3.1 → 2.3.2 (ReDoS in extglob), `brace-expansion` 5.0.4 → 5.0.5 (ReDoS via zero-step), `flatted` 3.4.1 → 3.4.2 (prototype pollution), `postcss` 8.5.8 → 8.5.10 (XSS via stringify). Five remaining `npm audit` alerts are all in the vitest 2.1 dev chain — dev-only, never ships to end users.

### Changed

- `ReviewReport` gains optional `tier` field (1.5+; absent for legacy callers that don't pass `max_cost_tokens`).
- `FileHotspot` gains optional `accepted: boolean` field (1.5+).
- `ProjectMemory` gains optional `hotspots` field (1.5+; backward-compatible — older saves are migrated on load).
- New public functions `selectReviewTier(maxCostTokens)`, `shapeReviewForTier(report, tier)`, `recordHotspots(memory, top)`, `findAcceptedHotspots(memory)`, `forgetHotspot(memory, file)`.
- New public functions `loadMemory(rootPath)`, `saveMemory(rootPath, memory)`, `recordRun(memory, ids, suppressed)`, `findStableRules(memory)`, `forgetRule(memory, ruleId)` exported from the memory module.
- **MCP tool count: 21 → 22** (added `projscan_memory`).
- **CLI commands: 23 → 24** (added `projscan memory` with three subcommands).
- **MCP prompt count: 2 → 7.**

## [1.4.0] — 2026-05-05

Theme: **"Session"** — durable cross-invocation state so multiple agent calls (or multiple agents) can see what's been touched in the current session without re-querying git.

### Added

- **`projscan_session` MCP tool + `projscan session` CLI.** New durable session, persisted at `.projscan-cache/session.json`. A new session starts when no previous session exists or when the previous session has been idle for more than 1 hour (configurable). Multiple agents working in the same project share the same session. Subactions:
  - `current` — session metadata (id, started/last-activity timestamps, touched-file count, event count).
  - `touched` — list of files touched in this session, sorted by last-touched descending. Filterable by source (`tool-result`, `fs-watch`, `explicit`). Cursor-paginated.
  - `events` — chronological event log, newest first. Bounded to the most recent 500 entries.
  - `reset` — discard the current session and start a fresh one.
- **Auto-touch from tool results.** Every MCP `tools/call` response is scanned for repo-relative file paths (under fields like `file`, `relativePath`, `paths`, `filePath`, `definitions`, `importers`, `reachable`). Found paths land in the session's `touchedFiles` map with source `tool-result`. The `projscan_session` tool itself is excluded so reading the session doesn't pollute it.
- **Auto-touch from `notifications/file_changed`.** When `projscan mcp --watch` is on, every debounced batch from the file watcher also records the changed paths into the session with source `fs-watch`. Agents can now ask "what's changed on disk during my session?" via `projscan_session { action: "touched", source: "fs-watch" }`.
- **CLI mirror.** `projscan session` (default subcommand: `current`), `projscan session touched`, `projscan session events`, `projscan session reset`. Supports `--format json` for scripting and `--limit N` on the list views.

### Changed

- **MCP tool count: 20 → 21** (added `projscan_session`).
- **CLI commands: 22 → 23** (added `projscan session` with four subcommands).

## [1.3.0] — 2026-05-05

Theme: **"Push, Don't Poll"** — long-running agents stop polling for repo state; the MCP server pushes file-change notifications instead.

### Added

- **MCP `notifications/file_changed`.** Run `projscan mcp --watch` and the server starts a debounced file watcher over the repo. On every batch it emits a JSON-RPC notification with the changed paths, post-update graph size, and a timestamp. Capability advertised under `experimental.fileChanged` on `initialize`. Off by default.
- **`projscan upgrade --check-registry`.** Optional network fetch from `registry.npmjs.org/<pkg>/latest` so the preview's "latest" reflects what's actually current, not just what's installed. Default stays offline; failures fall back gracefully with a `registryError` field. Same opt-in works through MCP via `projscan_upgrade { check_registry: true }`.

### Changed

- `runMcpServer(rootPath, options)` accepts `{ watch?: boolean }`. Backwards-compatible.
- `createMcpServer` returns a `close()` method to stop active watchers.

## [1.2.1] — 2026-05-05

### Changed

- Replaced the nine command-demo screenshots in the README with animated GIFs.

## [1.2.0] — 2026-05-05

Theme: **"Reporter Parity"** — two new languages, HTML reporters across diff and coverage, and per-function fan-out.

### Added

- **PHP as a first-class language.** AST analysis for `.php` files: imports (`use`, brace lists, aliases, `require`/`include`), public exports (`function`, `class`, `interface`, `trait`, `enum`), file-level and per-function cyclomatic complexity, and call sites. Resolves namespaces via `composer.json` PSR-4 autoload (longest-prefix-match).
- **C# as a first-class language.** AST analysis for `.cs` files with the same primitives. Imports cover `using`, dotted, aliased, and `using static`. Exports are public top-level types (`class`, `record`, `struct`, `interface`, `enum`, `delegate`). Reads `.csproj` files; the project's filename stem is treated as the root namespace and stripped from imports before mapping to a path.
- **HTML reporter for `projscan pr-diff`** (`--format html`). Self-contained page with a sortable table of changed files plus the diff hotlist. Suitable for CI artifact uploads.
- **HTML reporter for `projscan coverage`** (`--format html`). Highlights "scariest untested files" — rows where coverage < 50% AND risk > 50 surface as a `danger` row.
- **Per-function fan-out across all language adapters.** `FunctionInfo.callSites` carries the bare names of internal callees from each function body (deduped, nested functions excluded). `FunctionInfo.fanOut` is the count of those callees that resolve to a function defined elsewhere in the graph.

### Changed

- Languages with full AST: 7 → 9 (PHP and C# added).

## [1.1.1] — 2026-05-04

### Fixed

- `unusedDependencyCheck` no longer flags `tree-sitter-*` packages. These ship a `.wasm` grammar that consumers vendor via a build script rather than `import`, so the analyzer couldn't see usage. Affects every project depending on tree-sitter through the wasm-vendor pattern.

## [1.1.0] — 2026-05-04

Theme: **"On the Map"** — closes the highest-leverage parity gaps.

### Added

- **Rust as a first-class language.** AST analysis for `.rs` files via tree-sitter-rust. Imports cover plain `use`, brace lists, aliases, glob (`use foo::*`), and re-exports (`pub use`). Exports are public-by-keyword for `fn`, `struct`, `enum`, `union`, `trait`, `type`, `const`, `static`, `mod`. Per-function CC names methods inside `impl Type { fn m() }` as `Type.m`. Reads `Cargo.toml`, including `[workspace]` member resolution. `crate::`, `self::`, `super::` paths resolve into the repo; standard-library and crates.io paths classify as external.
- **`projscan_fix_suggest` template for `eslint-*` issue ids.** Pulls the rule name out of the id (`eslint-no-unused-vars` → `no-unused-vars`) and links to the canonical `https://eslint.org/docs/latest/rules/<rule>` page. Instruction covers fix-per-docs, scoped `eslint-disable-next-line` with rationale, or a config change in priority order.
- **`projscan_fix_suggest` template for `python-type-error-*` issue ids.** Covers mypy and pyright output with annotation refinement, type narrowing (`isinstance`, `is not None`), and the typed-ignore form `# type: ignore[<error-code>]` (preferring pinned codes over bare ignores).

### Changed

- Languages with full AST: 6 → 7 (Rust added).

## [1.0.0] — 2026-05-04

The public no-break commitment release.

The stable surface — MCP tool names + input schemas, CLI command names + documented flags, exit codes, and JSON output keys — is now under semver protection. Breaking it requires a 2.0 with a deprecation cycle (one minor with a stderr warning, then removal in the next major).

This is a label release: the git tree at `v1.0.0` is identical to `v0.17.0` except for the version field and declarative-language touch-ups in the README.

## [0.17.0] — 2026-05-02

### Added

- Documentation reorganized around the agent journey: diagnose → review → fix → reach → live.

### Deprecated

- `extractImports` / `extractExports` regex helpers in `fileInspector` are now annotated `@deprecated`. They remain in place because two `projscan_explain` callers still use them as a JS/TS-only fallback when a code graph isn't supplied. The graph-based path is strictly better and is already the primary path. Scheduled for removal in a future release.

## [0.16.0] — 2026-04-30

Theme: **"Live"** — keeps the index fresh while the agent works, and unblocks PR-comment / CI-artifact sharing with a standalone HTML report.

### Added

- **`projscan watch` CLI command.** Long-running watcher over the repo using `node:fs.watch` (no new runtime dependency). On change, debounces 200 ms then runs the incremental graph update and re-runs `doctor`, printing a one-line status. Filters `.git`, `node_modules`, `dist`, `.projscan-cache`, and similar so noise doesn't trigger re-scans. Clean shutdown on `SIGINT` / `SIGTERM`.
- **`incrementallyUpdateGraph(graph, rootPath, changedPaths[])` public API.** Targeted re-parse of the listed paths followed by an O(N) rebuild of the cross-file derived indexes. Returns the same graph reference (in-place update).
- **HTML report export (`--format html`).** Renderers for `doctor`, `hotspots`, `coupling`, `review`, and `impact`. Single self-contained HTML document with inline CSS, no external assets, and a `prefers-color-scheme` aware palette.

### Changed

- `ReportFormat` widened from `'console' | 'json' | 'markdown' | 'sarif'` to also include `'html'`.

## [0.15.0] — 2026-04-27

Theme: **"Reach"** — answers the question _what breaks if I change this?_ before the agent commits to a refactor.

### Added

- **`projscan_impact` MCP tool + `projscan impact` CLI.** Transitive blast-radius analysis. Two modes:
  - **File mode**: pass a repo-relative path; returns every file that transitively imports it, ranked by BFS distance.
  - **Symbol mode**: pass a symbol name; returns the file(s) that define it, the files that directly call it, and the transitive importers of those callers.
    Cycle-safe; depth-bounded by `max_distance` (default 10) with a `truncated` flag when the limit is hit. Use this BEFORE renaming or deleting an export.
- **Per-function fan-in.** `FunctionInfo` and `FunctionDetail` gain optional `fanIn?: number`. Counts how many other files include the function's bare name in their call sites. Useful as a "is anyone using this?" signal.
- **Sub-file embeddings.** Opt-in semantic-search mode that embeds each function separately instead of each file. Set `sub_file: true` on `projscan_search` (or `--sub-file` on the CLI) when running in semantic mode. Hits return a `function: { name, startLine, endLine }` field pointing at the matched function.

### Changed

- MCP tool count: 19 → 20 (added `projscan_impact`).
- Semantic-search cache version bumped; old caches are discarded silently and rebuilt on first run.

## [0.14.0] — 2026-04-26

Theme: **"Agent Fix Loop"** — closes the diagnose → fix half of the agent's loop. projscan was already great at telling agents _what's wrong_; now it tells them _what to do about it_, in structured form.

### Added

- **`projscan_fix_suggest` MCP tool + `projscan fix-suggest` CLI.** Rule-driven action prompt for any open issue. Input: an `issue_id` (from `projscan_doctor` / `projscan_analyze`) OR a `file` + `rule` pair. Output: a structured `FixSuggestion` with `headline`, `why`, `where`, `instruction`, and optional `suggestedTest` / `relatedFiles` / `references`. Hand-tuned templates for ~12 common issue id families plus a severity-anchored generic fallback. **No LLM inside projscan** — the driving agent is the LLM, and projscan supplies the structured prompt.
- **`projscan_explain_issue` MCP tool + `projscan explain-issue` CLI.** Deep-dive on one open issue: severity, surrounding code excerpt, other open issues touching the same file, similar past commits via `git log --grep=<rule>`, plus the structured `FixSuggestion`.
- **Inline `suggestedAction` on issues.** Each issue from `projscan_doctor` and `projscan_analyze` carries an optional `suggestedAction: { summary }` field. Console and markdown reporters surface it inline (`→ <hint> (projscan fix-suggest <id>)`).
- **Cross-package import policy analyzer for monorepos.** Reads `.projscanrc` `monorepo.importPolicy: [{from, allow?, deny?}]` and walks cross-package edges. Each violation surfaces as a `cross-package-violation-N` issue (severity warning, category architecture). Glob support: `*`, `pkg/*`, `*/sub`. Off by default; capped at 50 violations per run.

### Changed

- MCP tool count: 17 → 19 (added `projscan_fix_suggest`, `projscan_explain_issue`).

## [0.13.0] — 2026-04-26

Theme: **"Agent Review"**

### Added

- **`projscan_review` MCP tool + `projscan review` CLI.** One-call PR review for the agent: composes the structural diff with per-changed-file risk scores, new/expanded import cycles, risky function additions (high-CC adds or significant CC jumps), and dependency changes across the root and every workspace manifest. Returns a verdict (`ok` | `review` | `block`) and a one-line summary. Defaults: `base=origin/main` (falls back to main/master/`HEAD~1`), `head=HEAD`. `--package <name>` (or `package` MCP arg) scopes to a single workspace. Markdown reporter output is suitable for posting as a PR comment.
- **Per-function cyclomatic complexity.** `LanguageAdapter.parse()` returns `functions: [{name, line, endLine, cyclomaticComplexity}]` for every adapter. Names are qualified for methods (`Class.method`), constructors (`Class.<init>` for Java), and Go methods (`Receiver.Method`). Surfaced via `projscan_file` and a new `view: "functions"` arg on `projscan_hotspots` that flattens results into the top-N riskiest functions.
- **Cycle promotion to `projscan_doctor`.** Tarjan-detected circular imports lift from coupling output into the doctor issue list as `cycle-detected-N` issues (severity warning, category architecture). Each cycle yields one issue with up to 8 file locations; capped at 20 cycles per run.
- **Workspace-aware `dependencies` and `audit`.** `--package <name>` flag (CLI) and `package` arg (MCP) scope to a single workspace. `DependencyReport` gains an optional `byWorkspace` field; `DependencyRisk` gains an optional `workspace` field. Backwards-compatible — both absent for single-package repos.

### Changed

- MCP tool count: 16 → 17 (added `projscan_review`).
- Cache version bumped to persist per-function CC; old caches discarded on first run.

## [0.12.0] — 2026-04-25

### Added

- **Java as a first-class language.** AST analysis for `.java` files via tree-sitter-java. Imports cover typed (`import java.util.List;`), wildcard (`import java.util.*;`), and static (`import static java.lang.Math.PI;`) forms. Exports are public top-level types (`class`, `interface`, `enum`, `record`, `annotation_type`). Source-root resolution prefers conventional Maven/Gradle layouts (`src/main/java`, `src/test/java`).
- **Ruby as a first-class language.** AST analysis for `.rb` files via tree-sitter-ruby. Imports cover `require`, `require_relative`, `load`, `autoload`. Exports are top-level `class`, `module`, `def`. Project layout detection covers gem (`Gemfile` / `*.gemspec` → `lib/`), Rails (`config/application.rb` → `app/`, `lib/`, `config/`), and plain.
- **`callSites` extraction for Python and Go.** "Who calls `foo()`?" now works on Python and Go repos.
- **Workspace-aware `outdated`.** Per-package result entries; `--package <name>` flag (CLI) and `package` arg (MCP) to scope.
- **Workspace-aware unused-dependency check.** Each manifest is checked against imports under that package's directory.
- **Semantic-search discoverability hint.** `projscan search` prints a one-line tip on stderr when the optional semantic peer is missing.

### Removed

- **Telemetry subsystem.** `projscan_telemetry`, `projscan telemetry`, the `.projscanrc` `telemetry` block, and the `PROJSCAN_TELEMETRY` env override are gone. The opt-in local JSONL writer was paying maintenance cost without an aggregation pipeline behind it.
  - **Migration**: nothing required if telemetry was off (the default). If enabled, the config key is now silently ignored. Delete any accumulated JSONL events at `~/.projscan/telemetry.jsonl` to reclaim the space.

### Changed

- MCP tool count: 17 → 16 (dropped `projscan_telemetry`).
- Languages with full AST: 4 → 6 (Java, Ruby added).

## [0.11.0] — 2026-04-25

### Added

- **AST-derived cyclomatic complexity** for JS/TS and Python. Per-file CC is persisted in the code graph and the index cache. Counted decision points: `if`, `else if`/`elif`, `for`/`for-in`/`for-of`, `while`/`do-while`, `case` (default does not count), `catch`/`except`, `?:`, `&&`/`||`/`??`, `and`/`or`, comprehension `if`. Optional chaining and `else` do not count.
- **CC replaces LOC in the hotspot risk score.** Files outside the language-adapter set keep the LOC fallback so behavior degrades gracefully.
- **`projscan_coupling` MCP tool + `projscan coupling` CLI.** Per-file fan-in / fan-out / instability (Bob Martin's I = Ce / (Ca + Ce)) and circular-import cycles (iterative Tarjan SCC, size ≥ 2). Filters: `--cycles-only`, `--high-fan-in`, `--high-fan-out`, `--file <path>`. Cross-package edges surface in monorepos.
- **`projscan_pr_diff` MCP tool + `projscan pr-diff` CLI.** Structural diff between two refs. Per file: added / removed / modified plus explicit lists of exports added/removed, imports added/removed, call sites added/removed, ΔCC, Δfan-in. Greedy similarity-based rename detection on exports.
- **Monorepo workspace detection.** Handles npm/yarn workspaces, pnpm (`pnpm-workspace.yaml`), Lerna, modern and legacy Nx, and a `packages/*` + `apps/*` + `libs/*` fallback. Turbo is treated as a marker on top of npm/yarn/pnpm.
- **`projscan_workspaces` MCP tool + `projscan workspaces` CLI.** Lists every package (name, relative path, version, root flag).
- **`--package <name>` flag** on `hotspots`, `coupling`, `analyze`, `doctor`, `structure`, `coverage`, `search`, and `pr-diff` (CLI flag and MCP `package` arg). Scopes results to a single workspace.
- **Go as a first-class language.** AST analysis for `.go` files via tree-sitter-go. Single-line and parenthesized import blocks including aliased forms. Go's mechanical export rule (leading uppercase Unicode letter) for `func`, `method`, `var`, `const`, plus struct/interface/type. `go.mod` provides the module path; matching imports resolve into the repo, everything else is external.

### Changed

- MCP tool count: 13 → 17.
- Cache bumped to v3; old caches discarded on first 0.11 run.

### Migration note on hotspot scores

CC is much smaller than LOC for the same file (a 200-line file might have CC of 10–20 vs LOC of 200). Absolute hotspot scores will drop for adapter-parsed files (JS/TS, Python, Go), even though _rankings_ improve. If your CI uses a hard threshold against `riskScore`, recalibrate it after the first 0.11 run.

## [0.10.0] — 2026-04-24

Theme: **"Beyond JS"** — Python is now a first-class language. The import graph, code search, hotspot analysis, dead-code detection, and MCP tools all work on Python repos.

### Added

- **`LanguageAdapter` interface.** Abstraction that lets every core primitive (parse, resolve imports, detect packages) be implemented per-language. The existing Babel-based code is wrapped as the `javascript` adapter; the new tree-sitter-based Python implementation is the `python` adapter. Third parties can add new languages by implementing the interface and calling `registerAdapter`.
- **Python parser via tree-sitter.** `web-tree-sitter` 0.26.8 runtime plus `tree-sitter-python` 0.25.0 grammar. Both wasm artifacts are vendored at build time; zero network at runtime.
- **Python imports / exports / resolver.** Captures `import`, `from ... import`, relative imports (`from .`, `from ..mod`), aliased imports, `from x import *`, conditional imports inside `try/except ImportError`. `__future__` imports are filtered. Honors `__all__` as the authoritative export allowlist when declared as a literal list/tuple.
- **Python package-root detection.** Reads `pyproject.toml` (PEP 621, Poetry, setuptools), `setup.py`, `setup.cfg`, `requirements*.txt`. Falls back to `__init__.py` placement, then the repo root.
- **Four new Python analyzers.** `pythonTestCheck` (pytest / unittest / nose / ward), `pythonLinterCheck` (ruff / flake8 / pylint and black / ruff-format / autopep8 / yapf), `pythonDependencyRiskCheck` (deprecated, soft-deprecated, heavy, unpinned, missing-lockfile), `pythonUnusedDependencyCheck` (with PEP 503 name normalization).
- **Default ignore list extended** for Python noise: `venv/`, `.venv/`, `env/`, `__pycache__/`, `.tox/`, `.pytest_cache/`, `.mypy_cache/`, `.ruff_cache/`, `.eggs/`, `*.egg-info/`.

### Changed

- `deadCodeCheck` rewritten language-agnostic. `__init__.py` is treated as a barrel equivalent (like `index.ts`); pytest test-file conventions are skipped.
- `codeGraph` resolution order flipped to local-first. Every adapter's `resolveImport` gets a shot at local resolution before the specifier is classified as a third-party package.

## [0.9.2] — 2026-04-20

### Security

Fixes a **path traversal / arbitrary file read** in the `projscan_upgrade` MCP tool.

**Severity: HIGH.** Users who expose `projscan mcp` to an AI agent that processes untrusted content should upgrade.

**What was wrong.** The `package` argument to `projscan_upgrade` was forwarded to `previewUpgrade` without validation. The implementation called `path.join(rootPath, 'node_modules', name, ...)` which normalizes `..` segments. A name like `../../../other-project` escaped `node_modules/` and caused the tool to return the contents of an arbitrary `CHANGELOG.md` / `History.md` file plus the `version` from any `package.json` in the traversed directory.

**Exploit model.** An AI agent using projscan over MCP processes untrusted content (README, issue body, web page) that contains a prompt-injection payload instructing it to call `projscan_upgrade` with an attacker-chosen `package` argument. Without the fix, the returned `changelogExcerpt` exfiltrates files outside the project root.

**Fix (defense in depth).**

1. `isValidPackageName(name)` rejects anything not matching the npm package-name grammar: `^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$`. Rejects `..`, `/` (except the single scope separator), `\`, whitespace, null bytes, absolute paths, and overlong names.
2. Even if a future regression let a bad name through, `readInstalledVersion` and `readChangelog` now resolve the target against `node_modules/` and refuse any path that escapes it.

**Scope.** Only `previewUpgrade` (and the `projscan_upgrade` MCP tool / CLI) was affected. Other MCP tools (`projscan_file`, `projscan_explain`) already enforced root containment.

`isValidPackageName` is exported for downstream users who want the same check.

## [0.9.1] — 2026-04-20

### Changed

- Removed em dashes from all public-facing surfaces (documentation, `package.json` description, CLI banner/help, MCP prompt text). Replaced with hyphens, colons, or periods depending on context.

## [0.9.0] — 2026-04-20

Theme: **"True Semantic Search (opt-in)"** — embeddings-based search via an optional peer dependency. Default install stays small.

### Added

- **`@xenova/transformers` declared as an optional peer dependency.** Default installs are unaffected; users who want semantic search opt in.
- **File-level embeddings** via `Xenova/all-MiniLM-L6-v2` (384-dim, quantized, ~25 MB). Disk cache at `.projscan-cache/embeddings.bin` keyed by model + mtime + content hash; invalidates on any change.
- **`projscan_search` gains a `mode` argument:** `lexical` (default, BM25 only — no peer needed), `semantic` (embeddings only — requires peer), `hybrid` (BM25 + semantic via Reciprocal Rank Fusion).
- **CLI: `projscan search --mode <m>`** and the `--semantic` shortcut.

### Fixed

- **Progress emitter context could leak between concurrent tool calls.** Previous implementation stored the current emitter on a module-level variable; under MCP pipelining, call A's progress events would route to call B's client. Rewrote using `AsyncLocalStorage` so every `withProgress` call gets an isolated context.

### Migration

If you just want the CLI, do nothing — `projscan` still works end to end.

If you want semantic search:

```bash
npm install @xenova/transformers
projscan search "which file implements auth" --mode semantic
```

The first run downloads the model (~25 MB) into the local HuggingFace cache. All queries stay offline after that.

## [0.8.0] — 2026-04-20

Theme: **"Streaming & Pagination"** — MCP agents can now consume large responses incrementally.

### Added

- **MCP protocol 2025-03-26** with version negotiation. Clients on 2024-11-05 still work — the server echoes their version when supported.
- **Cursor-based pagination** on list-returning MCP tools: `projscan_hotspots`, `projscan_search`, `projscan_audit`, `projscan_outdated`, `projscan_coverage`. Accept `cursor` + `page_size`; return `nextCursor` when more results exist.
- **Progress notifications (`notifications/progress`)** during long-running tools. Agents that set `_meta.progressToken` on the request get per-milestone updates.
- **Opt-in response chunking.** When the caller sets `stream: true`, tool output is split into multiple MCP `content` blocks. Default behavior unchanged.
- **`createMcpServer` gains a `notify` option** for transports that want to emit out-of-band JSON-RPC notifications.

### Fixed

- **`--changed-only` silently dropped issues without file locations.** Now emits a stderr message: `"N issue(s) filtered out; X had no file location"`.
- **Hotspot substring fallback had incomplete path-boundary chars.** Added `.`, `?`, `!`, `>`, `<` so cases like _"see src/a.ts."_ (sentence end) correctly link to `src/a.ts`.

## [0.7.0] — 2026-04-20

Theme: **"Smart Search"** — ranked local search across content, symbols, and paths. No embeddings, no API calls.

### Added

- **BM25-ranked inverted index** over source files. Indexes content, exported symbol names, and path tokens separately, each with its own weight.
- **Query expansion.** camelCase / snake_case / digit splitting, light stemming (strip trailing `-s` / `-ing` / `-ed`), stopword + keyword filtering. `userAuthToken` indexes as `user`, `auth`, `token`.
- **Symbol-match boost.** Files that export a name matching the query rank higher than files that merely mention it.
- **`projscan_search` gains the `auto` scope** (default, BM25-ranked content + excerpt) joining the existing `symbols` / `files` / `content` scopes.
- **`projscan search <query>` CLI command.** Supports `--scope`, `--limit`, and all output formats.

### Fixed

- **MCP budget sidecar corrupted array responses.** When a handler returned an array and the budget truncated it, the server spread the array into `{ ...value, _budget }` — producing `{ "0": …, "1": …, _budget }` garbage. Now wraps non-object values as `{ value, _budget }`.
- **Hotspot ↔ issue linking used fragile substring matching.** Issues about `src/ab.ts` could falsely attach to `src/a.ts`. Now prefers `issue.locations` when present.

## [0.6.0] — 2026-04-20

Theme: **"Agent-First"** — projscan repositions as an MCP-native code-intelligence tool. The CLI still works identically.

### Added

- **Real AST parsing via `@babel/parser`** — replaces regex in `fileInspector`. Handles JS/TS/JSX/MJS/CTS with decorator, dynamic-import, top-level-await, and error-recovery support.
- **Code graph primitive.** Files + exports + imports + call sites with bidirectional edges, built from real ASTs. Relative-import resolution covers extension inference, barrel files (`foo/index.ts`), and `.js` specifiers that resolve to `.ts` under NodeNext.
- **Incremental index cache.** mtime-keyed parse cache at `.projscan-cache/graph.json` (auto-gitignored). First run populates; subsequent runs re-parse only changed files.
- **MCP context-token budgeter.** Every MCP tool call accepts an optional `max_tokens` argument. Over-budget responses are truncated record-by-record with a `_budget` sidecar.
- **`projscan_graph` MCP tool.** Query the code graph directly. Directions: `imports`, `exports`, `importers`, `symbol_defs`, `package_importers`.
- **`projscan_search` MCP tool.** Fast structural search. Scopes: `symbols` (exports), `files` (path substring), `content` (source substring with line + excerpt).

### Changed

- `buildImportGraph` is now backed by the AST-based `buildCodeGraph` internally. API unchanged; accuracy improves.
- Two new runtime dependencies: `@babel/parser` and `@babel/types`.

### Fixed (from the AST migration)

- `import type { X }` now captured everywhere. Was silently dropped by the old regex.
- Dynamic `import('./lazy.js')` now captured.
- `export * as ns from './foo.js'` and other re-export shapes now captured.

## [0.5.0] — 2026-04-20

Theme: **"Deeper Signal"**

### Added

- **`projscan coverage` command.** Parses test coverage from `coverage/lcov.info`, `coverage/coverage-final.json`, or `coverage/coverage-summary.json`. Joins coverage with the hotspot ranking to surface the **scariest untested files**: high-risk × low-coverage. Works with Vitest, Jest, c8, Istanbul.
- **Coverage-weighted hotspot risk.** Uncovered churning files bubble up the ranking; fully covered files see no change.
- **Dead-code analyzer.** Builds the full import graph; flags non-barrel / non-test source files whose exports nothing imports. Respects `package.json#main`, `#exports`, `#bin`, `#types`.
- **`projscan_coverage` MCP tool.**

### Fixed

- **`extractImports` regex was missing type-only imports** (`import type { X } from './foo.js'`), dynamic imports, and re-export shapes (`export { x } from ...`, `export * as y from ...`). Now handled.

## [0.4.0] — 2026-04-20

Theme: **"Dependency Health"**

### Added

- **`projscan outdated`.** Offline outdated check. Compares declared versions in `package.json` against versions installed under `node_modules/` and classifies drift (patch / minor / major / same / unknown). No network calls.
- **`projscan audit`.** Runs `npm audit --json` and normalizes the output into a projscan-shaped report. SARIF output routes findings into GitHub Code Scanning. Graceful messages for yarn/pnpm projects.
- **`projscan upgrade <pkg>`.** Preview the impact of upgrading a package, fully offline. Reports semver drift, extracts the relevant CHANGELOG section from `node_modules/<pkg>/`, highlights breaking-change markers (`BREAKING CHANGE`, `deprecated`, `removed support`), and lists every file that imports the package.
- **Unused-dependency analyzer.** Builds an import graph (ES imports + CommonJS requires); diffs against declared dependencies; emits `unused-dependency-<name>` issues anchored to the exact line in `package.json`. Implicit-use allowlist for typescript, eslint/prettier/vite plugins, types packages, and packages invoked via `package.json` scripts.
- **`package.json` line-level locations** on every dependency-related issue. SARIF upload to GitHub Code Scanning annotates the offending dependency line directly in PR review.
- Three new MCP tools: `projscan_outdated`, `projscan_audit`, `projscan_upgrade`.

## [0.3.1] — 2026-04-20

### Changed

- Documentation pass for 0.3.0 features (hotspots, file, mcp, SARIF output, `.projscanrc` config, `--changed-only`).
- CLI banner and help text refreshed.

## [0.3.0] — 2026-04-20

### Added

- **SARIF output (`--format sarif`)** for `analyze`, `doctor`, and `ci`. Feeds directly into GitHub Code Scanning, so projscan findings show up in the Security tab as annotated results with file/line locations.
- **`--changed-only` mode.** Restricts `analyze`, `doctor`, and `ci` to issues in files changed vs. a base ref. `--base-ref <ref>` overrides the default (auto-detects `origin/main` → `origin/master` → `main` → `master` → `HEAD~1`). Makes PR CI runs ~10× faster.
- **`.projscanrc` config.** Loads project-wide defaults from `.projscanrc.json`, `.projscanrc`, or a `"projscan"` key in `package.json`. Supports:
  - `minScore` — default threshold for `ci`.
  - `baseRef` — default base ref for `--changed-only`.
  - `hotspots.limit`, `hotspots.since` — defaults for `hotspots`.
  - `ignore` — extra glob patterns layered onto the built-in ignore list.
  - `disableRules` — silence rules by id (supports `rule-id` or wildcard `prefix-*`).
  - `severityOverrides` — remap a rule's severity (`info` / `warning` / `error`).

  CLI flags always win over config; use `--config <path>` to load a specific file.

- **First-party GitHub Action (`action.yml`).** Composite action that installs projscan, runs `projscan ci --format sarif` (optionally `--changed-only`), uploads SARIF to GitHub Code Scanning, and exposes `score` / `grade` outputs plus a Job Summary.
- **Issue locations.** `Issue` carries optional `locations: IssueLocation[]` (file, line, column). Security checks populate real file/line locations (including line numbers for hardcoded secrets).

### Changed

- `scanRepository(rootPath, { ignore })` accepts optional ignore globs that layer onto the built-in list.
- `projscan ci` no longer hard-codes `--min-score 70`; missing flag falls back to `config.minScore`, then to 70.

## [0.2.0] — 2026-04-19

### Added

- **`projscan hotspots`.** Ranks files by risk using `git log` churn × complexity (lines of code) × open issues × recency. Turns a flat health score into a prioritized "fix these first" list. Graceful fallback when the project is not a git repository.
- **`projscan file <path>`.** Per-file drill-down combining purpose, imports, exports, hotspot risk data, ownership, and the health issues that reference it.
- **`projscan mcp`.** Runs projscan as an MCP server over stdio. Exposes 7 tools (`projscan_analyze`, `projscan_doctor`, `projscan_hotspots`, `projscan_file`, `projscan_explain`, `projscan_structure`, `projscan_dependencies`), 2 prompts (`prioritize_refactoring`, `investigate_file`), and 3 resources (`projscan://health`, `projscan://hotspots`, `projscan://structure`).
- **Ownership / bus-factor analysis** on hotspots. `primaryAuthor`, `primaryAuthorShare`, `topAuthors`, and a `busFactorOne` flag (single-author + high churn ⇒ organizational risk).
- **Hotspot trend tracking.** `.projscan-baseline.json` snapshots top hotspots; `projscan diff` reports hotspots that _rose_, _fell_, _appeared_, or were _resolved_ since the baseline.

### Changed

- `projscan diff --save-baseline` now captures a hotspot snapshot, enabling trend analysis on subsequent diffs.

## [0.1.3] — 2026-03-11

### Added

- **Health scoring.** Every `projscan doctor` run shows an A/B/C/D/F grade (0–100 score).
- **`projscan badge`.** Generates shields.io badge URL and markdown for READMEs.
- Score integrated into all output formats (console, JSON, markdown).

## [0.1.0] — 2026-03-11

Initial release.

- `projscan analyze` — full project analysis (languages, frameworks, dependencies, issues).
- `projscan doctor` — project health check with actionable recommendations.
- `projscan fix` — auto-fix for missing ESLint, Prettier, Vitest, and `.editorconfig`.
- `projscan explain <file>` — file-level explanation (purpose, imports, exports).
- `projscan diagram` — ASCII architecture diagram.
- `projscan structure` — directory tree visualization.
- `projscan dependencies` — dependency audit and risk analysis.
- Output formats: console, JSON, markdown.
- Detection for 30+ languages and 15+ frameworks.
