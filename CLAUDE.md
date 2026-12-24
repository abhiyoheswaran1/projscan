# CLAUDE.md

## Required Coding Workflow

Use Superpowers as the mandatory coding-agent workflow for this repository.
Before coding, refactoring, debugging, reviewing, or planning substantial work,
check and follow the relevant skills from:

https://github.com/obra/superpowers

Use projscan as the standard code-intelligence and quality tool for coding work:

https://www.npmjs.com/package/projscan?activeTab=readme

In this repository, prefer the local CLI so the command reflects the current
checkout:

```sh
node ./dist/cli/index.js doctor
node ./dist/cli/index.js hotspots
node ./dist/cli/index.js search "<query>"
node ./dist/cli/index.js file <path>
node ./dist/cli/index.js ci --changed-only
```

For other repositories, or when the local CLI is unavailable, use the published
package with `projscan` or `npx -y projscan`.

For non-trivial coding tasks, use targeted projscan commands before editing to
understand structure, hotspots, impact, and project health. Before completing
substantial implementation, review, or release work, include `projscan doctor`
or `projscan ci --changed-only` in the verification set alongside the relevant
tests, lint, typecheck, build, and smoke checks. Document any tolerated projscan
findings instead of silently ignoring them.

## Baseframe Verify Dogfood Loop (Required for Pull Requests)

This repository dogfoods the full **Baseframe Verify** suite configured in
`.baseframe/config.json` and enforced on pull requests by
`.github/workflows/baseframe-gate.yml` (`./gate`).

Before opening a pull request, run the local verification loop and attach the
session proof + Review Passport so the merge gate passes in CI:

```sh
TASK_ID="projscan-<short-slug>"

# 1. Risk assessment (ProjScan)
node ./dist/cli/index.js assess --intent "<intent>" --task-id "$TASK_ID" --emit-baseframe

# 2. Task contract (AgentLoopKit)
npx --yes agentloopkit@latest create-task \
  --from-projscan ".baseframe/evidence/$TASK_ID/projscan-assessment.json" \
  --acceptance "<checkable acceptance criterion>"

# 3. Verified session + Review Passport (AgentFlight)
npx --yes agentflight@latest start --from-task ".baseframe/evidence/$TASK_ID/agentloopkit-task.json"
# ... make edits ...
npx --yes agentflight@latest verify -- npm run typecheck
npx --yes agentflight@latest verify -- npm run lint
npx --yes agentflight@latest verify -- npm run build
npx --yes agentflight@latest verify -- npm test
npx --yes agentflight@latest guard --once
npx --yes agentflight@latest finish

# 4. Gate reconciliation + independent verdict (AgentLoopKit + VerisKit)
npx --yes agentloopkit@latest check-gates \
  --baseframe-task-id "$TASK_ID" \
  --from-agentflight ".baseframe/evidence/$TASK_ID/agentflight-result.json"
npx --yes veriskit@latest verify
```

Stage the PR's Review Passport and session proof before pushing (AgentFlight's
local `.gitignore` excludes runtime directories by default):

```sh
git add -f .agentflight/current/session.json .agentflight/sessions/*.json \
  .agentflight/reports/*-review-passport.* .agentflight/evidence/ \
  .baseframe/agent-workflow.json ".baseframe/evidence/$TASK_ID/"
```
