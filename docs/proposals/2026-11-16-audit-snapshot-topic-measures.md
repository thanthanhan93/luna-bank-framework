# Audit snapshot: measures split by topic, with platform and session granularity

Source: owner discussion 2026-11-16.
Spec owner: `docs/spec/audit/README.md` (R6) and `docs/spec/audit/instruments.md`; this proposal adds measures and a history kind, it does not restate them.

## Decision

The weekly audit snapshot (`bank audit snapshot`, history file `work/global/audit/history.jsonl`) grows by topic.
Each topic is its own backlog item and PR, so a topic lands or waits alone.
Every new row carries a `platform` column (`claude-code`, `opencode`); `pi` is recorded as `missing: ['pi']` until a reader exists.
Finer granularity is preferred: one row per session and agent, not one number per week.

## Topics

1. **Session cost (first).** New history kind `session-cost`, one row per session and agent in an ended ISO week.
   - Key: `claude-code|<session>|<agent>` or `opencode|<session>`; the week is a field, the week of the session's last call, written once that week has ended. A session resumed after its row was written keeps that one row (a week in the key gave a second row with cumulative totals: found by the review of PR 546).
   - Fields: platform, session, agent, model, project, cost, tokens (in, out, cache read, cache write), `unmatched` (calls with no router row).
   - Claude Code: reuse the transcript-to-router join of `tools/session-analysis/` (timestamp within `SA_JOIN_MS`, equal output tokens); agent from `agent-<id>.meta.json` (`agentType`, `parentAgentId`).
   - opencode: new reader of `session_v2` in `opencode.db` (`cost`, `tokens_*`, `agent`, `model`, `directory`, `parent_id`); it is separate from `bin/source/opencode.mjs`, which only lists sessions and exports stub records.
   - Weekly measures derived from these rows, each split by platform: cost, cache hit, session count, human turns.
2. **Knowledge.** Script-only measures: new notes per week, invalidated notes per week (`created:`, `invalid_at:`), summaries missing or over 80 characters, `bank search` calls and zero-hit share per session, Read count per note, notes unread in 90 days.
   Quality questions (still true, duplicate, summary usable) need a judge and stay outside the snapshot (judge rules in `docs/spec/audit/README.md`).
3. **Platform split of existing measures.** `corrects-lines-per-month` and `recorded-mistakes` get the suffix from the `session:` line of each log (`ses_` id is opencode, hex id is Claude Code); a log with no `session:` line is listed as missing.
   `curate-fix-prs-per-month` needs none: a PR has no platform (owner 2026-11-16).
   Later item; not in the first PR.

## Options

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| A: one weekly number per measure | Add cost, cache hit, session count as totals | Small history file | No agent or session analysis |
| B: per-session and agent rows, split by topic | New `session-cost` kind plus knowledge measures | Cost by agent, session, platform, model, project | More rows per week |
| C: B plus per-session rows older than 4 weeks rolled up | B with compaction | Bounded file size | Loses old granularity |

**Chosen: B.** The owner asked for the most granularity.
Rows per week grow by the number of sessions (the opencode table held about 1959 sessions on 2026-11-15); each row is short and its key blocks duplicates.
The file size today (247 lines) was not projected; revisit with C if the file becomes slow to read.

## Answers to open questions

1. Platform column: yes, on every new row.
2. opencode reader: yes, in the first PR.
3. Cost granularity: by agent, session and platform.
4. Row count: accepted without roll-up; C is the fallback.

ADR: not needed: easy to reverse (a history kind and measures can be removed or rewritten) and not surprising.
