# Baseframe Verify — Merge-Gate GitHub Action

Run `veris verify --github` and `agentflight guard --once` on pull requests, fail the check when verification or proof is missing, and upload the **Review Passport** as a workflow artifact.

## Workflow Usage

Add `.github/workflows/baseframe-gate.yml` to your repository:

```yaml
name: Baseframe Verify Gate

on:
  pull_request:

permissions:
  contents: read
  pull-requests: write
  checks: write

jobs:
  verify-gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - uses: abhiyoheswaran1/projscan/gate@v5.2.0
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

*(Pin `abhiyoheswaran1/projscan/gate@v5.2.0` for reproducible CI runs, or use `abhiyoheswaran1/projscan/gate@main` for rolling updates.)*

## What It Checks

1. **VerisKit (`veris verify --github`)**: runs your repository's existing typecheck, unit tests, and linter, posts a sticky PR comment and GitHub Check Run, and returns exit `0` (`Verified`), `1` (`Failed`), or `2` (`Partial`). By default (`partial-ok: 'false'`), a **`Partial` verdict fails the merge gate**. If a repository explicitly configures `partial-ok: 'true'`, the GitHub Actions job summary visibly records `partial verdict accepted by configuration`.
2. **AgentFlight (`agentflight guard --once`)**: validates recorded proof, freshness, and Baseframe gates against the pull request diff (`--base origin/<base_ref>` when available).
3. **Metadata-only Review Passport artifact**: uploads only `.agentflight/reports/*-review-passport.json`, `*-review-passport.md` (or legacy `passport.json`/`passport.md`), `.baseframe/agent-workflow.json`, and `.baseframe/evidence/**/*.json` via `actions/upload-artifact@v4`. Full handoff/proof/replay reports and raw VerisKit run logs are **not** uploaded.
4. **Hard gate**: exits `1` if VerisKit fails (or returns `Partial` under the default `partial-ok: 'false'`), AgentFlight Guard fails, or no Review Passport is present.

## Blocked vs. Passing Pull Requests

See the live public demonstration repository **[abhiyoheswaran1/baseframe-verify-demo](https://github.com/abhiyoheswaran1/baseframe-verify-demo)** running `abhiyoheswaran1/projscan/gate@v5.1.0`:

| Pull Request | VerisKit (`veris verify --github`) | AgentFlight (`agentflight guard --once`) | Review Passport Artifact | Gate Outcome |
| --- | --- | --- | --- | --- |
| **[PR #1 — Missing proof](https://github.com/abhiyoheswaran1/baseframe-verify-demo/pull/1)** ([run](https://github.com/abhiyoheswaran1/baseframe-verify-demo/actions/runs/51440329345)) | `Verified` (exit `0`, Check Run posted) | Missing session / proof (exit `1`) | Missing | **Blocked** (red) |
| **[PR #2 — Verified Review Passport](https://github.com/abhiyoheswaran1/baseframe-verify-demo/pull/2)** ([run](https://github.com/abhiyoheswaran1/baseframe-verify-demo/actions/runs/51440330349)) | `Verified` (exit `0`, Check Run + PR report posted) | `Ready for review` (exit `0`) | Uploaded (`baseframe-review-passport`) | **Passed** (green) |

### Blocked PR (missing proof / failing check)

![Baseframe Verify Merge Gate blocking an unproven pull request](assets/pr-blocked.svg)

### Passing PR (verified checks + Review Passport uploaded)

![Baseframe Verify Merge Gate passing a verified pull request with Review Passport](assets/pr-passing.svg)

## Inputs

| Input | Default | Description |
| --- | --- | --- |
| `working-directory` | `.` | Repository directory to verify |
| `node-version` | `22` | Node.js version configured by `actions/setup-node@v4` |
| `veriskit-version` | `latest` | npm version or tag of `veriskit` |
| `agentflight-version` | `latest` | npm version or tag of `agentflight` |
| `partial-ok` | `false` | Pass `--partial-ok` to `veris verify` (default `false` fails on `Partial` verdicts; when `true`, prints `partial verdict accepted by configuration` in the job summary) |
| `publish-github` | `true` | Pass `--github` to `veris verify` (Check Run + PR comment) |
| `base-ref` | `''` | Optional git base ref for `agentflight guard --once --base` |
| `upload-artifact` | `true` | Upload Review Passport and evidence as a workflow artifact |
| `artifact-name` | `baseframe-review-passport` | Name of the uploaded workflow artifact |
| `retention-days` | `30` | Artifact retention in days |

## Outputs

| Output | Description |
| --- | --- |
| `veris-exit-code` | Exit code returned by `veris verify` |
| `agentflight-exit-code` | Exit code returned by `agentflight guard --once` |
| `passport-json-path` | Path to the latest Review Passport JSON file, if found |
| `passport-markdown-path` | Path to the latest Review Passport Markdown file, if found |
| `gate-status` | `passed` or `blocked` |

## Using This Across Multiple Repositories?

The single-repository Action is free and open source. For one shared policy enforced across every repository, hosted metadata-only Review Passport audit history, and cross-repository verdicts and token cost, see **[Baseframe Verify Team](https://www.baseframelabs.com/team)**.
