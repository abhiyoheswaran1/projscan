# Baseframe Verify — 5-Minute Quickstart

Go from a fresh git repository to a verified **Review Passport** and **VerisKit** verdict in under five minutes. No global install, no account, and no source code leaves your machine.

## Prerequisites

- Node.js `>= 20`
- A git repository with at least one commit and a `package.json` test script

## Step 1: Initialize the Repo (Once)

Initialize the local harnesses and shared `.baseframe/config.json` in your repository root:

```bash
mkdir -p .baseframe
cat <<'EOF' > .baseframe/config.json
{
  "schemaVersion": "1.0",
  "suite": "baseframe-verify",
  "taskPrefix": "task",
  "tools": {
    "projscan": { "enabled": true, "configPath": ".projscanrc.json" },
    "agentloopkit": { "enabled": true, "configPath": "agentloop.config.json" },
    "agentflight": { "enabled": true, "configPath": ".agentflight/config.json" },
    "veriskit": { "enabled": true, "configPath": ".veris/config.json" },
    "tokentrace": { "enabled": false, "mode": "read-only" }
  },
  "verification": {
    "commands": ["npm test"]
  },
  "gate": {
    "requireVeris": true,
    "requireAgentFlight": true,
    "partialOk": false
  }
}
EOF

npx --yes agentloopkit@latest init --local-only
npx --yes agentflight@latest init
npx --yes veriskit@latest init
```

Every tool keeps its own native config and commands working unchanged.

## Step 2: Pick a Task ID and Assess Risk (ProjScan)

Choose a filesystem-safe task ID (letters, digits, `-`, `_`, starting and ending with a letter or digit):

```bash
TASK_ID="first-passport-01"
INTENT="Add password reset validation"

npx --yes projscan@latest assess \
  --intent "$INTENT" \
  --task-id "$TASK_ID" \
  --emit-baseframe
```

Output written:
- `.baseframe/evidence/first-passport-01/projscan-assessment.json`
- `.baseframe/agent-workflow.json`

## Step 3: Create the Task Contract (AgentLoopKit)

Turn the ProjScan assessment into a scoped task contract with explicit acceptance criteria:

```bash
npx --yes agentloopkit@latest create-task \
  --from-projscan ".baseframe/evidence/$TASK_ID/projscan-assessment.json" \
  --acceptance "Password reset tokens expire cleanly and tests pass"
```

Output written:
- `.baseframe/evidence/first-passport-01/agentloopkit-task.json`

## Step 4: Start the Session, Make Changes, and Capture Proof (AgentFlight)

Start an AgentFlight session linked to the task contract, make your edit (or let your coding agent make it), run real verification commands, and finish to mint the Review Passport:

```bash
npx --yes agentflight@latest start \
  --from-task ".baseframe/evidence/$TASK_ID/agentloopkit-task.json"

# ... make or review the agent's code changes ...

npx --yes agentflight@latest verify -- npm test
npx --yes agentflight@latest guard --once
npx --yes agentflight@latest finish
```

Outputs written:
- `.agentflight/reports/<session-id>-review-passport.json` and `.agentflight/reports/<session-id>-review-passport.md` (the **Review Passport**)
- `.baseframe/evidence/first-passport-01/agentflight-result.json`

## Step 5: Reconcile Gates & Produce a Final Verdict (AgentLoopKit + VerisKit)

Reconcile AgentFlight's evidence against AgentLoopKit's required gates, then run VerisKit's independent verdict:

```bash
npx --yes agentloopkit@latest check-gates \
  --baseframe-task-id "$TASK_ID" \
  --from-agentflight ".baseframe/evidence/$TASK_ID/agentflight-result.json"

npx --yes veriskit@latest verify
```

## Optional: Check Local AI CLI Cost (TokenTrace)

If you use Claude Code or Codex locally and want token/cost visibility without sending logs anywhere:

```bash
npx --yes tokentrace@latest digest --json
```

## Next Step: Enforce on Pull Requests

Add the free merge-gate GitHub Action (`gate/action.yml`) to your repository so no pull request merges without proof. See [Merge-Gate Action](../../gate/README.md).
