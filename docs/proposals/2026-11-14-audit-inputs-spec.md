# Audit inputs for this project

Purpose: any future audit of this system must find its inputs already waiting at named paths.
This spec defines the five audit inputs, what the project records today, and what to start recording now so each domain becomes auditable.
Companion framework: `docs/proposals/2026-11-14-audit-standard-spec.md` (same folder).

## The five inputs

1. **Claim** - one falsifiable sentence: "X dollars/effort bought Y value".
2. **Bar** - thresholds frozen before any data is read; the owner approves them.
3. **Telemetry** - raw records at the right granularity, with a cost join.
4. **Ground truth** - sources independent of the claim's author (PRs, corrections, artifacts).
5. **Baseline** - a prior measurement on the same instrument, or a comparison arm.

An audit runs only when all five exist at named paths.
If a bar cannot be named yet, the work is not an audit; route it per the standard's Routing section.

## Domain: session cost (auditable now)

- Bar: avoidable waste (dead-end re-spawns, hot main loop, mis-sized models, unbatched reviews, missing deliverable) below 15% of session cost.
- Telemetry: `tools/session-analysis/session-analysis.mjs` over `~/.claude/projects/**`; cost join from `~/.9router/db/data.sqlite`.
- Ground truth: merged PRs, `backlog/done/`, work docs in this folder.
- Baseline 2026-11-14: ~$374 top sessions, ~25-35% avoidable waste, evidence in `backlog/session-cost-discipline.md` Notes.
- To stay auditable: run session-analysis on every orchestrate day; store the totals line in that backlog item's Notes; keep the 9router DB (do not prune).

## Domain: curate (conformance audit; spec already exists)

- Bar exists: protocol's four rule conditions, knowledge test, log format rules.
- Telemetry exists: curate run outputs (claims, drafts, `apply.json`), `CORRECTS` lines, `invalid_at:` fields, rule drops.
- Missing: defect-rate baseline and thresholds.
- Start now: after each curate run, one log `Facts:` line with date, claims in, notes/rules out, failures; monthly count of CORRECTS plus invalidations against notes written.
- Claim shape once baseline exists: "of notes written in a period, at most N% are later corrected or invalidated; at most M% of curate runs fail on pipeline bugs".

## Domain: bank-memory retrieval (not yet an audit; bar not written)

- Missing: definition of a retrieval hit, an eval case set, a hit-rate threshold, and a reviewer-independence bar.
- Start now: whenever a session is noticed guessing where a note should have been found, one log `Facts:` line (source: file or transcript); collect about 20 misses, then define hit and set the bar from that data.
- Claim shape: "hit rate at least H% on the eval case set; reviewer verdicts flip in at most R% of cases with rules injected versus not (A/B)".

## Domain: orchestrate process (design review plus conformance)

- Bar exists partially: pick-model bands, playbook steps with `skip:` reasons.
- Telemetry exists: session-analysis signals, served-model column from the 9router DB.
- Missing: a comparison arm (one comparable task run single-agent) and a spawn-band conformance count.
- Start now: on each session-analysis run, also count spawns whose served model does not match the pick-model band; store beside the cost totals.
- Claim shape: "at least 90% of spawns run on their band; orchestrate cost per deliverable within N times single-agent on the same task class".

## Where bars live

A bar named only in chat dies with the session.
Each bar lands in exactly one of: `protocol/` (behaviour spec), `rules/` (bank rule), or the per-domain section above, and the project overview points to it.

## Retention

Auditable-in-future fails silently if records are pruned.
Keep: the 9router DB, Claude transcripts under `~/.claude/projects/`, bank correction records (`CORRECTS`, `invalid_at:`, `backlog/done/`), and the session-analysis outputs stored in backlog Notes.
