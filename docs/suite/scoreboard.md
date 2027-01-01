# Baseframe Verify — 90-Day Scoreboard

*Updated every Friday. Day 1: 22 December 2026 · Kill check (Day 45): 5 February 2027 · Goal (Day 90): 22 March 2027.*

## Checkpoints & Kill Criterion

| Checkpoint | Target Date | Target | Current Status |
| --- | --- | --- | --- |
| **Phase 1 done** | 4 January 2027 | Six tasks merged, all five tools updated, Team page live with working payment + booking links | **Complete (2026-12-23, 12 days ahead of schedule)** — Tasks 1–6 merged & released (`projscan@5.1.0`, `agentloopkit@1.2.1`, `agentflight@0.16.2`, `veriskit@0.8.1`, `tokentrace@0.21.4`), live demo repo (`abhiyoheswaran1/baseframe-verify-demo`), and `https://www.baseframelabs.com/team` live (`HTTP 200`) with working Stripe checkout & 20-min booking links |
| **Kill check (Day 45)** | 5 February 2027 | At least **10 calls held** AND at least **1 team committed to pay** | Pending Phase 2 outreach |
| **Phase 3 gate** | When reached | **2 teams committed to pay** (nothing hosted is built before this gate) | `0 / 2` — **Phase 3 LOCKED** |
| **Day 90** | 22 March 2027 | **CHF 500 MRR** (~4 teams at USD 149/mo) | `CHF 0 / CHF 500` |

> **Kill rule:** If fewer than 10 calls have been held or 0 teams have committed to pay on **5 February 2027**, stop all feature work immediately and review call notes to diagnose offer vs. audience vs. tools.
>
> **Focus warning rule:** Before the Phase 3 gate (2 paying teams), any week where `Building hours > Selling hours` is flagged as a warning sign.

## Weekly Tracker

| Week Ending (Fri) | Messages Sent | Replies | Calls Held | Teams Committed | MRR (CHF) | `projscan` /wk | `agentloopkit` /wk | `agentflight` /wk | `veriskit` /wk | `tokentrace` /wk | Work-Link Clicks | Selling Hrs | Building Hrs | Warning Flag |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-23 *(Baseline / Phase 1)* | 0 | 0 | 0 | 0 | 0 | 258 | 237 | 105 | 47 | 233 | — | 0 | — | Phase 1 setup |
| 2026-12-25 | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 2027-01-01 | — | — | — | — | — | 2616 | 906 | 791 | 344 | 838 | — | — | — | 5,495/wk total (+6.2x vs baseline); all 5 tools unfrozen incl. TokenTrace |
| 2027-01-08 | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 2027-01-15 | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 2027-01-22 | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 2027-01-29 | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 2027-02-05 *(Kill Check)* | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Phase 2 Targets (Weeks 3–6, ends 1 February 2027)
- **Personal messages sent:** `0 / 100`
- **Calls held:** `0 / 15`
- **Teams committed to pay:** `0 / 2`

## How to Refresh Weekly Downloads

```bash
GITHUB_TOKEN="$(gh auth token)" node scripts/collect-leads.mjs --out leads.csv --json-summary
```

*(Keep `leads.csv` git-ignored; copy only aggregate download counts into this scoreboard.)*
