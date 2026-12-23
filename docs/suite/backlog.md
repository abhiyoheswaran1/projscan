# Baseframe Verify — Prospect Feature Backlog

**Build discipline rule:** Build a requested feature **only** when:
1. **Two distinct prospects** independently asked for it, **OR**
2. **One paying design-partner team** asked for it.

Everything else stays in this backlog without writing code. Do not start any Phase 3 hosted feature until **2 teams have committed to pay**.

## Triage Queue

| ID | Requested Capability | Tool / Area | Prospect Count | Paying Team? | Eligible to Build? | Evidence / Call Note Issue | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| *(empty)* | — | — | 0 | No | No | — | Log prospect requests after discovery calls using GitHub issues tagged with prospect + willingness-to-pay. |

## Deferred Until Phase 3 Gate (2 Paying Teams)

These are already scoped in the 90-day plan and explicitly **locked** until two teams commit:

1. **Team token & metadata-only ingest endpoint** (private repo; rejects any payload containing source file contents).
2. **Hosted Review Passport history view** (per-team list by repo & PR, status, proof gaps, token cost, CSV/JSON export).
3. **Org-wide shared readiness policy** (fetched by `gate/action.yml`; cannot be weakened per-repo).
4. **Stripe subscription <-> team token billing gate** (lapsed subscription pauses ingest while keeping the free gate working).
