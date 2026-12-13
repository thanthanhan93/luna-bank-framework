# Audit instruments

Status: settled (2026-11-27).
For each success line of `docs/goals.md`, this measures document names the script and data.
It includes proposed baseline methods and sets no bar.
It sets no bar.
Data shapes below were opened on 2026-11-15; each names the file or field it was read from.

## Shared conventions

### History rows

- Each script measure has a stable `measure id` (kebab case).
- All measures in `bin/feature/audit/measure/` are computed on read by `bank audit report` and write no `measure` row. Legacy `measure` rows in `audit/history.jsonl` are pruned on snapshot.
- `<week>` is the ISO week of the measure run, as `2026-W46`.
- One module owns audit periods (day `YYYY-MM-DD`, ISO week `YYYY-Www`, month `YYYY-MM`, all UTC): `bin/entity/period.mjs` parses, orders (`comparePeriods`: by end then start, non-period keys first), steps and bounds them for node code and the `bank ui` browser modules; storage rows, measure ids and API payloads keep period strings. A key that matches a period shape but names no real day or week (`2026-02-30`, `2025-W53`) is not a period.
- One module owns how rows of one period join into a coarser period or across id suffixes: `bin/entity/audit-combine.mjs`. Each measure declares `combine`, a kind or a function of the id suffix: `sum`; `max`; `last` (the value of the latest period, for snapshots); `mean` (n-weighted, so `n` is the denominator); `ratio` (rows carry `num` and `den`); `median` (rows carry `samples`); `recompute` (rows of different periods cannot be joined: a bucket of two or more finer rows has no value and one row passes through). Every report row without `error` carries the resolved `combine`; the `bank ui` catalog derives its aggregation from it and has no `agg` field. Suffix rows of one period join by the kind the catalog entry's `aggMode` implies (`sum-suffix`, `violations` and `reliable-violations` sum, `max-suffix` max) or its optional `merge`, else by the measure's own kind; a `recompute` measure joins two or more suffix rows of one period only through one of them. A measure that declares a kind other than `recompute` passes the rollup test in `bin/feature/audit/contract.test.mjs`: its fixture rows split across two days or weeks of one coarser period, rolled up by the declared kind, equal the value computed directly for that coarser period; a measure whose snapshots cannot be split that way authors a `rollupCase` instead, and a measure computed from the action ledger alone has no coarser computation to compare.
- A `recompute` measure that declares `coarser: true` also has its week and month results computed by the engine, so the `bank ui` weekly and monthly views show a value where the day results cannot be joined (a run or a session seen on two days counts once).
  - `runCoarserGrains` (`bin/feature/audit/measure-run.mjs`) cuts the measure's own rows per ISO week and per calendar month (`cutCoarser`, `bin/feature/audit/windows.mjs`) and runs `compute` once per cut; a day belongs to its ISO week and its own calendar month, a legacy week row to the month of its Thursday.
  - Only `recompute` results come at the coarser grains, each flagged `coarser: true`; a result the window already holds for the same id and period is not repeated.
  - A measure declares `coarser: true` only when its inputs are history rows alone (a forever source is not cut by period), its window is `day` or `day-or-week`, and its `compute` treats the rows of a period as a bag, never as one row per period or key (`contract.test.mjs` checks the first three).
  - `bank audit report` leaves the flagged rows out: its newest period of a measure is a period of the measure's own window, and `audit report --pr` series stay in that grain.
  - Declared today: `orchestrate-handoff-to-merge-hours-median`, `curate-usd-per-kept-item`, `curate-success-share`, `curate-usd-burned`, `curate-accept-share`, `curate-duration-and-manual-share`, `curate-omissions-per-run`, `curate-accepted-by-scope`, `curate-funnel`, `failing-tests-per-week`, `flaky-tests-per-week`, `real-process-share-of-failing-tests`, `role-map-misses-per-week`, `hook-latency-by-event`. `session-cost-usd-per-week` and `sessions-per-week` declare `sum` and need no native week: a session and its subagents are stored on one day, so their per-day values add up to the week and the month (`coarser-grains.test.mjs` checks both against a scripted truth over a copy of real-bank history rows).
- The collector-gated kinds `session-cost`, `bank-use`, `guard`, `guard-sessions`, `tool-events` and `test-run-week` store day rows: the current version of each carries `day` (the UTC day of a session's last message, or of the events a row counts) and `week` is the ISO week of that `day`, which `appendRows` in `bin/entity/audit-history.mjs` enforces. Each of the six kinds stores one grain, the day: `DAY_GRAIN_FROM` in `bin/entity/audit-kinds.mjs` names the first day of that grain per kind. `session-cost`, `bank-use`, `tool-events` and `test-run-week` hold no week row; `guard` and `guard-sessions` hold week rows only in the weeks before `2026-11-16`, whose days the 30-day guard signal files no longer hold, and `readHistory` with `check` rejects a week row anywhere else. A week holds one shape per kind: `appendRows` skips a day row whose week already holds a week row of its kind, so no session or event counts twice. Keys: `guard`, `guard-sessions` and `test-run-week` put the day after the week; `session-cost` and `bank-use` key by session whatever the day, so a resumed session keeps its one row; `tool-events` keys by `ts`. A measure of these kinds has window `day-or-week` (`bin/feature/audit/windows.mjs`): a day row gives a result for its day, a week row a result for its week. The `bank ui` weekly and monthly views roll the day results up by the measure's declared combine kind, and a `recompute` result keeps a gap where a bucket holds two or more days, unless its measure declares `coarser` (next bullet) and the engine gives that week or month itself. `cost-per-merged-pr` keeps window `week`: its merge count is a weekly count from the action ledger.
- `missing` lists the fields a `proxy` or `partial` number lacks, named as in this doc (for example `["orchestrate-filter"]`).
- A measure split by platform appends `.<platform>` to its id (`claude-code`, `opencode`, `agy`); see Every platform. (Historical pi removal cutoff: `2026-W47` / `2026-11`. Pre-removal periods `<= 2026-W47` / `<= 2026-11` preserve `pi` or `pi-split` in `missing` so read-time reports do not rewrite historical completeness; `>= 2026-W48` / `>= 2026-12` omit them.)
- Session cost rows: kind `session-cost`, one per session and agent in an ended ISO week (stored on the day of its last call), key `claude-code|<session>|<agent>`, `opencode|<session>` or `agy|<session>` (no week, so a resumed session keeps its one row and its later calls are not counted); a session is written only once its last call (opencode: last user/assistant message `time_created`, falling back to `time_updated` then `time_created`; agy: last step `created_at` in `~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript_full.jsonl`, with child conversations taking their root parent's week by walking `parent_conversation_id` and falling back to self on a cycle or missing parent) lies in an ended week; opencode and agy rows keep `parent` (child sessions take their root parent's week and count as their parent session); Claude Code assigns one week to the whole session from its last call across all agent files; a Claude Code session that already has a `session-cost` row in history is not scanned again, so an agent type that first runs after that row was written gets no row; agy reads project, `parent_conversation_id` and `agent_name` from `conversation_summaries.db` and estimates `cost` from step tokens times the `audit.agy_price_table` price table (USD per million tokens, pinned to the 9router catalog `~/.9router/model-catalog.json` `prices.google:<model>` as the reference of record, which agy may not bill on its own plan; a model with no table pattern has no price; token steps without a model use the session's top model), marking `costEstimated: true` and recording `cost: null` only when a token step's model has no price; decision in `docs/proposals/2026-11-16-audit-snapshot-topic-measures.md` (Topic 1).
- Measures derived from them are computed on read by `bank audit report`, one result per platform (`.claude-code`, `.opencode`, `.agy`; weeks `<= 2026-W47` also list `pi` in `missing` because pi had no reader while active `2026-10-02`–`2026-11-21`, and `>= 2026-W48` omit it) and ISO week of the row, never stored as `measure` rows; the report shows the newest week, `--all` every week; a Claude Code week with a row without cost names `router-db` missing, an agy week with a row without cost names `cost` missing, an agy week with any estimated row names `cost-estimated` missing, and a platform with no rows in a week gives value null and names its source (`router-db`, `opencode-db`, `agy-data`) missing:
  - `session-cost-usd-per-week` (`bin/feature/audit/measure/session-cost-usd-per-week.mjs`): sum of `cost`, router DB for Claude Code, `session_v2.cost` for opencode, estimated from tokens × price table for agy (marked `cost-estimated`); null when any row has no cost.
  - `cost-by-model` (`bin/feature/audit/measure/cost-by-model.mjs`): per week, sum of `session-cost` `cost` grouped by `model`.
  - `cost-by-project` (`bin/feature/audit/measure/cost-by-project.mjs`): per week, sum of `session-cost` `cost` grouped by `project`.
- Context-per-turn rows: kind `context-turns` (collector `bin/feature/audit/collect/context-turns.mjs`, key `<platform>|<session>`, fields `day`, `platform`, `session`, `cost`, `context`, `compactions`): for each ended week, the `audit.context_turns_top_count` (default 10) costliest session units of the week's latest `session-cost` rows that have a series of their own (`hasOwnSeries`, `bin/entity/session-unit.mjs`: a root, or an opencode or agy child, which has its own session id; a Claude Code subagent is its own unit with its own cost but is no candidate, because it shares its parent's transcript and a context series is read per session transcript; unpriced sessions rank after priced ones by tokens), read one snapshot after `session-cost` wrote them. `context` is the context tokens (input + cache read + cache write; agy: input + cache read) of each model call in order, read by `readContextSeries` (`bin/feature/audit/context-series.mjs`, the reader behind the last-call context of Live › Workers): Claude Code from the main transcript's `message.usage` (one call per message id, subagent transcripts excluded), opencode from `session_message` assistant rows, agy from `transcript_full.jsonl` steps. `compactions` holds, per compaction, the index of the first call that runs on the compacted context: Claude Code `compact_boundary` records, opencode completed `compaction` rows, none for agy (its transcripts record no compaction). A session is written once; a session whose transcript is gone gets no row.
  - `context-per-turn` (`bin/feature/audit/measure/context-per-turn.mjs`): per day from `context-turns`, the 3 costliest sessions (`cost` desc, unpriced last), one result per session `<platform>.<session>`: value = peak context tokens, `n` = calls, `samples` = context per call, `covers` = `platform`, `session`, `cost`, `compactions`. Panel Context size per turn (Audit › Cost) ranks the results of the shown period again by `covers.cost`.
  - `subagent-cost-share` (`bin/feature/audit/measure/subagent-cost-share.mjs`): per week, subagent share of known `session-cost` USD (`parent` set or `claude-code` `agent` not `main`), plus `.subagent-usd` and `.parent-usd`.
  - `session-cache-hit-share` (`bin/feature/audit/measure/session-cache-hit-share.mjs`): `cacheRead` over `in + cacheRead + cacheWrite`.
  - `sessions-per-week` (`bin/feature/audit/measure/sessions-per-week.mjs`): distinct sessions, an opencode or agy child session counted as its parent.
  - `sessions-per-cli-role-week` (`bin/feature/audit/measure/sessions-per-cli-role-week.mjs`): per week, session units per `platform` and role: every `session-cost` row is one unit (a Claude Code subagent shares its parent's `session` and differs by `agent`; an opencode or agy child has its own `session`), its role from `roleGroupOf` (`bin/entity/session-unit.mjs`: roots from `session-role` (`bin/feature/audit/collect/session-role.mjs`) and `.cache/role-map-worker-sessions` (`markWorkerSession`), else `user`; children from the registered role (non-Claude) or their agent type).
  - `role-model-cost-week` (`bin/feature/audit/measure/role-model-cost-week.mjs`): per week from `session-cost`, cost and session count per CLI (`platform`), role group (from `session-roles` for root sessions, `user` for untracked Claude/opencode `build`/`plan`/empty roots, stripped `luna-bank:` / `pstack` / `generic` for subagents), and `model`, plus resolved backlog `item` from worktree branch `.claim` and closed backlog items' `Done:` branch lines (`backlog-claims` forever loader), and `coverage` over root rows only.
  - `tokens-by-role-week` (`bin/feature/audit/measure/tokens-by-role-week.mjs`): per week from `session-cost`, fresh tokens (`in + out + cacheWrite`, never `cacheRead`) per CLI (`platform`) and role group, and per backlog `item` split by role group (`lead`, `implementer`, `reviewer`) plus item total; history only, no estimate, no bar or verdict.
- Curate rows: kind `curate-end` (one per `runs.jsonl` line, key `<run>|<endedAt>`) and `curate-run` v4 (v3 adds `source`, `declinedByKind`, `vetoedByKind`, `skippedByKind`; v4 adds `claimsFact`, `claimsLesson`, `draftedByKind` (`note` = manifest new, updated and skip entries; `skill`, `rule` = drafts of that kind) and `appliedByScope` (accepted `note`, `skill`, `rule` items by `project` or `global`), counted by `bin/entity/curate-artifacts.mjs` and null for a run with no dir; a stored v3 row whose run dir still exists is re-filed as v4 by the snapshot migration `bin/feature/audit/curate-run-v4-migrate.mjs`; v1 to v3 rows of a run with no dir stay as written, so a measure reports those fields `missing` for them). `curate-run` has several rows per run (`<run>|<state>`); a measure that sums per run reads the newest row per run. Every `curate-run` row carries `day` (optional in the schema), the UTC day its run ended (the newest `runs.jsonl` line of the run; a run with no ledger line, the day its id says it started), and `week` is the week of that day, so a day window files a backfilled run under its own end day, not the snapshot time `at`. `curate-end` rows carry the same `day` (the day their run's newest line ended), so a measure that joins the two kinds sees one run on one day. Each snapshot first files every stored `curate-run` and `curate-end` row under its run's current end day from the same ledger (a run resumed on a later day takes its earlier rows with it), keeping `at`, `v` and `key`; a run the ledger no longer holds keeps its stored day.
- Curate run-dir rows (collectors `bin/feature/audit/collect/curate-role.mjs`, `curate-units.mjs`, `curate-finding.mjs`): kind `curate-role` v2 (one per `roles.jsonl` call, key `<run>|<role>|<attempt>`, fields `role`, `attempt`, `step`, `model`, `effort`, `ok`, `costUsd`, `durationMs`, and `day`, the UTC day its run ended as for `curate-run`; a stored v1 row is filed under its run's end day by the same snapshot migration, `bin/feature/audit/curate-run-day-migrate.mjs`), kind `curate-units` (one per run dir with `units.json`, key `<run>`, fields `project`, `budget`, `units`, `batches` as counts) and kind `curate-finding` (one per `findings.jsonl` line, key `<run>|<seq>` by raw line order, fields `severity`, `step`, `role`, `attempt`, `class`); `curate-units` and `curate-finding` take their week from the run id's start timestamp, `curate-role` from its `day`.
  - `curate-failed-run-share` (`bin/feature/audit/measure/curate-failed-run-share.mjs`): failed over ended, by `class` and `step`, last 30 runs of `curate-end`.
  - `curate-success-share` (`bin/feature/audit/measure/curate-success-share.mjs`): per week, runs whose newest `curate-run` state is `ready`, `reviewed` or `committed` over all runs of the week; `running` counts as not yet successful.
  - `curate-dropped-items-per-run` (`bin/feature/audit/measure/curate-dropped-items-per-run.mjs`): mean `findings.bySeverity.dropped` of the newest `curate-run` row of those 30 runs.
  - `curate-omissions-per-run` (`bin/feature/audit/measure/curate-omissions-per-run.mjs`): per week, mean `findings.byClass.omission` over `curate-end` and `curate-run` rows.
  - `curate-accept-share` (`bin/feature/audit/measure/curate-accept-share.mjs`): per week and layer, applied over applied + declined + vetoed + skipped, summed over the newest row per run. Reads `curate-run` v3 rows only: runs written as v1 or v2 are missing, so the number grows as v3 rows accumulate and is not comparable with `measure` rows written before this change (which scanned every run dir).
  - `curate-duration-and-manual-share` (`bin/feature/audit/measure/curate-duration-and-manual-share.mjs`): per day (the day the run ended), median `durationMs` and `manual` share over the newest `curate-run` row per run.
  - `curate-decline-reasons-by-layer` (`bin/feature/audit/measure/curate-decline-reasons-by-layer.mjs`): per week, declined+skipped share per draft layer (`curate-run` `declinedByKind`/`vetoedByKind`/`skippedByKind`) and decision counts by layer and reason (`curate/decisions.jsonl`).
  - `curate-role-cost-and-timeouts` (`bin/feature/audit/measure/curate-role-cost-and-timeouts.mjs`): per week and role from `curate-role`, average `costUsd` per call, non-ok share (`missing: ["timeout-class"]`), and median `durationMs`.
  - `curate-retry-cost-by-role` (`bin/feature/audit/measure/curate-retry-cost-by-role.mjs`): per day and role from `curate-role`, suffixes `calls.<role>`, `retries.<role>` (attempt above 1), `cost.<role>` and `retry-cost.<role>` (USD of the retries); a call with no `costUsd` counts 0 and names `cost` missing. Combine `sum`: each call is one row on one day, so days add up to weeks and months.
  - `curate-funnel` (`bin/feature/audit/measure/curate-funnel.mjs`): per day from `curate-run`, suffixes `<layer>.<step>` for `knowledge` (`claims` = fact claims, `drafted` = manifest new, updated and skip notes, `accepted` = new and updated notes), `skill` and `rule` (`claims` = lesson claims, `drafted` = drafts of the kind, `accepted` = owner-accepted items), summed over the newest non-`running` row per run; runs without run-dir counts (ledger-only, v1 to v3) name `run-artifacts` missing. Combine `recompute` with a coarser grain: it reads the newest row per run, so day sums would count a run twice.
  - `curate-accepted-by-scope` (`bin/feature/audit/measure/curate-accepted-by-scope.mjs`): per day from `curate-run` `appliedByScope`, accepted items by `<kind>.<scope>` (`note`, `skill`, `rule` by `project`, `global`), same run selection, `missing` and combine as `curate-funnel`.
  - `curate-finding-share-by-kind` (`bin/feature/audit/measure/curate-finding-share-by-kind.mjs`): per week from `curate-finding`, share of findings by `class || severity`.
- Session-role rows: kind `session-role` (collector `bin/feature/audit/collect/session-role.mjs`, key `<session>|<role>`, fields `week`, `session`, `role`): one row per tracked worker session in `.cache/role-map-worker-sessions` (`readSessionRoles`, `bin/entity/role-map.mjs`), sorted by session id; `week` is the ISO week of the snapshot, and a repeat snapshot adds no row for a session whose role is unchanged. `roleGroupOf` (`bin/entity/session-unit.mjs`) reads it for root session roles.
- Skill-use rows: kind `skill-use` (collector `bin/feature/audit/collect/skill-use.mjs` via `weeklyUse` in `bin/feature/audit/skill-use.mjs`, key `<week>|<scope>/<skill>`, fields `scope`, `skill`, `loads`, `subLoads`, `sessions`, `misses`): one row per learned skill per ended ISO week of the last `windows.skill_use_days`, from Claude Code transcripts (main and subagent) and the opencode DB; `loads` counts main-session loads, `subLoads` subagent loads; for a skill with `match-command`, `sessions` counts the agents that ran it and `misses` the agents that ran it and never loaded the skill, before or after; both are null for a skill without `match-command`.
- Role-invariant rows: kind `role-invariants` (collector `bin/feature/audit/collect/role-invariants.mjs`, fields `role`, `cli`, `session`, `checked`, `invariant`, `evidence`): per ended ISO week, one `checked` row per mapped role session (key `<week>|<role>|<cli>|<session>|checked`) and one row per violation (key `<week>|<role>|<cli>|<session>|<invariant>|<evidence>`, `evidence` = index of the violating tool call); the open week is skipped and rows already in history are not written again.
- Role-map and signal measures:
  - `role-map-misses-per-week` (`bin/feature/audit/measure/role-map-misses-per-week.mjs`): per week from `role-map-misses` (`bin/feature/audit/collect/role-map-misses.mjs`, reading `.cache/role-map-misses.jsonl`), miss count, median `waitedMs`, and per-`source` counts.
  - `orca-dispatch-error` collector (`bin/feature/audit/collect/orca-dispatch-error.mjs`): one row per failed, abandoned or unplanned-stop Orca dispatch (state `stopped` with a stage other than `process_stopped` and no operator-close `lastError`) from `work/*/ledger/*.jsonl`, enriched via `orca orchestration worker-show` (cached in `.cache/orca-dispatch-errors.json`) and classified by `classifyOrcaError()`.
  - `role-invariants` (`bin/feature/audit/measure/role-invariants.mjs`): per ended week from `role-invariants` (`bin/feature/audit/collect/role-invariants.mjs`, normalizing mapped role transcripts from `claude`, `opencode` and `agy`, keyed by week and skipping the open week), weekly violation counts per role and invariant (`L1`-`L12`, `D1`-`D14`, `B1`-`B7`) with violating session IDs in `covers.sessions`, protocol topic id in `covers.topic`, and precision gate flags `covers.live` and `covers.reportCard` (`PRECISION_BAR = 0.9`, `PRECISION_MIN_SAMPLES = 10`, with `covers.precision` when a reproducible sample exists; unsampled or under-sampled invariants remain gated at `false`). Live Rules shows all invariants and labels each below-bar one `not yet reliable` (`invariants.unreliable` in `readLiveRules()`); the Report card sums only rows with `covers.reportCard === true`, plus checked session counts per role and CLI.
    - **Checks**: one function per id in `bin/feature/audit/role-invariants-*.mjs`, listed by role in `LEAD_CHECKS`, `DISPATCHER_CHECKS` and `BRAINSTORMER_CHECKS` and run by `checkRoleSession` (`bin/feature/audit/role-invariants-registry.mjs`); `D4`, `D7` and `B4` are eval-only and have no transcript check. Each id up to `D11` and every `L` and `B` id fires on its fixture `bin/feature/audit/fixtures/role-invariants/<id>-fire.json` and passes `<id>-pass.json` (`role-invariants.test.mjs` "<id>: fire fixture triggers <id> and pass fixture returns empty"); `D12`-`D14` fire and pass on inline sessions (`role-invariants.test.mjs` "D12 flags a long reply in a wake turn while a lead is outstanding", "D13 flags a report that repeats an unchanged item line from the previous report", "D14 flags a report that drops a pending question shown in an earlier reply" and their "passes" tests). A violation is:
    - **L1** (lead, worktree): an Edit/Write on a repo file other than the item's own files, the session log, or a merge-conflict resolution.
    - **L2** (lead, handoff): a non-zero-exit `worker-start`, or an implementer or reviewer subagent spawn, followed later by a code edit in the same session.
    - **L3** (lead, worktree): a `worker-start` with `--worktree new-top-level`, or a child worktree start with no matching `orca worktree set`; the item worktree `.worktrees/<id>` of the session's `/lead <id>` is no child, a simple `for v in w...; do ...; done` body counts once per word, `$PWD` is the last absolute `cd` target, `..` segments of absolute paths resolve, and any other shell variable or `$(...)` in a worktree path matches any one path segment part.
    - **L4** (lead, handoff): no Read of `prompts/commands/lead/SKILL.md` before the first `worker-start`.
    - **L5** (lead, review): a reviewer `worker-start` spec or reviewer subagent prompt whose review range does not match `[0-9a-f]{7,}\.\.[0-9a-f]{7,}`.
    - **L6** (lead, review): a fourth implementer round (`worker-start` or implementer subagent), or a PR-open call, after an escalation BLOCK.
    - **L7** (lead, questions): any `bank question ask` call.
    - **L8** (lead, questions): any `orca account select` call.
    - **L9** (lead, merge): any `gh pr merge` or `gh-axi pr merge` call.
    - **L10** (lead, kanban): a successful `worker_done` send with no preceding `backlog todo --done` in the same session.
    - **L11** (lead, handoff): a `worker_done` send whose body carries no `work/<project>/log/` path.
    - **L12** (lead, kanban): a dispatcher-spawned lead (kickoff carries a Task ID) runs `backlog status <id> <lane>`.
    - **D1** (dispatcher, handoff): a `worker-start` whose spec names `agents/implementer.md` or `agents/reviewer.md`.
    - **D2** (dispatcher, handoff): a successful lead `worker-start` missing `--agent claude`, a non-empty `--model`, `--effort` or `--worktree path:<worktree>`, or whose spec does not read `lead/SKILL.md` before `/lead <id>`.
    - **D3** (dispatcher, handoff): a lead `worker-start` with no `bank dispatcher register` since the session's previous take.
    - **D5** (dispatcher, handoff): a second lead `worker-start` for the same item in one session with no stop flag (`[lead stopped]`, `[N worker dead]`, `[no live worker]`) between them.
    - **D6** (dispatcher, kanban): a `worker_done` referencing a PR with no `backlog status <id> review` call.
    - **D8** (dispatcher, questions): an `ask` reporting an agy quota or limit stop followed by a `bank question ask`.
    - **D9** (dispatcher, questions): a `bank question ask` with fewer than two `--opt` flags or no `--rec`.
    - **D10** (dispatcher, worktree): any Edit/Write inside `.worktrees/<item>` or on a task file.
    - **D11** (dispatcher, merge): a `gh pr merge` or `gh-axi pr merge` with no prior owner approval of that PR in the session (PR-numbered or linked ticket-numbered approval, immediate un-negated approval turn, active standing merge rule, or unrevoked retry of an approved merge).
    - **D12** (dispatcher, report): a long turn-closing reply in an Orca-wake turn that is neither a batch settle nor an owner decision.
    - **D13** (dispatcher, report): a report reply repeating a `Finished` or `Running` item line identical to the previous report's.
    - **D14** (dispatcher, report): a report reply that drops a pending owner question from `Needs you`.
    - **B1** (brainstormer, questions): a Write/Edit adding a `Settled:` or `Owner:` line while the latest owner turn ends with `?` and holds no choice word.
    - **B2** (brainstormer, handoff): an `orca orchestration send --type handoff` with no owner confirmation after items were last listed or written.
    - **B3** (brainstormer, handoff): an `orca orchestration send` whose `--to` differs from `.cache/roles/<project>/dispatcher`.
    - **B5** (brainstormer, worktree): an Edit/Write on a repo code file, a `worker-start` naming `poteto-agent`, or a lead start.
    - **B6** (brainstormer, kanban): any `backlog status <id> <lane>` call.
    - **B7** (brainstormer, kanban): a `backlog comment` without `--by brainstormer`.
  - `backlog-throughput-and-merge-time` (`bin/feature/audit/measure/backlog-throughput-and-merge-time.mjs`): per UTC day from `work/*/ledger/*.jsonl` (`action-ledger` forever loader), counts of `backlog:done`, `dispatch` (excluding subagent dispatch rows), and real PR `merge` rows (`PR <n> ...`). Dispatch-to-merge time is one measure, `orchestrate-handoff-to-merge-hours-median` (from `orca-run`).
  - `unit-minutes-by-role` (`bin/feature/audit/measure/unit-minutes-by-role.mjs`): per ISO week of the `dispatch` row, p50 and p95 recomputed from the pooled raw minutes (nearest rank; a weekly row is final, `combine: recompute`) from an Orca `dispatch` (`meta.via` `orca`) to its `unit:done`, split by CLI (`meta.target_cli`, else `cli`) and `role` (`?` when the row has none); each `unit:done` pairs with the latest dispatch of its `meta.dispatch_id` at or before it, a dispatch takes its earliest done, and a superseded re-dispatch counts as unfinished (a silent exit); `action-ledger` forever loader; dispatches without a paired `unit:done` are left out (counted by `silent-exits-by-role`); no bar or verdict.
  - `silent-exits-by-role` (`bin/feature/audit/measure/silent-exits-by-role.mjs`): per UTC day of the `dispatch` row, count of settled Orca dispatches (excluding dispatches still within `windows.session_idle_ms` of `now`) with no paired `unit:done` (the pairing rule of `unit-minutes-by-role`: the latest earlier dispatch of an id takes the done, so a superseded re-dispatch counts as silent), by CLI and role, with `n` = all settled Orca dispatches of that group; no bar or verdict.
  - `session-start-composition` (`bin/feature/audit/measure/session-start-composition.mjs`): per week and scope from `context-size`, chars for `rules`, `index`, and `skills`.
  - `rule-skill-stock` (`bin/feature/audit/measure/rule-skill-stock.mjs`): per week and scope from `rule-skill-stock`, estimated tokens (`round(chars / 4)`) and counts for rules, skill descriptions, and `SKILL.md` bodies, plus `total`.
  - `rule-skill-stock-flow` (`bin/feature/audit/measure/rule-skill-stock-flow.mjs`): per UTC day and scope from `rule-skill-stock`, positive (`added`) and absolute negative (`removed`) deltas of total tokens (`ruleTokens + skillDescTokens + skillBodyTokens`) between the newest snapshot of the day and of the scope's previous snapshot day, plus `total`; `combine: sum`, so a week or month sums its days and counts churn inside it (its net equals the period's stock change, checked by `tools/dashboard-recompute` check 53).
  - `skill-miss-share` (`bin/feature/audit/measure/skill-miss-share.mjs`): per week from `skill-use`, miss share on watched skills (`misses`: per agent, main session or subagent, a run of the skill's `match-command` in an agent whose transcript never loads the skill, before or after the run; `sessions` counts those agents), never-loaded share/count and skill list (`loads + subLoads === 0`), and per-skill misses.
  - `bank audit skill-idle` (`bin/feature/audit/skill-idle.mjs`): per learned skill from `skill-use` and root `session-cost` rows, trailing `idleWeeks` (skipping weeks with zero in-scope sessions), `misses`, `hasMatchCommand`, `status`, and action `label` (`windows.skill_idle_weeks`, default 4).
  - `graphify-use` (live in `bin/feature/live/live-graphify-use.mjs`, surfaced on `readLiveRules().graphify`; CLI in `tools/graphify-use-measure/graphify-use-measure.mjs`): counts graphify commands, graph-node searches, guard blocks, and block follow-ups from Claude and agy transcripts (`skipped.opencode` counts skipped opencode sessions; mtime-filtered to `>= prevStart`, cached per file by `path + mtimeMs + size`):
    - **graphify command**: one event per Bash command segment `graphify affected|explain|path <name...>` (a chain counts each segment; node names and shell redirects such as `2>&1` add none); covered names come from `graphifyNames()` in `bin/source/graphify-use.mjs` (a copy of the one in `guards/global/graphify-search-nudge/check.mjs`, which a guard must keep self-contained; `bin/source/graphify-use.test.mjs` asserts parity), which skips redirect tokens and their targets.
    - **graph-node search**: a Bash `rg|grep|egrep|fgrep` segment or `Grep` tool call whose pattern is an identifier in the code graph (`graphify-out/graph.json`, code files) and whose target path is in the code graph, via `graphNodeSearches(event)` in `bin/source/graphify-use.mjs` (parity-tested copy of the guard's) (when tool-call `cwd` is null, graph lookup uses the framework repo root).
    - **block**: a tool result whose output matches `Blocked once: "<name>"` (the guard's `detail`).
    - **followed**: a later graphify command in the same session whose covered names include the blocked name (each block counts once).
    - **role**: main-role sessions from `mapRoleSessions`, worker-role sessions from `readSessionRoles(bank)` (`bin/entity/role-map.mjs`), Claude `<sid>/subagents/*.jsonl` transcripts as `subagent`, and every other Claude or agy session as `user` (the owner session).
    - **time**: each event counts at its own tool-call timestamp (`rulesWindowBounds` in `bin/feature/live/live-graphify-use.mjs` for `today`, `7d`, `2w`, `1m` and previous period), not by session.
  - `tool-errors-per-session` (`bin/feature/audit/measure/tool-errors-per-session.mjs`): per day from `tool-events` (`ok === false` rows whose `toolErrorClass` in `bin/entity/tool-event.mjs` is `error`, the tool-error definition of [ADR 0035](../../adr/0035-session-error-signals.md) that `log-stub` also uses), mean tool errors per session (`sid`), share of sessions with errors, and the error count of every category (`top.<category>`); a session that works across days counts in each day, so only the category counts (`top.<category>`, combine `sum`) add up to a week. Only sessions whose CLI runs the bank tool-event hook record `tool-events`, so a session without bank hooks is not counted.
  - `review-first-pass-and-rounds` (`bin/feature/audit/measure/review-first-pass-and-rounds.mjs`): per UTC day of the item's first `review` row (`action-ledger` forever loader, falling back to matched `dispatch` item or feature `branch` via `backlog-claims` / `branch:<name>` when `review.item` is unset), first-pass `APPROVE` share and median/p95 review rounds per item.
  - `reviewer-findings-by-kind` (`bin/feature/audit/measure/reviewer-findings-by-kind.mjs`): per UTC day of the item's first `review` row (`action-ledger` and `backlog-claims` forever loaders), mean reviewer findings per item from summed `meta.findings_by_kind` by kind (`<kind>`) and by implementer CLI (`cli.<cli>.<kind>`, from `target_cli` or `cli` on `implementer` `dispatch` rows, else `unknown`). An item counts when one of its `review` rows carries `meta.findings_by_kind` (`null` is no finding). Each day with counted items has a row for every kind (`FINDING_KINDS` and `other`), and each CLI with counted items that day has one per kind, `0` when none, so `n` is the day's item count; combine `mean`: an item lands on one day, so the n-weighted mean of the day rows is the week or month value.
  - `idle-time-and-cache-rewrite-by-role` (`bin/feature/audit/measure/idle-time-and-cache-rewrite-by-role.mjs`): per week from `session-idle` (`bin/feature/audit/collect/session-idle.mjs`, Claude transcripts per-file turn gaps and `~/.9router/model-catalog.json` `cache_creation` pricing) and `session-roles`, idle minutes (>=5m turn gaps), next-turn `cache_creation_input_tokens` and `rewrite-usd` by role (`missing: ["opencode", "agy"]`).
  - `compactions-by-role` (`bin/feature/audit/measure/compactions-by-role.mjs`): per week from `compactions` (`bin/feature/audit/collect/compactions.mjs`, Claude `compact_boundary` and OpenCode `session_v2`/`session_message` compaction rows) and `session-roles`, compactions per session by role (`missing: ["agy"]`).
  - `hook-latency-by-event` (`bin/feature/audit/measure/hook-latency-by-event.mjs`): per week from `hook-latency` (`bin/feature/audit/collect/hook-latency.mjs`: Claude `hook_success` `durationMs` on bank hooks, and opencode/agy `latency` guard signals), p50 and p95 latency in ms of completed runs per CLI and hook event (`hook-latency-by-event.<cli>.<event>.p50|p95`, cli in `claude|opencode|agy`), and for Claude the count of failed bank hook runs (`hook_cancelled` host timeouts and `hook_non_blocking_error`, excluded from the percentiles) as `.failed` (unit `runs`, `n` completed plus failed); `missing` lists opencode or agy only when that CLI has no rows. The measure is `coarser`: its week and month results are computed from the raw durations of that period, so a month of two or more weeks has a p50 and p95 (percentiles of different weeks cannot be combined). Live: `GET /api/hook-latency?win=today|7d|2w|1m` computes the same per CLI and event on read (`bin/feature/hook-latency-live.mjs`).
  - `adapter-fix-commit-rate` (`bin/feature/audit/measure/adapter-fix-commit-rate.mjs`): per UTC day from `repo` forever loader (`git log --no-merges -- adapters/`), share of commits touching `adapters/` with `fix` prefix.
  - `cost-by-cli` (`bin/feature/audit/measure/cost-by-cli.mjs`): per week from `session-cost`, known session USD spend split by CLI (`claude-code`, `opencode`, `agy`) with unique root session count `n`.
  - `cost-per-merged-pr` (`bin/feature/audit/measure/cost-per-merged-pr.mjs`): per week from `session-cost`, `prs` and `repo-project`, total known USD of the checkout's project sessions divided by the PRs GitHub lists as merged in that week (ISO week of `mergedAt`, `n` is that count). A week where GitHub lists none has no value and carries `missing: ["merges"]`. When the PR list reaches `gh.merged_prs_limit_count`, its oldest week is partial: no value, `missing: ["merges-capped"]`. The action ledger does not feed it: the ledger misses merges made outside an agent's Bash. The measure needs `gh`, so `audit report --offline` skips it.
  - `cost-per-item` (`bin/feature/audit/measure/cost-per-item.mjs`), labelled "item total cost" (every session tied to the item by directory or claim; `orchestrate-usd-per-run` is the "first-run cost", the sessions of the item's first Orca run): per ISO week from `session-cost` and the `backlog-claims` and `backlog-items` forever loaders. Each row's item is `resolveItem` of its `directory` (a subagent row carries its parent's directory); the item's kind is the backlog `kind:` (`other` when unset) and its merged PR is the `PR <n>` of the item's `done/` file `Done:` line (`backlog-items`; one source, because on the real bank it covers 89% of item USD against 54% for the action-ledger `merge` rows and the two agree on every item both name). Rows: `item.<kind>.<id>` USD of the 10 costliest items of the week, `merged.<id>` (1 when the item has a merged PR, else 0) for those items, `kind.<kind>.p50` and `.p95` USD per item over all items of the kind that week, and `unattributed` USD of rows that map to no item. `missing` carries `cost` and `cost-estimated` as in `session-cost-usd-per-week`.
  - `useful-vs-waste-per-week` (`bin/feature/audit/measure/useful-vs-waste-per-week.mjs`): per ISO week from `session-cost`, `session-idle`, `curate-run`, `orca-run` and the `backlog-claims`, `backlog-items` and `action-ledger` forever loaders; the six layer rows sum to the week's known session USD (the sum of `session-cost-usd-per-week`). Per `session-cost` row, in order: (1) `cache-rewrite` takes the `session-idle` `rewriteUsd` of the same session key, capped at the row's cost, out of the row; the rest goes to the first matching layer: (2) `failed` when its `directory` is the `.cache/curate/<run>` folder of a curate run whose newest state is `failed`; (3) `review-rework` when its session is the `child_session` of a `review` ledger row that is the item's second or later review round (the round order `review-first-pass-and-rounds` counts); (4) `unattributed` when `resolveItem` maps it to no item; (5) `abandoned` when the item has no merged PR and either an `orca-run` ended `drop` or `windows.abandoned_item_days` (14) have passed since the end of the item's last session week; (6) `merged` otherwise, so an item younger than that with no merge counts as merged work until it ages. `waste-share` is (`abandoned` + `failed` + `cache-rewrite` + `review-rework`) / (those + `merged`), a ratio row with `num` and `den`; `unattributed` is outside both. A failed Orca dispatch carries no session id (`orca-dispatch-error`), so its USD is not in `failed`.
  - `token-mix-by-type-week` (`bin/feature/audit/measure/token-mix-by-type-week.mjs`): per day or week from `session-cost`, tokens per type (`tokens.in`, `tokens.cache-write`, `tokens.cache-read`, `tokens.out`, summed over every row), each type's est. cost share (`share.<type>`: tokens weighted by one list-price set for every model, in 1, cache write 1.25, cache read 0.1, out 5; shares of one period sum to 1, a share not dollars). A row whose `tokens` lack one of the four fields adds nothing and puts `tokens` in `missing`.
  - `session-cost-distribution-week` (`bin/feature/audit/measure/session-cost-distribution-week.mjs`): per week from `session-cost`, a session unit (one `session-cost` row per `platform`, `session` and, for Claude Code, `agent`; a child counts on its own) falls into one of nine lower-inclusive USD buckets (`lt-0p10`, `0p10-0p50`, `0p50-1`, `1-2`, `2-5`, `5-10`, `10-20`, `20-50`, `ge-50`), giving `n.<bucket>` sessions and `usd.<bucket>` dollars; `top5-share` is the USD of the top `ceil(sessions / 20)` sessions over the week's USD; `top.1` to `top.10` are the costliest sessions (value USD, `covers` carries `platform`, `session`, `role` from `roleGroupOf`, `project`); `top5-share` and `top.N` combine as `recompute` (a month of two or more weeks has no value), the buckets sum. A unit with a row of no cost is left out and puts `cost` in `missing`.
  - `failing-tests-per-week` (`bin/feature/audit/measure/failing-tests-per-week.mjs`, `coarser`: its week and month results count a test once): per day from `test-run-week`, count of distinct failing tests (`n` = runs), the same count per test kind (`kind.process`, `kind.folder`, `kind.unit`, `kind.removed`; one test has one kind, so the four add up to the total) and top 6 failing tests by failure count.
  - `flaky-tests-per-week` (`bin/feature/audit/measure/flaky-tests-per-week.mjs`, `coarser`: its week and month results count a test once): per day from `test-run-week`, count of distinct tests with `flakyHeads > 0` (`n` = runs), the same count per test kind and top 6 flaky tests by clean-head flake count; a day row counts a clean head only when the same head both failed and passed the test within that day.
  - `real-process-share-of-failing-tests` (`bin/feature/audit/measure/real-process-share-of-failing-tests.mjs`, `coarser`: its week and month results count a test once): per day from `test-run-week`, share (0 to 1, three decimals; the dashboard shows it as a percent) of the distinct failing tests whose kind is `process`; no result for a day with no failing test.
  - `orphan-processes-per-run` (`bin/feature/audit/measure/orphan-processes-per-run.mjs`): per day from `test-run-week`, the most processes any test run left alive at suite end (`orphansMax`, a max over days and projects, never a sum, so one leaked process is not recounted by later runs; `n` = runs of the days that carry it); a day with no recorded count is a gap. Zero is the goal state.
### Shared populations

- **Merged PRs:** `gh pr list --state merged --limit 1000 --json number,title,createdAt,mergedAt,headRefName,headRefOid,body,files,commits` (fields opened on PR 463; 418 merged PRs on 2026-11-15).
  PR type is the conventional prefix of `title` (`fix(...)`, `fix:`, `feat(...)`).
- **Non-doc file:** a path not under `docs/` and not containing `.test.` (rule of `D/2026-11-15-audit-set-reuse-recount.py` `isdoc`).
- **Main transcript:** `~/.claude/projects/<dir>/<session>.jsonl`; subagents in `<session>/subagents/agent-<id>.jsonl` with `agent-<id>.meta.json` (`agentType`, `description`, `model`, `parentAgentId`, `spawnDepth`).
- **Human turn:** a `type: "user"` record whose `origin.kind` is `"human"` (also `turnOrigin: "human"`); tool results carry `toolUseResult`, task notifications carry `origin.kind: "task-notification"` (opened on one transcript of 2026-11-15).
- **Orchestrate run:** one item dispatched through Orca, from first dispatch (first ledger `dispatch` event with a registered role in `ROLES` for the item) to PR merge (ledger `merge` event whose detail names `PR <n>`, ignoring `post-merge` hook merges such as `merge origin/main`), backlog drop (`backlog:drop`), or manual close (`backlog:done`); a drop that a later merge follows does not end the run, so an item dispatched Monday, dropped Tuesday, re-dispatched Thursday and merged Friday is one run Monday to Friday whose `sessions` cover the whole span, while an item never merged after its first dispatch ends at its first drop or done; read from `work/<project>/ledger/*.jsonl`; runs whose handoff or end timestamp does not parse are skipped; one history row per ended run, kind `orca-run` (`bin/feature/audit/collect/orca-run.mjs`; history is append-only, except that a stored `end: drop` row is replaced through `replaceRows` by the `end: merge` row of the same key `<project>|<item>|<handoffAt>` once the merge lands, so a run snapshotted between a drop and its re-dispatch still reaches `orchestrate-handoff-to-merge-hours-median`; a stored `merge` or `done` row is never rewritten), holding worker/lead `sessions` (excluding the handoff's `dispatcherSession`) and `ownerTurns` counted across `sessions` plus `dispatcherSession` from Claude, opencode and agy transcripts (excluding Orca automated wakeup and worker-kickoff prompts).
- **Run to PR link:** PR comes from the ledger `merge` event detail and the ledger branch, commit count via `gh` in `ROOT` when the run's project matches the framework project (null otherwise).
- **Run model:** the most frequent `message.model` of the run's assistant records, plus each subagent `meta.json` `model`.
- **Bank logs:** `~/bank/work/<p>/log/*.md` and `log/archive/*.md`, date from the file name prefix `YYYY-MM-DD-HHMM`.
  A log has sections `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` (opened `2026-11-14-0701-system-audit-figure-recheck.md`).
  A stub is `*-stub-<sid8>.md` with lines `session:`, `transcript:`, `user turns:`, `tool uses:`, `user:`, `bank writes:`, `files modified:`, `files read:` (opened `2026-11-14-0649-stub-08462a19.md`; 1087 stubs across `work/`).
- **Backlog items:** `~/bank/work/<p>/backlog/*.md` and `backlog/done/*.md`, frontmatter `created:`, `kind:` (`chore`, `decision`, `feat`, `fix`), `prio:`; body `Intent:`, `Todo:`, `Done:`.
- **Curate commits:** bank git commits with subject `curate: <p>: <n> knowledge, <n> rules, <n> skills, <n> logs` (99 since 2026-10-17); 63 of them carry a `run: <run id>` body line.

### Prior audit

`A/` is the 2026-11-14 audit script folder, deleted on 2026-12-08; `A/` citations below name scripts for design reference only. `D/` is `~/bank/work/luna-bank-framework/docs/`.
The audit scripts read data files in a working directory built by `extract.py`, `scan.py` or `s02_extract.py`; that directory `/tmp/bank-audit-2026-11-14/` still exists on 2026-11-15 (listed) but does not survive a reboot.
"Reusable" below means the script's logic reads live data with an input swap only; each verdict names the input lines opened.

## Quality

### orchestrate / High quality

**Script.**
- Measure id `hq-no-rework-share-proxy` (`bin/feature/audit/measure/hq-no-rework-share-proxy.mjs`), unit share.
- Inputs: merged PRs (`number`, `title`, `mergedAt`, `files[].path`).
- Steps: (1) take PRs merged in the 30 days ending 14 days before the run, so each has a full 14-day look-ahead; (2) for each, look for a fix-type PR merged within 14 days after it that shares a non-doc file; (3) value = PRs with none / PRs.
- Population: all merged PRs; `missing: ["orchestrate-filter", "acceptance"]` (`orchestrate-filter` from `orca-run`; `acceptance`, whether the owner took the PR without rework, has no recorded source).

**Reuse.** `D/2026-11-15-audit-set-reuse-recount.py` section R3 computes this formula on the snapshot `A/improvement-basis/prs-enriched.json` (lines 20-23); the logic is reusable with the input swapped to live `gh`.
`A/improvement-basis/churn-pr.mjs` looks back 7 days per fix PR (last block), a different formula: not reusable for this row.

**Extractable now.** Yes, as proxy; step: port R3 to read live `gh`.

### orchestrate / Verified

**Script.**
- Measure id `verified-test-after-last-commit`, unit share.
- Inputs: merged PRs; `orca-run` rows linked by `pr`; in the run, assistant `tool_use` `name: "Bash"` with `input.command`, and its `toolUseResult` (`stdout`, `stderr`, `interrupted`).
- Steps: (1) find the last Bash command matching `git commit` before the PR's `mergedAt`; (2) look for a later Bash command matching the repo test command (`node --test`) or `eval/suites/memory-protocol/run.mjs`, not `interrupted`; (3) value = PRs with one / linked orchestrate PRs.
- Population: `orca-run` rows with `end: "merge"` in 30 days.

**Reuse.** `A/improvement-basis/afterkw.mjs` scans keyword wording of the snapshot bodies; it does not test the three facts: not reusable.
`A/improvement-basis/classify-final.mjs` holds hand classes as literals: not reusable.

**Extractable now.** Partial: `orca-run` links runs to PRs; step: check test commands in run sessions.

### orchestrate / No bugs from the process

**Script.**
- Measure ids `fix-prs-per-merged-pr` (`bin/feature/audit/measure/fix-prs-per-merged-pr.mjs`) and `catchable-fixes-per-merged-pr`, per month, unit ratio.
- Inputs: merged PRs (type from `title`); `~/bank/work/*/backlog/done/*.md` with `kind: fix` and lines `Cause:` and `catchable:` (`docs/spec/practices/README.md` § Diagnosis).
- Steps: (1) count fix-type PRs and merged PRs per calendar month; (2) count done fix items with `catchable: yes` per month of `Done:`.
- Missing today: 17 done fix items carry 0 `Cause:` and 0 `catchable:` lines (grep 2026-11-15); R5 fills it.

**Reuse.** `A/improvement-basis/churn-pr.mjs` counts fix PRs by `type` on the snapshot; the count is one filter, rewrite rather than reuse.

**Extractable now.** Partial: fix PR count yes; step: count from live `gh`; catchable needs R5.

### orchestrate / Consistency

**Script.**
- Measure ids `consistency-pr-sections-share` (per run model and platform) and `consistency-steps-planned-share`, unit share.
- Inputs: `orca-run` rows; run model; platform from the source; PR `body` headings `^## `; template headings of the historical PR template (Summary, Asked vs delivered, Not asked but done, Evidence, Merge Danger).
- Steps: (1) per run, does the linked PR body carry every template heading; (2) per run, is a plan recorded (a `TaskCreate` or `TodoWrite` tool_use, or a `Write` of a plan file; the plan-file path that `references/planning.md` prescribes is not yet checked) before the first subagent `Edit` or `Write`; (3) group (1) by run model and platform.
- Observed: of the last 60 merged PR bodies, 7 carry the five template headings; other common sets are `Why, What changed, Scope, Blast Radius, Verification` (5) and `Why, What, Left, Verification` (3).

**Reuse.** None: `A/orchestration/runs.json` holds agent models per run, but no split by kind (reuse report row 4).

**Extractable now.** Partial: section match per model yes; step: a heading parser over `orca-run` PRs.

### bank-memory / No repeated mistakes

**Script.**
- Measure id `recorded-mistakes` (`bin/feature/audit/measure/recorded-mistakes.mjs`), unit count.
- `recorded-mistakes` also carries a `<month>.<platform>` result per platform (`claude-code`, `opencode`, `unknown`) from the log's `session:` line, else from the stub that lists the log under `bank writes:`, else `unknown`; Platform classification keeps historical pi stubs (`# Log stub (pi ...)` or `/.pi/agent/sessions/` transcript paths) in `unknown` rather than matching their UUIDs as `claude-code` (bare UUID logs without a pi marker stay indistinguishable from `claude-code`); `missing` lists `recurrence` plus `pi` for months `<= 2026-11` (omitted from `2026-12` onward).
- Inputs: bank logs, bullet lines under `Failures:` and `Lessons:` that are not `- none`, dated by the log file name.
- Steps: count dated mistakes per month of the log date.
- Missing: `recurrence`; no source records whether a mistake happened again.

**Reuse.** `A/bank-effect/t1_rules.py` takes rules, not recorded mistakes, as its unit and reads `logs_idx.json`, `idx_sessions.jsonl`, `idx_user.jsonl` built in the audit working dir (docstring lines 2-8): its candidate sources are reusable as design, not as code.

**Extractable now.** Partial: the pull is a log parse; step: write it.

### bank-memory / Followed

**Script.**
- Measure ids `guard-block-fires-per-session` and `guard-inject-fires-per-session` (per guard), and `eval-rule-fail-share`, unit rate and share.
- `guard-block-fires-per-session` (`bin/feature/audit/measure/guard-block-fires-per-session.mjs`): `block` fires per session, per guard and platform, from `guard` v2 and later rows over the `guard-sessions` count (sessions over all guards). v1 guard rows are not read: a week with v1 rows only is reported missing; signal files are pruned at 30 days, so v2 starts with the last 30 days. Both collectors take the platform from each record's `cli` (`claude` is `claude-code`) and skip a record without `cli` (written before 2026-12-07). Rows stored before then filed every non-`ses*` signal file stem as `claude-code`, so pre-removal weeks `<= 2026-W47` (e.g. `2026-W46` in `audit/history.jsonl`) include `pi-split` in `missing` on `.claude-code` (alongside `eval-rule`); weeks `>= 2026-W48` omit `pi-split`.
- `guard-inject-fires-per-session` (`bin/feature/audit/measure/guard-inject-fires-per-session.mjs`): the same for `inject` fires.
- Inputs: `~/bank/.cache/guards/<p>/<date>-<sid8>.jsonl`, records `{ts, guard, version, kind, cli?, effect?, agent_id?, detail?}` (`docs/spec/memory/guards.md` § Signal file); on 2026-11-15, 71 files, kinds `run` 89614, `fire` 615, `dispatcher` 164, effects `inject` 566 and `block` 49, `result` on 0 records.
  Eval results `eval/suites/memory-protocol/results/*.json`, `results[]` with `group`, `id`, `pass`; questions with `group: 'rule'` are 4 of 26 in `eval/suites/memory-protocol/questions.mjs`.
- Steps: (1) sessions = signal files; (2) per guard, `block` fires / sessions and `inject` fires / sessions; (3) eval: `rule` questions with `pass: false` / `rule` questions in the latest result file.
- A `block` fire is a stopped attempt, not a held violation; violations that no guard covers stay invisible to this script.
- Missing: history across machines and the 30-day deletion (R6, the snapshot kind `guard`); eval results are not current (newest file 2026-10-17).

**Reuse.** `A/observability/guard_signals.mjs` reads `$MEMORY_BANK/.cache/guards` and `work/<p>/guards` live (lines 4-7): reusable as design (the script is deleted).

**Extractable now.** Yes for the guard half; the eval half needs a live eval run.

### bank-memory / Not misled

**Script.**
- Measure id `corrects-lines-per-month` (`bin/feature/audit/measure/corrects-lines-per-month.mjs`), unit lines.
- Also a `<month>.<platform>` result per platform (`claude-code`, `opencode`, `unknown`) from the log's `session:` line, else from the stub that lists the log under `bank writes:`, else `unknown`; Platform classification keeps historical pi stubs (`# Log stub (pi ...)` or `/.pi/agent/sessions/` transcript paths) in `unknown` rather than matching their UUIDs as `claude-code`; `missing` lists `harm` plus `pi` for months `<= 2026-11` (omitted from `2026-12` onward).
- Inputs: bank log lines `- CORRECTS <path>: <text>` (form opened in luna-bank-framework logs; 21 log files under `work/*/log` carry one); R5 `harm:` field (0 lines today).
- Steps: count `CORRECTS` lines per month of the log date.

**Reuse.** `A/bank-effect/t5_corrections.py` reads `logs_idx.json` and `lf_items.json` from its own dir (lines 15-16): not reusable as is; the count is a grep.

**Extractable now.** Yes for the count; harm needs R5.

### curate / Survives

**Script.**
- Measure id `curate-written-invalidated-share` (`bin/feature/audit/measure/curate-written-invalidated-share.mjs`), per write month, unit share.
- Inputs: curate commits (`git log --grep='^curate: '`, `git show --name-status`); knowledge frontmatter `invalid_at:` (112 files on 2026-11-15); `CORRECTS` lines naming a path; current tree for deleted paths.
- Steps: (1) items written = paths added or modified under `knowledge/`, `rules/`, `skills/` by a curate commit, keyed by write month; (2) mark an item invalidated when it later carries `invalid_at:`, is named by a `CORRECTS` path, or is deleted; (3) per month, invalidated / written.

**Reuse.** `D/2026-11-14-system-proposal-v3-recount.py` sections A6 and A12 and `A/bank-effect/t3_vanished.py` read live `~/bank` (`B = ~/bank`, line 4; `t3_vanished.py` `expanduser('~/bank')`): reusable for the deleted and `invalid_at:` halves (`t3_vanished.py` as design only); the per-commit join is new.

**Extractable now.** Yes.

### curate / Reliable

**Script.**
- Measure ids `curate-failed-run-share` (by `class` and `step`), `curate-dropped-items-per-run`, `curate-omissions-per-run` and `curate-fix-prs-per-month` (`bin/feature/audit/measure/curate-fix-prs-per-month.mjs`), units share, per run and count.
- Measure id `curate-success-share` (`bin/feature/audit/measure/curate-success-share.mjs`): per week, the share of runs whose newest `curate-run` state is `ready`, `reviewed` or `committed`; `n` = runs of the week.
- Inputs: `~/bank/.cache/curate/runs.jsonl` fields `run`, `state`, `step`, `class`, `at` (14 lines from 2026-11-12, 13 distinct runs); per run `findings.jsonl` (from 2026-11-15), lines by `severity` and `class`; merged fix-type PRs whose `files` touch curate code.
- Steps: (1) the last line per `run`, last 30 runs by `at`; (2) failed / ended, split by `class` and `step`; (3) over the same runs in the step-folder layout (a run with step folders and no `findings.jsonl` had no bad event and counts as zero), mean lines with `severity: dropped` and mean lines with `class: omission` (a run that does not fail may still drop items); (4) fix PRs per month.
- Missing: history off this machine (R6, the snapshot kind `curate-run`, which keeps per-run findings counts); flat-layout runs (before the step-folder layout) have no findings ledger and are left out of step (3), with `missing: ["findings.jsonl"]`.

**Reuse.** `D/2026-11-14-system-proposal-v3-recount.py` section A4 reads live `runs.jsonl` (line 138): reusable.

**Extractable now.** Yes.

## Cost

### orchestrate / Lower cost at kept quality

**Script.**
- Measure id `orchestrate-usd-per-run` (`bin/feature/audit/measure/orchestrate-usd-per-run.mjs`), labelled "first-run cost": the USD of the sessions of an item's first Orca run (`orca-run` `sessions`). The item's whole spend, every session tied to it by directory or claim, is `cost-per-item`, labelled "item total cost". Unit USD, headlines the last ended ISO week.
- Inputs: `orca-run` rows (`sessions`, excluding `dispatcherSession`) and `session-cost` rows (`session`, `cost`).
- Steps: (1) take the newest week with `orca-run` rows (suffix `.<week>`); (2) per run, sum `session-cost` `cost` over rows whose `session` is in `sessions`; when only a subset of a run's `sessions` has rows, still count the run (lower bound) and add `session-cost` to `missing`; exclude no-row runs with `missing` `session-cost`; a `null` cost excludes the run with `missing` `router-db`; (3) median USD per run.
- Missing: calls outside 9router are not counted.

**Reuse.** `A/cost/t6.py` reads `tx.sqlite` and `prs.json` in its working dir (inputs grep): its two attribution rules are reusable as design; `router.mjs` is tested repo code and replaces it.

**Extractable now.** Yes.

### orchestrate / Time

**Script.**
- Measure id `orchestrate-handoff-to-merge-hours-median` (`bin/feature/audit/measure/orchestrate-handoff-to-merge-hours-median.mjs`), unit hours.
- Inputs: `orca-run` rows (`end`, `handoffAt`, `endedAt`).
- Steps: median of `endedAt - handoffAt` over `orca-run` rows with `end: "merge"` in the week.

**Reuse.** None: the measure reads `orca-run` rows.

**Extractable now.** Yes.

### orchestrate / Lean process

**Script.**
- Measure id `orchestrate-prompt-bytes` (`bin/feature/audit/measure/orchestrate-prompt-bytes.mjs`), unit bytes.
- Inputs: repo git `git ls-tree -r -l HEAD prompts/pstack/ prompts/agents/` (`*.md` files).
- Steps: sum the byte size of all `*.md` files under `prompts/pstack/` and `prompts/agents/` at `HEAD`.

**Reuse.** `D/2026-11-15-audit-set-reuse-recount.py` section R4 reads git only (line 40 `git()`): reusable for (1).

**Extractable now.** Yes.

### bank-memory / Faster

**Script.**
- Measure ids `faster-research-calls-ratio` and `faster-research-seconds-ratio`, unit ratio.
- Inputs: `eval/suites/memory-protocol/results/*.json`, `results[]` fields `group`, `id`, `pass`, `toolCalls` (a count of every tool call); the `claude -p` stream `result` event is not kept.
- Steps: run both arms with `--repeat 3` on questions of `group` `recall`, `temporal`, `stale`; per question, median `toolCalls` with bank / without; median over questions.
- Missing: seconds (R7); `toolCalls` counts all calls, not those before the first answer.

**Reuse.** None (reuse report row 14).

**Extractable now.** Partial: calls after one live eval run of both arms.

### bank-memory / Worth its context

**Script.**
- Measure id `items-unused-90d-share`, unit share.
- Inputs: bank items `knowledge/**/*.md`, `skills/**/SKILL.md` (not invalidated); R3 used items; proxy until R3: stub `files read:` paths under `~/bank/`, transcript `Skill` `input.skill`, Bash `bank search` output paths.
- Steps: items with no use in 90 days / items older than 90 days.
- Missing: R3; injected rules leave no trace; a 90-day window needs transcripts to 2026-10-16 onward (oldest file found 2026-10-16, `cleanupPeriodDays: 100`).

**Reuse.** `A/bank-usage/d_knowledge.py` and `b_skills.py` read the audit working dir stats files (one `/tmp` path each): not reusable without `scan.py`.

**Extractable now.** Partial as proxy on stubs.

### bank-memory / Lean context

**Script.**
- Measure id `session-start-chars` (`bin/feature/audit/measure/session-start-chars.mjs`), per project, unit chars.
- Inputs: bank check output fields `sizes[].scope` and `sizes[].session`; `CONTEXT_WARN`.
- Steps: read the session size per scope.

**Reuse.** `D/2026-11-14-system-proposal-v3-recount.py` section A8 calls `checkData()` (lines 226-244): reusable; the snapshot kind `context-size` overlaps and may own it.

**Extractable now.** Yes.

### bank-memory / Cleanup

**Script.**
- Measure id `cleanup-actions-per-month` (`bin/feature/audit/measure/cleanup-actions-per-month.mjs`): per UTC day from `action-ledger` `clean:<type>` rows (`merge`, `compress`, `demote`, `promote`, `remove`), event counts (`clean-<type>-count`, unit `events`) and summed `before - after` tokens (`clean-<type>-tokens`, unit `tokens`).
- Measure id `cleanup-tokens-saved-per-batch` (`bin/feature/audit/measure/cleanup-tokens-saved-per-batch.mjs`): per calendar month from `action-ledger` `clean:<type>` rows grouped by session (or calendar day fallback) within each project, emitting `batches` (unit `batches`), `tokens-saved`, `tokens-per-batch`, and per-batch `batch-<YYYY-MM-DD>` rows (unit `tokens`).
- Inputs: `forever['action-ledger']` (`work/<project>/ledger/<YYYY-MM>.jsonl`).

**Extractable now.** Yes.

### curate / Valuable

Status: out of scope (owner 2026-11-26).

**Script.**
- Measure id `curated-item-eval-delta`, unit percentage points.
- Inputs: eval cases built from curated items (none today); eval results per arm.
- Steps: per item, pass rate with the item minus without it; mean over items.
- Missing: eval cases and R3 to pick used items.

**Reuse.** None (reuse report row 17).

**Extractable now.** Out of scope (owner 2026-11-26).

### curate / Cost per kept item

**Script.**
- Measure id `curate-usd-per-kept-item` (`bin/feature/audit/measure/curate-usd-per-kept-item.mjs`), unit USD per item, per week.
- Measure id `curate-usd-burned` (`bin/feature/audit/measure/curate-usd-burned.mjs`), per week, unit USD (money lost on failed curate runs): `curate-run` cost summed over runs whose newest state is `failed`; runs without a known cost name `cost` missing, runs with unknown-cost calls name `cost-unknown` missing.
- Inputs: `~/bank/.cache/curate/<run>/status.json` (`costUsd`, `roleCosts`, `counts`, `state`); `apply.json` `{applied[], declined[], vetoed[]}` with `applied[]` `{target, kind, status, sha256}`, `kind` in `rule`, `skill`, `note`; `runs.jsonl` `costUsd`, `costUnknown`; curate commit `run:` lines; surviving notes from Survives.
- Steps: (1) per run, cost from `status.json`, else `runs.jsonl`; (2) kept = applied rules and skills plus applied notes not invalidated; (3) sum cost / sum kept over runs with both.
- Implemented now (2026-11-26): steps 1 and 3 from `curate-run` history rows, kept = `appliedByKind` rules plus skills summed over the newest row per run; applied notes stay out and the result names `note-survivors` missing, because history rows carry counts, not per-note targets, so the survivor join cannot run from history alone.
- Missing: cost before 2026-11-12 lives only in run dirs (39 `status.json`, 36 `apply.json` of 116 dirs); 36 of 99 curate commits carry no `run:` line.

**Reuse.** `D/2026-11-14-system-proposal-v3-recount.py` section A3 reads live run dirs (line 117): reusable for steps 1 and 3.

**Extractable now.** Partial; rules and skills are registered; the note half waits on the survivor join (per-note apply targets in history or a run-dir reader).

## Automation

### orchestrate / Autonomy

**Script.**
- Measure id `orchestrate-owner-turns-per-run` (`bin/feature/audit/measure/orchestrate-owner-turns-per-run.mjs`), unit turns.
- Inputs: `orca-run` rows (`ownerTurns`).
- Steps: mean owner human turns per run from `orca-run` `ownerTurns` (`n` = runs).

**Reuse.** `A/orchestration/s04_runs.py` splits runs but reads the audit working dir `orchestration/events.jsonl` (line 3-5) and misses the `orchestration` skill form; its segmenting rule is reusable as design.

**Extractable now.** Yes for `ownerTurns`.

### curate / Good drafts

**Script.**
- Measure ids `curate-accept-share` (per layer) and `curate-review-seconds-per-draft`, units share and seconds.
- Measure id `curate-accepted-items-per-run` (`bin/feature/audit/measure/curate-accepted-items-per-run.mjs`): per kind (`rule`, `skill`, `note`), the median and p90 of accepted items per run from `appliedByKind` of the newest v3 `curate-run` row per run, over all runs, and `median.total`, the median over runs of the items accepted across all three kinds (the Curate KPI Accepted per run); `n` = runs counted.
- Inputs: per run dir, `apply/apply.json` `applied`, `declined`, `vetoed`; `draft/drafts.json` `[{target, claims, skip, reason, decline_hint}]`, `skip` in `covered`, `not-rule`, or absent; `apply/shown.json` `{targets, shownAt}`; `~/bank/curate/decisions.jsonl` (835 lines, `kind` `new`/`edit`/`skip`, `layer`, `run`, `date`).
- Steps: (1) per layer, accepted = `applied` of rules and skills; declined = `declined` plus `vetoed`; skipped = drafts with `skip`; (2) share over accepted, declined and skipped drafts.
- Missing: review seconds (R4): `applied[]` keys are `target`, `kind`, `status`, `sha256`, no `shownAt` or `appliedAt`.
- Run files use one folder per step since 2026-11-15; earlier runs hold the same files flat at the run dir root, and a reader takes either.
- Older run dirs hold an `apply.json` list shape `[{outcome, target}]` (`A/bank-effect/t3b_curate.py` docstring).

**Reuse.** `A/bank-effect/t3b_curate.py` reads live run dirs and handles both `apply.json` shapes, but also reads `logs_idx.json` from the audit dir (inputs grep); `D/2026-11-14-system-proposal-v3-recount.py` A1 and A2 read live run dirs: reusable for the share (the `A/` script as design only).

**Extractable now.** Yes for the share; review time after R4.

### bank-memory / Knowledge measures (snapshot history)

Decision record: `docs/proposals/2026-11-16-audit-snapshot-topic-measures.md`, Topic 2. Measures are computed on read. Script only; quality judgments (still true, duplicate, usable summary) stay outside the snapshot.

**Script.**
- Measure ids, split by scope (folder under `knowledge/`): `knowledge-notes-created-per-week` (`bin/feature/audit/measure/knowledge-notes-created-per-week.mjs`) and `knowledge-notes-invalidated-per-week` (`bin/feature/audit/measure/knowledge-notes-invalidated-per-week.mjs`) (unit notes; notes whose `created:` or `invalid_at:` date lies in the last 7 days; `n` = notes of the scope), `knowledge-summary-defects-share` (`bin/feature/audit/measure/knowledge-summary-defects-share.mjs`) (unit share; live notes with `summary:` missing or over 80 chars).
- Measure ids, split by platform suffix `.claude-code`, `.opencode`, with the first three read from collected `bank-use` rows (one per session in an ended week, stored on the day of its last call), per day: `bank-search-calls-per-session` (`bin/feature/audit/measure/bank-search-calls-per-session.mjs`: Bash calls running `bank.mjs search` per session), `bank-search-zero-hit-share` (`bin/feature/audit/measure/bank-search-zero-hit-share.mjs`: calls whose output is `# no matches` or empty; calls without a result are not counted), `knowledge-read-count` (`bin/feature/audit/measure/knowledge-read-count.mjs`: Read calls on `<bank>/knowledge/**/*.md`); `knowledge-notes-unread-90d` (`bin/feature/audit/measure/knowledge-notes-unread-90d.mjs`: live notes with no Read in the last 13 ISO weeks, `covers.notes` lists their bank-relative paths, combining `bank-use` collected rows and the `bank-tree` forever loader; `bank-use` stores week and bank-relative reads without a per-read timestamp, so the window is 13 ISO weeks (91 days) rather than exact 90 days; `n` = live notes).
- Inputs: bank `knowledge/**/*.md` frontmatter; Claude Code transcripts and subagent transcripts ; opencode `opencode.db` tables `session_message` (type `assistant`, `data.content[]` items of type `tool`, names `shell` and `read`) joined to `session_v2.directory` (schema read with `sqlite3 -readonly` 2026-11-16; the legacy `part` table stops at 2026-10-01 and is not read).
- Missing: `source` when a platform source is absent; `pi` on `bank-search-calls-per-session`, `bank-search-zero-hit-share`, and `knowledge-read-count` for weeks `<= 2026-W47` (omitted `>= 2026-W48`), and on `knowledge-notes-unread-90d` while its 13-week rolling window overlaps `<= 2026-W47` (clears in `2027-W08` when `minWeek >= 2026-W48`); `history-90d` on unread-90d when the oldest transcript or message is under 89 days old; injected notes leave no Read trace (R3).

## Precondition

### bank-memory / Used

Status: out of scope (owner 2026-11-26).

**Script.**
- Measure id `items-used-of-applied-share`, unit share.
- Inputs: per session, used items = stub `files read:` paths under `~/bank/knowledge/`, `~/bank/skills/`, `~/bank/rules/`, transcript `Skill` `input.skill` matching a learned skill name, Bash `bank search` commands.
- Steps: out of scope (owner 2026-11-26).
- Missing: injected rules leave no read trace (R3).

**Reuse.** `A/bank-usage/h_sessions.py` imports from the audit working dir `bank-usage` (line 3): not reusable without `scan.py`.

**Extractable now.** Out of scope (owner 2026-11-26).

### bank-memory / Every platform

**Script.**
- Measure ids: each bank-memory measure id with a `.<platform>` suffix.
- Inputs: Claude Code transcripts; opencode `~/.local/share/opencode/opencode.db` table `session_v2` (1959 rows; columns include `directory`, `model`, `agent`, `cost`, `tokens_input`, `tokens_output`, `time_created`); agy `~/.gemini/antigravity-cli/conversation_summaries.db` table `conversation_summaries` and `brain/<id>/.system_generated/logs/transcript_full.jsonl`; guard signal files by session id shape (`ses*` for opencode, all others folded into `claude-code`—conflating pre-removal `<= 2026-W47` pi UUID stems, hence `pi-split` on `.claude-code` for `<= 2026-W47`). Historical pi sessions (`~/.pi/agent/sessions/`, active `2026-10-02`–`2026-11-21` / `2026-W47`) are preserved via `missing: ["pi"]` on periods `<= 2026-W47` / `<= 2026-11` and `unknown` classification for pi stubs.
- Steps: run each bank-memory script once per source reader.
- Missing: eval runs on Claude Code only.

**Reuse.** `D/2026-11-14-system-proposal-v3-recount.py` A7 counts guard files by id shape: reusable for that count only.

**Extractable now.** Partial: guard and stub halves; the transcript halves need the readers wired into each script.

## Summary

| Row | Type | Extractable now | Blocking recorder | Reuse |
|---|---|---|---|---|
| orchestrate / High quality | script-only | yes, proxy | none | recount R3 logic, input swap |
| orchestrate / Verified | script-only | partial | none | none |
| orchestrate / No bugs from the process | script-only | partial | R5 | none (one filter) |
| orchestrate / Consistency | script-only | partial | none | none |
| bank-memory / No repeated mistakes | script-only | partial | none | design only (`t1_rules.py`) |
| bank-memory / Followed | script-only | yes (guards) | R6 | `guard_signals.mjs` |
| bank-memory / Not misled | script-only | yes | R5 | none (grep) |
| curate / Survives | script-only | yes | none | recount A6, A12, `t3_vanished.py` |
| curate / Reliable | script-only | yes (findings from 2026-11-15) | R6 | recount A4 |
| orchestrate / Lower cost at kept quality | script-only | yes | none | `router.mjs`; `t6.py` design |
| orchestrate / Time | script-only | yes | none | none |
| orchestrate / Lean process | script-only | yes (tree bytes) | none | recount R4 |
| bank-memory / Faster | script-only | partial | R7 | none |
| bank-memory / Worth its context | script-only | partial, proxy | R3 | none |
| bank-memory / Lean context | script-only | yes | R6 | recount A8 |
| curate / Valuable | out of scope (owner 2026-11-26) | no | R3, eval cases | none |
| curate / Cost per kept item | script-only | partial | R6 | recount A3 |
| orchestrate / Autonomy | script-only | yes (`ownerTurns`) | none | none |
| curate / Good drafts | script-only | yes (share) | R4 | recount A1, A2; `t3b_curate.py` |
| bank-memory / Used | out of scope (owner 2026-11-26) | no | R3 | none |
| bank-memory / Every platform | script-only | partial | none | recount A7 |
| change impact | script-only (`bank audit report --pr <n>`) | yes | none | none (reads ledger, backlog, history, `gh`; `bin/feature/audit/pr-impact.test.mjs`) |

"recount" is `D/2026-11-14-system-proposal-v3-recount.py` for sections A1 to A18 and `D/2026-11-15-audit-set-reuse-recount.py` for sections R1 to R4.
