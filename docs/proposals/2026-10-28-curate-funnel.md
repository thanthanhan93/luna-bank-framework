# Curate funnel redesign: read-time slicing, stable role sections, and accountable judgment

Status: implemented on branch `curate-funnel-a-d1-1028` (review and PR pending); amends [2026-10-25-curate-agents-dedup](2026-10-25-curate-agents-dedup.md).
Date: 2026-10-28.
Backlog: `curate-funnel-too-wide-189-claims-89-gate-drops-32-of-33-dra`.

## Problem

Live curate run 20261028-053924 spent $8.6377 over 30 logs and yielded only 1 approved rule of 33 drafted, while writing 13 knowledge notes without review.
The curate funnel pushed worth-testing and filtering to the tail of the pipeline.

Data from run 20261028-053924:
- Extractor produced 189 claims across 11 batch agents (`curate-lib.mjs:41-43`).
- 89 of 189 claims (47%) were dropped at validate gate 1.
- Slicing data revealed that 72% of the 89 drops came from `Open:` (21 claims, 81% drop rate), `Done:` (17 claims, 82% drop rate), and stub sections (37 claims, 89% drop rate).
- `Lessons:` yielded 39 claims with only 3 drops (8% drop rate, 92% kept), confirming wide-capture in session logs works as designed.
- Drafter produced 33 rule drafts; 32 were declined by the user (`curate-apply.mjs:121-129`).
- 20 of the 32 declined drafts duplicated existing rules, protocol, or skills because the dedup stage never compared drafts against existing bank rules.
- 5 of 32 drafts had weak evidence accepted by the drafter (`curate-drafter.md:31`).
- `rules/declined.jsonl` recorded no `reason` field (`curate-apply.mjs:122-129`), preventing subsequent runs from learning why drafts were rejected.
- Notes audit of 15 notes on disk (12 new, 2 updated, 1 written-then-skipped) showed 7 of 15 failed the knowledge test by duplicating repo documentation or protocol files (47% invalid).
- 22 writer agents cost $3.16 (37% of run cost); 6 spawned writers immediately skipped, wasting subagent invocations (`curate-writer.md:30-34`).
- Across 37 agents, 485KB of 931KB tool-result context (52%) was redundant re-reads of `protocol.md`, `glossary.md`, `knowledge.md`, and full `dedup-fact.json` (~54KB) caused by prompt Read mandates (`curate-extractor.md:20`, `curate-writer.md:22`, `curate-dedup.md:20`, `curate-drafter.md:22`).

## Root Cause

Two architectural flaws caused the waste:
1. Whole-file loading in prep (`bin/curate-lib.mjs:41-43` `unitText`): loading entire logs and stubs forced the extractor to classify transient lines (`Done:`, `Open:`, stub counters) that the protocol already marks ephemeral.
2. Filtering pushed to the tail: no pipeline stage had access to the repository to verify facts, the dedup stage only grouped without checking existing rules or repo state, the knowledge writer was ungated, and the user remained the sole quality gate at apply.

## Decisions

All decisions are binding per the 2026-10-28 review.

### 1. Read-time EXTRACT_SECTIONS slicing (Problem A)
- `unitText` in `bin/curate-lib.mjs` slices units at read time using an `EXTRACT_SECTIONS` configuration table; prep calls it unchanged.
- Log and stub formats on disk remain untouched; disk read chain, `bank recent`, and backlog markers are unaffected.
- Slices extracted into the batch prompt: log `Lessons:`, `Failures:`, and `Facts:` sections, plus stub `signals:` sections only.
- `Done:`, `Open:`, and noisy stub sections (user excerpts, command counters) never reach the extractor prompt.
- Slicer handles inline-style logs (heading with text on the same line).
- Todo branch is completely removed from curate: no todo label, no `intent` validation, no `dedup-todo` agent, no `curate-todos.mjs`, and no `curate-extractor.md:29-34` todo block; undone session work enters the backlog directly via live `backlog add` per existing protocol.
- Extractor is narrowed to label `fact|lesson` and filter `not-durable` only; blind `in-repo` guessing without repo access is removed from the extractor.
- Tool-error durability rule is added to the extractor: a stable tool rule in `signals:` is kept as a tool fact; circumstantial errors drop as `not-durable`.
- New extractor output schema: `[{line, section, claim, label, scope, keep}]` where `keep: false` replaces explicit `reason: not-durable`.

### 2. ROLE_SECTIONS prompt building and heading restructure (Problem D1)
- Prompt building via a `ROLE_SECTIONS` table replaces subagent "First step: Read" mandates for protocol files.
- Relevant protocol sections are sliced and inlined directly into agent prompts at launch.
- `protocol/protocol.md`, `protocol/glossary.md`, and `protocol/knowledge.md` are restructured into stable `##` heading sections (content unchanged) to serve as durable anchor keys.
- `bank check` validates that every key in `ROLE_SECTIONS` resolves to an existing heading anchor.
- Subagents no longer read full protocol files or full `dedup-fact.json`.

### 3. Pipeline redesign: dedup removed, single writer and drafter
- The `curate-dedup` stage (3 agents) is removed entirely.
- Deduplication and cross-batch reconciliation redistribute naturally to single accountable judges who observe all claims for their respective kind.
- Single tier-2 writer: receives all `keep: true` fact claims, pre-attached repo-grep hits, bank INDEX rows, and `ROLE_SECTIONS` slices; performs worth-judging, groups across batches, writes or updates notes directly, or skips with reasons `in-repo | dup-note | thin | pointer`.
- Single tier-2 drafter: receives all lesson claims, current rules list (`path` and `summary`), protocol headings, skill names, and `rules/declined.jsonl`; groups lessons across batches, worth-judges against existing rules/protocol/skills, validates external evidence, and produces `drafts.json`.

### 4. Repo-grep pre-step and pointer-routing cut
- A deterministic script pre-step runs before the writer using `rg` and `git log --grep` against the curated project repo.
- Repo path is determined from `knowledge/<project>/overview.md` repo pointer, falling back to stub `cwd:` lines; if unresolvable, claims are flagged `ungrepped`.
- Distinctive identifiers from each fact claim are grepped; top 5 hits (`file:line: matching-line` + total match count) are attached to the claim; terms matching 50+ lines are flagged as generic without dumping matches; claims already citing `file:line` skip grep.
- Writer marks `in-repo` skip only when grep hits demonstrate the repo already states the fact.
- Pointer-routing cut: the writer never writes or updates `knowledge/<project>/overview.md`; pointer-shaped claims are skipped with reason `pointer` and surfaced in the writer manifest; overview maintenance belongs exclusively to live sessions and `/overview`.

### 5. Review and declined ledger (Problems E3 lite and 1B)
- E3 lite notes review: `bank curate apply --show` presents the writer manifest (`target`, `status`, `claims`, `summary`, `reason`) alongside rule drafts so the user can review note titles and summaries before commit.
- Note veto: user veto removes untracked files for `new` notes, and restores modified files from `startCommit` (recorded by prep at run initialization) for `updated` notes.
- 1B decline reason: drafter attaches `decline_hint` (nearest covering rule, protocol, or skill path) to every draft in `drafts.json`; upon user decline during `apply`, the user confirms or edits the hint into a mandatory `reason` field written to `rules/declined.jsonl`.

## Changes by Component

- `bin/curate-lib.mjs`: add `EXTRACT_SECTIONS` and `ROLE_SECTIONS` configuration; update `unitText` to slice sections; simplify `validateBatch` to `fact|lesson` and boolean `keep`; add writer manifest verification.
- `bin/curate-prep.mjs`: record `startCommit` git SHA at run initialization (no slicing edit; slicing comes from `unitText` in `bin/curate-lib.mjs`).
- `bin/curate-repo-grep.mjs`: extract claim terms and query project repo using `rg` and `git log`.
- `bin/curate-inputs.mjs`: write per-run input files for the writer and drafter (`index.txt` INDEX rows, `rules.json` rule paths + summaries, `skills.txt` skill names); the drafter reads `rules/declined.jsonl` directly.
- `bin/curate-apply.mjs`: display writer manifest in `--show`; support note veto via `startCommit` restore or deletion; prompt and store `reason` from `decline_hint` into `rules/declined.jsonl`.
- `bin/curate-verify.mjs`: remove dedup set verification; verify writer manifest against note receipts, mtimes, claim id conservation, and summary length (<= 80 chars).
- `bin/curate-todos.mjs`: delete script and corresponding tests.
- `agent-skills/curate/SKILL.md`: update orchestrator steps to remove dedup and todos steps; spawn single writer and single drafter; present notes manifest and decline hints at the approve step (step 8).
- `agent-skills/curate/agents/curate-extractor.md`: narrow to `fact|lesson` classification, tool-error durability rule, and new schema; remove Read mandates and todo guidance.
- `agent-skills/curate/agents/curate-dedup.md`: remove file.
- `agent-skills/curate/agents/curate-writer.md`: rewrite for single tier-2 session consuming all facts, repo-grep hits, INDEX rows, and emitting manifest report.
- `agent-skills/curate/agents/curate-drafter.md`: rewrite for single tier-2 session consuming all lessons, rules list, protocol headings, skill names, and generating `decline_hint`.
- `protocol/protocol.md`, `protocol/glossary.md`, `protocol/knowledge.md`: restructure into `##` heading sections for `ROLE_SECTIONS` anchoring.

## Expected Cost Effect

- Implementation pins the extractor, writer, and drafter to haiku (user order 2026-10-28); the estimates below assume tier-2, so actual cost should come in lower — confirm on the first live run.

- Subagent count drops from 37 agents to 12 per run (10 extractors + 1 writer + 1 drafter).
- Run cost decreases from $8.64 to an estimated $4.50-$5.50.
- Extractor cost remains ~$1.25 at tier-2.
- Writer cost drops from $3.16 across 22 ungated spawns to ~$0.50-$1.00 for 1 tier-2 session.
- Drafter cost remains ~$0.88 for 1 tier-2 session.
- Dedup cost ($0.82) is eliminated completely.
- Context tool waste decreases by ~485KB per run due to elimination of redundant protocol file reads.

## Risks

- Slicing edge cases: logs with non-standard section headers or inline content could drop claims; mitigated by heading tolerance in the parser.
- Heading drift: moving protocol content to new headings could break `ROLE_SECTIONS` prompt injection; mitigated by `bank check` asserting all anchor keys exist.
- Single writer or drafter context limits: a run with hundreds of claims could exceed single-agent attention; mitigated by previous wave reduction via `EXTRACT_SECTIONS` and volume cuts.

## Out of Scope

- Piloting tier-3 models for the extractor is a post-merge evaluation task.
- Full consolidation of definitions across protocol files is deferred to the memory philosophy rework.
