# Baseframe Verify — Local-First Verification Suite

**No AI-written code merges without proof.**

Baseframe Verify connects **four verification tools plus TokenTrace** from Baseframe Labs so engineering teams using Claude Code, Codex, Cursor, or other coding agents can orient a repository, scope work, verify changes, hand off a Review Passport, and inspect local AI cost without sending source code off the machine.

## How the Tools Fit Together

| Step | Tool | Question It Answers | Licence | Status |
| --- | --- | --- | --- | --- |
| 1 | **[ProjScan](https://github.com/abhiyoheswaran1/projscan)** | Is the repository healthy and what is risky? | MIT | Active (CLI + 51-tool MCP) |
| 2 | **[AgentLoopKit](https://github.com/abhiyoheswaran1/AgentLoopKit)** | What should the agent do next, within what scope? | MIT | Active (CLI + MCP) |
| 3 | **[AgentFlight](https://github.com/abhiyoheswaran1/AgentFlight)** | Is the agent's work backed by proof? | Apache-2.0 | Stable (Review Passport + Guard) |
| 4 | **[VerisKit](https://github.com/abhiyoheswaran1/veris)** | Can the verification result be trusted? | MIT | Active (CLI + MCP + PR Check Run) |
| Optional | **[TokenTrace](https://github.com/abhiyoheswaran1/tokentrace)** | What did the local AI CLI runs cost? | MIT | Maintenance mode (read-only cost queries) |

Every free tool runs 100% locally: no account, no telemetry, no LLM calls, and no source code leaving your machine.

## Natural Workflow Order

```text
1. ProjScan      -> assesses repo risk & emits .baseframe/evidence/<task-id>/projscan-assessment.json
2. AgentLoopKit  -> turns assessment into .baseframe/evidence/<task-id>/agentloopkit-task.json
3. AgentFlight   -> runs verification, checks proof freshness, writes Review Passport + agentflight-result.json
4. VerisKit      -> runs project checks and outputs a verified / failed / partial verdict (+ GitHub Check Run)
5. TokenTrace    -> (optional) reads local token & cost totals via `tokentrace digest --json`
```

## Shared Configuration Location

Suite-level defaults live in a single optional file:

```text
.baseframe/config.json
```

Each tool's own commands and native config files (`.projscanrc.json`, `agentloop.config.json`, `.agentflight/config.json`, `.veris/config.json`) continue working unchanged. You can adopt one tool at a time or use all four together.

Example `.baseframe/config.json`:

```json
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
    "commands": ["npm run typecheck", "npm test"]
  },
  "gate": {
    "requireVeris": true,
    "requireAgentFlight": true,
    "partialOk": false
  }
}
```

## Guides & References

- **[5-Minute Quickstart](./quickstart.md)** — Go from a fresh repository to a Review Passport and VerisKit verdict in under five minutes.
- **[Merge-Gate GitHub Action](../../gate/README.md)** — Block pull requests when proof is missing and upload the Review Passport as a workflow artifact ([live demo repo](https://github.com/abhiyoheswaran1/baseframe-verify-demo): [blocked PR #1](https://github.com/abhiyoheswaran1/baseframe-verify-demo/pull/1), [passing PR #2](https://github.com/abhiyoheswaran1/baseframe-verify-demo/pull/2)).
- **[Toolchain Audit](./audit.md)** — Licences, versions, baseline CI status, and `.baseframe/` JSON schemas.
- **[Commercial Architecture & Engineering Brief](./pro-architecture.md)** — Free vs. paid boundary, hosted control plane design, offline enterprise licensing, and staged build gates.
- **[Baseframe Suite v1 JSON Contract](../integrations/baseframe-suite-v1.md)** — Detailed artifact schemas under `.baseframe/evidence/<task-id>/`.

## Using This at Work?

All four verification tools plus TokenTrace and the single-repository GitHub Action are free and open source. If you are rolling out Baseframe Verify across a team (shared policy across repositories, hosted metadata-only Review Passport audit trail, bypass approvals, cross-repo cost & verdict view, and hands-on setup), see **[baseframelabs.com/team](https://www.baseframelabs.com/team)**.
