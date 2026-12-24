# AgentFlight Review Passport

Readiness: Ready for review
Next action: Share the Review Passport and handoff packet for scoped review.

## Summary

- Task: Fix Pass 1+2 security and reliability bugs (v5.1.1)
- Session: af-20261224-201753-fix-pass-1-2-security-and-reliability-bugs-v5-1-1
- Changed files: 78
- Risk: high
- Verification: 6 passed, 0 failed
- Proof gaps: 0

## Verification

- passed: npm run typecheck (exit 0)
- passed: npm run lint (exit 0)
- passed: npx eslint . (exit 0)
- passed: npm run build (exit 0)
- passed: node dist/cli/index.js ci --min-score 90 (exit 0)
- passed: npx vitest run tests/docs/proveDocs.test.ts tests/gate/action.test.ts tests/mcp/registryDescriptor.test.ts tests/mcp/releaseWorkflow.test.ts tests/core/suiteConfig.test.ts tests/core/baseframeAssessment.test.ts tests/scripts/collectLeads.test.ts (exit 0)

## Review Focus

- .github/mcp-registry/server.json: configuration or CI path; proof current
- package-lock.json: dependency metadata changed; proof current
- package.json: dependency metadata changed; proof current
- gate/action.yml: unknown file; proof current
- scripts/collect-leads.mjs: unknown file; proof current
- src/analyzers/architectureCheck.ts: source code; proof current
- src/cli/_shared.ts: source code; proof current
- src/cli/architectureLayers.ts: source code; proof current

## Proof Gaps

- none

## Baseframe
- Task: projscan-marathon-01
- Readiness: ready_for_review
- Result: .baseframe/evidence/projscan-marathon-01/agentflight-result.json
- Gates: passed npm run typecheck, passed npm run lint, passed npx eslint ., passed npm run build, passed node dist/cli/index.js ci --min-score 90, passed npx vitest run tests/docs/proveDocs.test.ts tests/gate/action.test.ts tests/mcp/registryDescriptor.test.ts tests/mcp/releaseWorkflow.test.ts tests/core/suiteConfig.test.ts tests/core/baseframeAssessment.test.ts tests/scripts/collectLeads.test.ts, skipped projscan preflight --mode before_commit --format json, skipped projscan doctor --format json, skipped projscan bug-hunt --format json, skipped projscan file src/core/workplan.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot src/core/workplan.ts" --format json, skipped projscan quality-scorecard --format json, skipped projscan file src/cli/_shared.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot src/cli/_shared.ts" --format json, skipped projscan file tests/cli/start.test.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot tests/cli/start.test.ts" --format json, skipped projscan file src/types.ts --format json, skipped projscan simulate --plan "Reduce the risk behind Hotspot src/types.ts" --format json, skipped projscan assess --mode fix-first --format json
## Artifacts

- passport-json: .agentflight/reports/af-20261224-201753-fix-pass-1-2-security-and-reliability-bugs-v5-1-1-review-passport.json
- passport-markdown: .agentflight/reports/af-20261224-201753-fix-pass-1-2-security-and-reliability-bugs-v5-1-1-review-passport.md
- handoff: .agentflight/reports/af-20261224-201753-fix-pass-1-2-security-and-reliability-bugs-v5-1-1-handoff.md
- report: .agentflight/reports/af-20261224-201753-fix-pass-1-2-security-and-reliability-bugs-v5-1-1-proof.md
- replay: .agentflight/reports/af-20261224-201753-fix-pass-1-2-security-and-reliability-bugs-v5-1-1-replay.html
- resume: .agentflight/reports/af-20261224-201753-fix-pass-1-2-security-and-reliability-bugs-v5-1-1-resume.md
- baseframe-result: .baseframe/evidence/projscan-marathon-01/agentflight-result.json

## Integrity

- Hash algorithm: sha256
- Fingerprint: 792fb0157284a72db3fdf04d4711d51c93ffc36ee366a82e564a34c84cd3fa32

Local only: no upload, no telemetry, no automatic PR comment.
