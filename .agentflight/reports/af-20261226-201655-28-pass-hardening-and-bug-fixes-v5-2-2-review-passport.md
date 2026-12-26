# AgentFlight Review Passport

Readiness: Ready for review
Next action: Share the Review Passport and handoff packet for scoped review.

## Summary

- Task: 28-pass hardening and bug fixes (v5.2.2)
- Session: af-20261226-201655-28-pass-hardening-and-bug-fixes-v5-2-2
- Changed files: 301
- Risk: high
- Verification: 6 passed, 0 failed
- Proof gaps: 0

## Verification

- passed: npm run typecheck (exit 0)
- passed: npm run lint (exit 0)
- passed: npx eslint . (exit 0)
- passed: npm run build (exit 0)
- passed: node dist/cli/index.js ci --min-score 90 (exit 0)
- passed: npx vitest run tests/core/baseframeAssessment.test.ts tests/docs/proveDocs.test.ts tests/mcp/registryDescriptor.test.ts tests/mcp/releaseWorkflow.test.ts tests/gate/action.test.ts (exit 0)

## Review Focus

- src/mcp/tokenBudget.ts: credential-handling path; proof current
- .github/mcp-registry/server.json: configuration or CI path; proof current
- src/fixes/eslintFix.ts: configuration or CI path; proof current
- src/fixes/prettierFix.ts: configuration or CI path; proof current
- package-lock.json: dependency metadata changed; proof current
- package.json: dependency metadata changed; proof current
- src/analyzers/architectureCheck.ts: source code; proof current
- src/analyzers/crossPackageImportCheck.ts: source code; proof current

## Proof Gaps

- none

## Baseframe
- Task: projscan-100pass-01
- Readiness: ready_for_review
- Result: .baseframe/evidence/projscan-100pass-01/agentflight-result.json
- Gates: passed npm run typecheck, passed npm run lint, passed npx eslint ., passed npm run build, passed node dist/cli/index.js ci --min-score 90, passed npx vitest run tests/core/baseframeAssessment.test.ts tests/docs/proveDocs.test.ts tests/mcp/registryDescriptor.test.ts tests/mcp/releaseWorkflow.test.ts tests/gate/action.test.ts, skipped projscan preflight --mode before_commit --format json, skipped projscan doctor --format json, skipped projscan bug-hunt --format json, skipped projscan file src/core/prove.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot src/core/prove.ts" --format json, skipped projscan quality-scorecard --format json, skipped projscan file src/core/feedback.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot src/core/feedback.ts" --format json, skipped projscan file src/cli/_shared.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot src/cli/_shared.ts" --format json, skipped projscan file tests/cli/start.test.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot tests/cli/start.test.ts" --format json, skipped projscan assess --mode fix-first --format json
## Artifacts

- passport-json: .agentflight/reports/af-20261226-201655-28-pass-hardening-and-bug-fixes-v5-2-2-review-passport.json
- passport-markdown: .agentflight/reports/af-20261226-201655-28-pass-hardening-and-bug-fixes-v5-2-2-review-passport.md
- handoff: .agentflight/reports/af-20261226-201655-28-pass-hardening-and-bug-fixes-v5-2-2-handoff.md
- report: .agentflight/reports/af-20261226-201655-28-pass-hardening-and-bug-fixes-v5-2-2-proof.md
- replay: .agentflight/reports/af-20261226-201655-28-pass-hardening-and-bug-fixes-v5-2-2-replay.html
- resume: .agentflight/reports/af-20261226-201655-28-pass-hardening-and-bug-fixes-v5-2-2-resume.md
- baseframe-result: .baseframe/evidence/projscan-100pass-01/agentflight-result.json

## Integrity

- Hash algorithm: sha256
- Fingerprint: 5a6833864e6c053ca38ea38b6a272ffe43dcef1c64d0b9fcb59d125273d5c9ba

Local only: no upload, no telemetry, no automatic PR comment.
