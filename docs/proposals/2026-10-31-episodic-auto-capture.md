# Proposal: episodic auto-capture through an always-kept, extended stub

- **Status:** accepted by recommendation, user not consulted; spec edits pending; record content amended 2026-11-01 by the user (see "Update 2026-11-01").
- **Date:** 2026-10-31
- **Source:** goal in the user's words: "Every session leaves an episodic record (what happened, when, which files, why) without the agent having to remember, at zero cost to the main session's context."; open questions Q2 (store) and Q3 (LLM in write path) answered by recommendation, the user gave no answers this session; 4 critic rounds (sonnet reviewer + opus red-team), no dissent after round 4; builds on [episodic memory](2026-10-22-episodic-memory.md), [0032](../adr/0032-memory-bank.md), [0037](../adr/0037-layer-membership-definitions.md), proposal 2026-10-25 (stubs hold tool error text only).

## Problem
A session leaves a record only if the agent writes a log, or if the session had tool errors.
`logStub()` (`bin/stub.mjs`) removes the stub when the session wrote a manual log and has no error signals, and returns without a stub for a session that wrote a log or already has a stub (`if (!sig)` branch, `bin/stub.mjs:156-157`; a no-log, no-signal, no-stub session already gets a stub, so no creation change is needed).
Observed: 11 of 40 transcripts had no record; a removed worktree (`h.cwd` gone, `stub.mjs:33`) yields no project and no stub.
A stub carries no files and no start time; its filename timestamp comes from `new Date()` at write time (`stub.mjs:158`).
Topic 2 (recall by time/file) and topic 6 (background curate) need one record format that exists for every session.

## Prior art
**claude-mem:** async capture hooks (PostToolUse, PostToolUseFailure, Stop, SessionEnd; 120s, no text returned) feed a SQLite spool (`pending_messages`, unique session + tool_use_id, deleted when processed); a Bun worker daemon batches them to a cheap model (observation schema type/title/subtitle/facts/narrative/concepts/files_read/files_modified; per-turn Stop summaries); a transcript watcher covers harnesses without hooks.
Observed DB: 3201 observations over 251 sessions in 4 days (~13 per session), `discovery_tokens` avg 22.5k per row as generator cost proxy, most rows type `discovery` (noise-heavy).
Taken: capture off the main context, files read/modified as first-class fields, a watcher-like sweep for sessions whose end hook never ran.
Not taken: daemon, SQLite spool, LLM generator in the capture path.
**engram, caura, omega/deja:** summary at close, read at start; see the 2026-10-22 proposal.

## Decisions
1. **Q2: the episodic store is markdown in the bank, the existing stub extended.**
   Filename stays `work/<p>/log/<date>-<hhmm>-stub-<sid8>.md`; no spool, no cache as source of truth.
   Reason: markdown in git is the source of truth (0032); `sync --bg` at SessionEnd already commits the bank, so records reach git within minutes.
2. **Q3: no LLM in the write path.**
   Capture is mechanical (0037: capture stays dumb); narrative is produced at read time by curate or recall.
   A detached log-compress job through 9router is added only if a recall eval shows need.
3. **Record content.**
   - `started:` = first transcript record timestamp; filename timestamp comes from it, not `new Date()`.
   - `closed:` = last transcript record timestamp (not now, not sweep time).
   - `cwd:` = `h.cwd` verbatim (log-stamp `cwd:` at `stub.mjs:150` uses the resolved dir, item 7).
   - `branch:` = `branch(h.cwd)` if the dir exists, else CC transcript `gitBranch` (value `HEAD` skipped), else `?` (pi, opencode); never `process.cwd()`.
   - `files modified:` one entry per Write/Edit with `t<k>` (user turn index) and `L<n>` (transcript line); no intent line (dropped 2026-11-01: the "why" is the `t<k>` user turn, kept in `user:`).
   - `_sub` writes are tagged and carry no `t<k>` (subagent records are appended after main records).
   - `backlog:` the item claimed by the session's branch (the `.claim` file holds the branch name): its title plus the first paragraph of its `Intent:`, one line, capped at 300 chars; absent when the branch holds no claim.
   - `files read:` <=15 entries.
   - Cap: 4 KB total for the files sections; keep first and last N entries plus a `(+k omitted)` marker as at `stub.mjs:130`.
   - Unchanged: `signals:` (tool-error lines only), `user turns:`, `tool uses:`, `user:`, `denied:`, `bank writes:`.
   - Dropped: `assistant final:`.
   - No Bash commands stored: `bin/secrets.mjs:10` misses `PGPASSWORD=...`.
4. **Always-keep and creation path.**
   Every session with user text gets a stub: the `if (!sig)` branch at `stub.mjs:156-157` drops the `rmSync` and the `wrote` return (a session with no log, no signals and no stub already gets one) and, for rewrite on every run, the `stub` return.
   The header keeps the text "session wrote a log" so `stubNoise` (`logs.mjs:74-78`) keeps classing log-paired stubs as noise.
   The extractor reads only `signals` (`curate-lib.mjs:123-125`): zero added curate token cost.
   Rewrite on every run, no early return when a stub exists; `curated:` is kept only while content is unchanged (existing behaviour, `stub.mjs` preserves it).
   This stops records freezing at first write (opencode turn 1, post-PreCompact).
5. **Sweep for sessions whose end hook never ran (phase b).**
   `log-sweep --bg` at SessionStart; lock and <=20 sessions per run.
   Sources: `list(sinceMs)` returns `{session_id, transcript_path, cwd, mtimeMs, lastRecordTs}` for CC and pi, cwd from the CC per-line `cwd` field or the pi header; `lastRecordTs` = timestamp of the last transcript line that carries one (real CC transcripts end with timestamp-less lines such as `cost-state`, so mtime is later than the last record).
   opencode keeps turn-end capture only (`session.execution.succeeded` fires every turn) unless its `list` is verified; the opencode adapter still spawns `log-sweep --bg` at setup, a no-op for opencode sessions until its source gains `list()` (it sweeps Claude Code and pi sessions).
   `sweep` and SessionEnd set `closed:`; a non-SessionEnd rewrite drops `closed:` if the transcript is newer than it.
   Eligibility: no record for the session id exists, OR the record's `closed` < the transcript's last RECORD timestamp (`lastRecordTs`, never mtime) AND transcript mtime idle >= `TRANSCRIPT_FRESH` (60 min, `logs.mjs:8`; mtime serves only this idle gate).
   Ledger `bank:.cache/sweep-seen` (session id + transcript mtime) holds sessions that yield no record (no user text `stub.mjs:145`, tmp dir `:36`, no project) so they are not reread each SessionStart.
   The writer of `.cache/sweep-seen` creates `.cache/.gitignore` through one shared helper, also used by `curate-prep.mjs:33-34`.
6. **Order and recall.**
   `recent` orders by `closed:` then `started:`, not mtime (`curate-commit` bumps mtime of noise stubs).
7. **Dead-cwd fix.**
   When `h.cwd` no longer exists, walk up from it to the nearest existing dir inside a git repo (worktrees live in `.worktrees/` inside the main repo).
   The resolved dir is passed to `project(dir)`, `branch(dir)` (`paths.mjs:23-24` accept a cwd arg), the tmp-dir guard (`stub.mjs:36`) and the log-stamp `cwd:`; `process.cwd()` is never read for these.
   `process.chdir(h.cwd)` stays when `h.cwd` exists: opencode resolves relative `path`/`apply_patch` args through `process.cwd()` (`stub-opencode.mjs:25-26`) and its adapter spawns `log-stub` without `cwd` (`adapters/opencode/bank.js:47`).
   No fallback beyond that: no project, no record (ledger entry in sweep).
8. **Sources fixed in all 3 harnesses.**
   pi passes raw `arguments`, not `file_path` (`stub-pi.mjs:31-32`); opencode maps no read tool (`stub-opencode.mjs:24-27`); both fixed so files read/modified work everywhere.
   Known gap, not fixed: opencode stubs skip subagent sessions (`adapters.md:59`), so subagent files exist only for CC (pi unverified).
9. **Secrets rule.**
   The existing `assignment` rule (`secrets.mjs:10`, `{12,}`, `:`/`=`, `i`) stays untouched.
   Add a separate rule in `secrets.mjs` (one owner; `check.mjs:91` and `sync.mjs:10,66` gain it): `/\b[A-Z0-9_]*(PASSWORD|SECRET|TOKEN|KEY)[A-Z0-9_]*=["']?(?![$<{]|process\.env)[^\s"'<>]{4,}/`; case-sensitive, `=` only, 4-char value minimum.
   Tests redacted: `PGPASSWORD=hunter2`, `DB_PASSWORD=s3cret`, `GITHUB_TOKEN=abcd1234`.
   Tests untouched: `ANTHROPIC_AUTH_TOKEN=$NINEROUTER_KEY`, `max_tokens=4096`, `key: true`.
   Scan of the current bank (`/Users/than.an/bank`) gives 0 hits (observed by a critic); re-run `bank check` and the sync secret scan before merge.
10. **Count fixes (always-keep must not inflate counts).**
    These count only stubs with no paired log / not `stubNoise`: `logs()` (`logs.mjs:28`), the `context.mjs:46-47` nudge, the `recentLine` "+N stubs" (`recent.mjs:31,40`), and `recent()` "stubs (pointer): N" (`recent.mjs:46,51`; `recent.test.mjs:28`).
    Accepted cost: `curate-prep.mjs:60-72` and `curate-commit.mjs:130` stamp `curated:` on every always-kept noise stub (one extra rewrite per session per curate run).
11. **Contract inventory (tests and specs that flip or are amended in the same change).**
    - Tests: `stub.test.mjs:20,24,42,45,47,57,61,156,165,207,223,270`; `stub-opencode.test.mjs:117,127`; `stub-quality.test.mjs:64`; `curate-prep.test.mjs:53-54,170`; `recent.test.mjs:28`.
    - Specs: `docs/spec/memory/adapters.md:16,59`; `docs/map.md:32`.
    - ADR 0032 records the reversal as an amendment (episodic tier).
12. **Phasing.**
    - (a) record content (items 3, 8), always-keep and creation path (4), dead-cwd fix (7), sources (8), secrets rule (9), count fixes (10), contract flips (11).
    - (b) sweep (5, 6).
    - Live smoke before merge, per phase: remove a worktree, end the session, check the stub exists with project, branch and files; for (b), kill a session without SessionEnd and check the next SessionStart writes its record.
13. **Consumers, out of scope.**
    Topic 2 (recall by time/file, e.g. `bank recent --file`) reads the `files` sections.
    Topic 6 (background curate) pairs by `session:`.
    Neither is built here; the format is the interface.
14. **Measurement hook.**
    Record bytes per session and hook wall ms per event, as in eval-measures-token-cost; reported after phase (a) on real sessions.
    Trade-off kept visible: no LLM "why" beyond the user turn and the intent line.

## Debate
4 critic rounds (sonnet reviewer + opus red-team) on the design; both critics reported no further objections after round 4; no dissent to record.
The user gave no answers to Q2 and Q3 this session; the recommendation was applied.

## Update 2026-11-01
User decisions, in the user's words or close to them:
- Record content: drop `assistant final:`; keep `user turns:`, `tool uses:` and `user:`; add `started:`, `closed:`, `branch:`, `files modified:`, `files read:` and the claimed backlog's title plus first paragraph of its Intent; no intent per file.
- Always-kept stub for every session, including sessions that wrote a log ("các session có log vẫn có stub").
- Sweep stays in scope (phase b).
- Out of scope: loading the last 10-15 sessions (log + stub) into context at SessionStart; it is a consumer of this format and a later item.
Dissent risk recorded: without per-file intent, "why a file changed" rests on the `t<k>` user turn alone, so the `user:` section must stay (capped at `USER_MAX`) or the why is lost once the transcript is pruned (~30 days).
Layout: `main` split the flat `bin/*.mjs` into `bin/entity|feature|infra|source|cmd` after this proposal; every `bin/<name>.mjs:<line>` citation above is the pre-refactor layout. The port map is in the plan (bank: `~/bank/docs/luna-bank-framework/reports/2026-11-01-episodic-auto-capture-port-plan.md`).

## Rejected
- **Separate `episodes/` dir (B):** a second store with its own format, pairing and count logic beside logs and stubs; the stub already has `session:`, project dir, `recent` and curate pairing, so B duplicates them for no new capability.
- **SQLite / daemon:** not diffable or reviewable in git (0032 rejected SQLite as source of truth); a daemon breaks "no npm deps, hooks fast and exit 0".
- **PostToolUse hook:** no PostToolUse in CC hooks, opencode or pi use; transcripts already hold every tool call, so a hook adds per-tool latency and a spool for nothing.
- **LLM at SessionEnd:** cost, hallucination, a provider call inside a 5s hook; contradicts "capture stays dumb" (0037).
- **Bash command capture:** secret leak (`secrets.mjs:10` misses `PGPASSWORD=...`); files cover the "which files" goal.
- **Cache as truth (record rebuilt from transcript + spool):** transcripts are pruned after ~30 days; records must outlive them and be committed.
- **Per-turn summaries (claude-mem Stop):** needs an LLM per turn; the user turn list plus `t<k>` markers carry the same index mechanically.

## What would change this
A recall eval showing agents cannot answer "what did we do / why" from `t<k>` plus intent: add detached log-compress through 9router (read-time or detached, never in the hook).
Measured record bytes or hook ms too high: lower the 4 KB cap or the `files read:` limit.
Sweep ledger or `list(sinceMs)` unreliable in a harness: that harness keeps turn-end capture only.
