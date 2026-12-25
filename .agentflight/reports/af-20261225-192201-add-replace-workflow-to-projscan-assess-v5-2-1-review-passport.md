# AgentFlight Review Passport

Readiness: Ready for review
Next action: Share the Review Passport and handoff packet for scoped review.

## Summary

- Task: Add --replace-workflow to projscan assess (v5.2.1)
- Session: af-20261225-192201-add-replace-workflow-to-projscan-assess-v5-2-1
- Changed files: 9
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

- .github/mcp-registry/server.json: configuration or CI path; proof current
- package-lock.json: dependency metadata changed; proof current
- package.json: dependency metadata changed; proof current
- src/cli/commands/assess.ts: source code; proof current
- src/core/baseframeAssessment.ts: source code; proof current
- tests/core/baseframeAssessment.test.ts: tests file; proof current
- tests/docs/proveDocs.test.ts: tests file; proof current
- CHANGELOG.md: docs file

## Proof Gaps

- none

## Baseframe
- Task: projscan-pilot-fixes-01
- Readiness: ready_for_review
- Result: .baseframe/evidence/projscan-pilot-fixes-01/agentflight-result.json
- Gates: passed npm run typecheck, passed npm run lint, passed npx eslint ., passed npm run build, passed node dist/cli/index.js ci --min-score 90, passed npx vitest run tests/core/baseframeAssessment.test.ts tests/docs/proveDocs.test.ts tests/mcp/registryDescriptor.test.ts tests/mcp/releaseWorkflow.test.ts tests/gate/action.test.ts, skipped projscan file src/core/prove.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot src/core/prove.ts" --format json, skipped projscan quality-scorecard --format json, skipped projscan file src/core/feedback.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot src/core/feedback.ts" --format json, skipped projscan file src/cli/_shared.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot src/cli/_shared.ts" --format json, skipped projscan file tests/cli/start.test.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot tests/cli/start.test.ts" --format json, skipped projscan file src/types.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot src/types.ts" --format json, skipped projscan assess --mode fix-first --format json, skipped projscan preflight --mode before_commit --format json
## Artifacts

- passport-json: .agentflight/reports/af-20261225-192201-add-replace-workflow-to-projscan-assess-v5-2-1-review-passport.json
- passport-markdown: .agentflight/reports/af-20261225-192201-add-replace-workflow-to-projscan-assess-v5-2-1-review-passport.md
- handoff: .agentflight/reports/af-20261225-192201-add-replace-workflow-to-projscan-assess-v5-2-1-handoff.md
- report: .agentflight/reports/af-20261225-192201-add-replace-workflow-to-projscan-assess-v5-2-1-proof.md
- replay: .agentflight/reports/af-20261225-192201-add-replace-workflow-to-projscan-assess-v5-2-1-replay.html
- resume: .agentflight/reports/af-20261225-192201-add-replace-workflow-to-projscan-assess-v5-2-1-resume.md
- baseframe-result: .baseframe/evidence/projscan-pilot-fixes-01/agentflight-result.json

## Integrity

- Hash algorithm: sha256
- Fingerprint: 982097b67010c7c47210d7f25847b8bc6c3be225ee24b4f083f6830475b978ed

Local only: no upload, no telemetry, no automatic PR comment.
