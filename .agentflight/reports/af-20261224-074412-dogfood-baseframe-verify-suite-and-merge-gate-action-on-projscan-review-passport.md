# AgentFlight Review Passport

Readiness: Ready for review
Next action: Share the Review Passport and handoff packet for scoped review.

## Summary

- Task: Dogfood Baseframe Verify suite and merge-gate Action on projscan
- Session: af-20261224-074412-dogfood-baseframe-verify-suite-and-merge-gate-action-on-projscan
- Changed files: 8
- Risk: high
- Verification: 6 passed, 0 failed
- Proof gaps: 0

## Verification

- passed: npm run typecheck (exit 0)
- passed: npm run lint (exit 0)
- passed: npx eslint . (exit 0)
- passed: npm run build (exit 0)
- passed: node dist/cli/index.js ci --min-score 90 (exit 0)
- passed: npx vitest run tests/core/baseframeAssessment.test.ts tests/core/suiteConfig.test.ts tests/gate/action.test.ts (exit 0)

## Review Focus

- .github/workflows/baseframe-gate.yml: configuration or CI path; proof current
- eslint.config.js: configuration or CI path; proof current
- vitest.config.ts: configuration or CI path; proof current
- .baseframe/config.json: unknown file; proof current
- src/core/baseframeAssessment.ts: source code; proof current
- .agentflight/config.json: AgentFlight project config
- tests/core/baseframeAssessment.test.ts: tests file; proof current
- CLAUDE.md: docs file

## Proof Gaps

- none

## Baseframe
- Task: dogfood-baseframe-verify-01
- Readiness: ready_for_review
- Result: .baseframe/evidence/dogfood-baseframe-verify-01/agentflight-result.json
- Gates: passed npm run typecheck, passed npm run lint, passed npx eslint ., passed npm run build, passed node dist/cli/index.js ci --min-score 90, passed npx vitest run tests/core/baseframeAssessment.test.ts tests/core/suiteConfig.test.ts tests/gate/action.test.ts, skipped projscan file src/core/workplan.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot src/core/workplan.ts" --format json, skipped projscan quality-scorecard --format json, skipped projscan file src/cli/_shared.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot src/cli/_shared.ts" --format json, skipped projscan file tests/cli/start.test.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot tests/cli/start.test.ts" --format json, skipped projscan file src/types.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot src/types.ts" --format json, skipped projscan file tests/core/start.test.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot tests/core/start.test.ts" --format json, skipped projscan assess --mode fix-first --format json, skipped projscan preflight --mode before_commit --format json
## Artifacts

- passport-json: .agentflight/reports/af-20261224-074412-dogfood-baseframe-verify-suite-and-merge-gate-action-on-projscan-review-passport.json
- passport-markdown: .agentflight/reports/af-20261224-074412-dogfood-baseframe-verify-suite-and-merge-gate-action-on-projscan-review-passport.md
- handoff: .agentflight/reports/af-20261224-074412-dogfood-baseframe-verify-suite-and-merge-gate-action-on-projscan-handoff.md
- report: .agentflight/reports/af-20261224-074412-dogfood-baseframe-verify-suite-and-merge-gate-action-on-projscan-proof.md
- replay: .agentflight/reports/af-20261224-074412-dogfood-baseframe-verify-suite-and-merge-gate-action-on-projscan-replay.html
- resume: .agentflight/reports/af-20261224-074412-dogfood-baseframe-verify-suite-and-merge-gate-action-on-projscan-resume.md
- baseframe-result: .baseframe/evidence/dogfood-baseframe-verify-01/agentflight-result.json

## Integrity

- Hash algorithm: sha256
- Fingerprint: 16969e2dbbf740608cbeb81719af3acd200f3afa92033f6cc2099ab23ea88da3

Local only: no upload, no telemetry, no automatic PR comment.
