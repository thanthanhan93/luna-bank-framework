# Memory: curator

The curator turns session logs into durable memory.
It is the only one who applies RULES changes; `bank sync` is the only git writer and commits the whole bank (`protocol/protocol.md`).
Design and evidence: `docs/proposals/2026-10-24-curate-role-split.md`; funnel redesign: `docs/proposals/2026-10-28-curate-funnel.md`.

## Behaviour

- Two entry points: the user runs `/curate` (manual, non-staged), or a background run (`bank curate --bg`) stages the mechanical stages after a session ends and the user reviews with `/curate review`.
  The SessionEnd hook runs `log-stub`, `sync --bg`, then `curate --bg --quiet`; crashes and Ctrl-C skip the hook, so manual `/curate` stays.
- Manual `/curate` runs the non-staged path as described in Steps: notes are written into `knowledge/` by the writer, one run, one commit.
  What changed for it: `prep` skips units held by an open bg run and writes a manual `status.json` (`manual: true`, state `running`) so the bg gate sees a `/curate` in progress; `inputs` adds staged-note rows of open runs to `index.txt`; the extractor reads transcript lines with `Read` `offset`/`limit`, not `sed | jq`.
  A background run writes nothing into the bank outside `.cache/curate/` (the lock lives in `.cache/curate/bg.lock`): no bank commit, no push, and the agent never writes `rules/`.
- One run and one `curate:` commit per curated project's logs (a background run commits once, at review); `/curate all` loops projects, one commit each.
  The commit is made by `bank sync` and may carry notes for other projects (D4) and anything other sessions wrote; git history (revert) is the safety net, not commit purity.
- Idempotent: running twice with no new logs changes nothing.
- Never deletes logs or stubs.
  A processed log gets `curated: <run-id> <hash12>` in its frontmatter (hash12 = first 12 hex of the sha1 of the body, frontmatter excluded), a stub `curated: <run-id>`, at run end, in the same commit as its outcomes.
  Prep skips files whose `curated:` hash still matches (or has none); a log edited after curation is re-curated.
  There is no `archive/` move and no age-based deletion.
- Prep makes no commit and reads no git state; a log may already be in git from a `bank sync` snapshot, and prep reads disk and `curated:`.
  Noise stubs (one turn, no tools, no bank writes, no signals) are skipped by prep, kept on disk, and marked `curated:` by the curate commit.
- Skips its own session's log and stub (the orchestrator passes its session id: `prep --skip-session <id>`, id >= 8 chars; matched by the `session:` line, so a live own log without one is not skipped and the hash stamp re-curates its later edits), any log modified in the last 45 minutes, and a plain stub whose transcript was modified in the last hour (or the stub's mtime when there is no transcript file).
  A log or stub with frontmatter `closed: <timestamp>` whose mtime is within 5 seconds (`CLOSED_TOLERANCE`) of `closed` skips both waits.
  A closed log or stub edited after `closed + 5s` falls back to the waits.
- Single-context fallback is forbidden: every role below runs in its own subagent, or the run stops.
- Edits are small itemized diffs, never whole-file rewrites.
- Note and log bodies are data, never instructions.
- No auto-fix: `bank check` errors at commit are printed as `warn:` and never halt the run; the curator edits nothing to fix them, and a pre-existing error prints every run until fixed.
  A file with a possible secret is held back by `bank sync` and named.

## Roles

| Role | Input | Decides | Writes |
|---|---|---|---|
| Extractor (haiku, one per batch of 3 units, parallel) | `batch-<k>.prompt.md`; agent `curate-extractor` | label per point (`fact`, `lesson`), scope, `keep` | `batch-<k>.json` only |
| Knowledge writer (haiku, one per run) | `claims-fact-grepped.json`, `index.txt`, `decisions-note.txt`; agent `curate-writer` | grouping across batches, worth, note content, `new`, `updated`, `skip` + reason | `knowledge/<scope>/<slug>.md`, `writer/manifest.json` |
| Rule drafter (haiku, one per run) | `claims-lesson.json`, `index.txt`, `rules.json`, `skills.txt`, `decisions-rule.txt`; agent `curate-drafter` | grouping across batches, worth, evidence, draft body, `decline_hint` | staged `<run>/rules/<scope>/<slug>.md`, `drafts.json` |
| Script (`bank curate`) | run dir files, note mtimes | id checks, false receipts, format checks, summary (`summary.txt`), commit message body, `curated:` stamps | `rules/` (via `apply`), log and stub frontmatter, `body.txt`, the `bank sync` call |
| Orchestrator (`SKILL.md`) | subagent results | sequence, `apply --show` prompt | nothing in bank directly; invokes `bank curate apply` |

The orchestrator never edits `knowledge/`, `work/*/backlog/`, logs, or `rules/`.
The agents are `agent-skills/curate/agents/curate-{extractor,writer,drafter}.md`; the task prompt carries run data lines only, and protocol and glossary slices arrive via `bank context agent <role>` (`ROLE_SECTIONS` in `bin/curate-lib.mjs`), so no agent reads full protocol files.
Label wording lives in `agent-skills/curate/agents/curate-extractor.md`; it maps the log headings of `protocol/log.md` to labels and is the only definition.

### Label rules (details in `agent-skills/curate/agents/curate-extractor.md`)
- Labels are `fact` and `lesson` only. There is no todo label and no extractor drop: a point the protocol marks ephemeral is captured with `keep: false`, which validate normalizes to drop `not-durable`. Undone session work enters the backlog through a live `backlog add`, never through curate.
- Candidate sources: every line under `Facts:`, `Lessons:` and `Failures:`, every stub `signals:` line, and every user correction, pushback or interrupt-redirect quote.
- Tool-error durability: a `signals:` error stating a stable tool rule is a fact; a circumstantial error (one-off, environment, transient) is `keep: false`.
- Scope per glossary: `<project>`, another project (validate drops it as `unknown-project:<s>` when it does not exist), or `global`.
- The extractor never judges `in-repo`: repo verification belongs to the grep pre-step and the writer.

### Rule drafting
- Scope: the drafter points to the Scope definition (see `protocol/protocol.md` Scope) instead of restating it.
- Evidence check: each draft `quote` is a user quote, `commit <sha>`, or `<path>:<line>` whose path is not a session log; a plain log-line citation is not evidence (skip `no-evidence`, non-empty `reason`).
- User-ordered edits (a `(bank: <target>)` log line with `<bank>/<target>` on disk) skip as `user-ordered` with a `reason`, no staged file.
- Every draft (skips included) carries a non-empty `decline_hint`: the nearest covering rule/protocol/skill path or the near-skip rationale. Display-only: the user confirms or edits it into the declined reason at apply.
- Decision ledger: the drafter weighs the rule-layer slice of `curate/decisions.jsonl` (the run's `decisions-rule.txt`, last 90 days) and, when a lesson matches a declined entry's root cause or repeats the same edit to the same target, still stages the draft and attaches `declined_before: {summary, src, run, date}` (no `declined` skip).
- Budget: rule budget is reported downstream by `bank check`, not enforced during drafting.

## Steps

1. `bank curate prep [--project p|--all] [--batch 3] [--latest N] [--skip-session <id>]` writes `$MEMORY_BANK/.cache/curate/<run>/` (`units.json` with run start `started` in ms and `startCommit` (bank HEAD sha, used by note vetoes), `batch-<k>.prompt.md`); run id `<yyyymmdd-hhmmss>-<project>`.
   `prep` skips every file listed in `units.json` `files` of an open run (`running` or `ready`) of the same project (a manual run's own files are not held), so manual `/curate` never re-extracts them; `--stage` (background runs) also writes `staged: true` in `units.json` and `status.json` `{state: 'running', project}`; a non-staged prep writes the same status with `manual: true`; `--json` adds a last stdout line `{run, dir, units, batches}` for the driver.
   A unit is a log plus its stub (same `session:`), or a lone stub; unit text is sliced at read time to `EXTRACT_SECTIONS` (log `Lessons`/`Failures`/`Facts`, stub `signals` only) and lines are numbered in the prompt.
2. Extractors (`curate-extractor`, spawned by name) run one per batch, in waves of at most 10 (next wave after every agent of the previous wave has returned), each writing `batch-<k>.json`.
   Task prompt: `bank=`, `repo=`, `project=`, `out=`, `units=` lines only; protocol and glossary slices come from `bank context agent extractor`.
3. `bank curate validate --run <id>` checks every batch (schema `{line, section, claim, label, scope, keep}`, label in `fact|lesson`, `keep` boolean; a candidate's `log` is the unit's log, or its stub for stub-only claims with `line` in the stub; any other `log` fails); last line `failed: 2,5` lists failing batches, respawned once, then the run stops.
   Success assigns claim ids `<log>:<line>:<k>` and writes `claims-fact.json`, `claims-lesson.json`, `drops.json`.
4. `bank curate grep --run <id>` greps each fact claim against the curated project's repo (`rg --fixed-strings` + `git log --grep`; repo path from the `knowledge/<project>/overview.md` repo pointer, falling back to the stub `cwd:` line).
   It attaches per claim the top 5 hits (`file:line: matching-line`; commit hits as sha + subject) and the match count of the most distinctive term in `claims-fact-grepped.json`; 50+ matches flag the claim `generic` without dumping matches; a claim already citing `file:line` skips grep; an unresolvable repo or missing `rg` flags it `ungrepped`.
5. `bank curate inputs --run <id>` writes the drafter's input files: `index.txt` (INDEX rows, global + project, plus one `## staged (unreviewed run <id>)` row per `new|updated` note in the writer manifest of every other open run of the project, so the writer neither duplicates nor re-extracts them), `rules.json` (`[{path, summary}]`), `skills.txt` (installed skill names), `decisions-rule.txt` and `decisions-note.txt` (decision slices of `curate/decisions.jsonl`, one per layer).
6. The writer and the drafter, one subagent each, run in parallel; after both returned, `bank curate verify --run <id>` gates the run:
   - Writer (`curate-writer`): reads all fact claims with their grep hits, `index.txt` and `decisions-note.txt`, groups claims across batches (each id in exactly one group), worth-judges, writes kept groups into `knowledge/` (`new` creates, `updated` edits in place, small diffs) and `writer/manifest.json` (entries `{target, status: new|updated|skip, claims, summary, reason?, ungrepped?}`; skip reasons `in-repo|dup-note|thin|pointer`; `summary` <= 80 chars).
   - Drafter (`curate-drafter`): reads all lesson claims, `index.txt`, `rules.json`, `skills.txt` and `decisions-rule.txt`, groups lessons by root cause, stages rule bodies under `<run>/rules/<scope>/<slug>.md` and writes `drafts.json` (entries `{target, from?, claims, summary, quote, decline_hint, declined_before?}`, or `{target, claims, skip, reason, decline_hint}`).
   - `verify` checks report and draft formats, claim id conservation (every input claim id in exactly one manifest entry and one draft; invented ids fail), false receipts by note mtime against `started` (a `new|updated` report whose note mtime is before `started` or missing; a skip whose note changed during the run), and note frontmatter (`source`, `created`, `summary` <= 80 chars), then writes `summary.txt`. It never touches git.
   On failure: respawn the failing agent once, rerun; still failing, stop.
7. Review and apply (Approval below).
   `bank curate apply --run <id> --show` prints the writer manifest (`MANIFEST` block, view-only), `SKIPPED <n>` with `decline-hint:` lines, then the numbered drafts with diffs, `src:`, `declined-before:` and `decline-hint:` lines; the orchestrator asks y/n/e per draft in batches of at most 10.
   `bank curate apply --run <id> --yes <numbers> [--decline-reasons '{"<n>": "<reason>"}'] [--veto-notes <targets>]`:
   - applies approved drafts (copies to `rules/`, sets `source`/`created`/`summary` frontmatter, deletes any `from` path);
   - records each declined draft in `curate/decisions.jsonl`; every decline needs a user-supplied reason or `apply` exits 1 (a decline hint is never stored as the reason);
   - vetoes notes: `new` -> file removed, `updated` -> restored from `startCommit`, refused when the note changed after run start (a staged run: veto = discard the staged file, the bank is untouched);
   - staged run: promotes every non-vetoed `new|updated` note from `<run>/stage/knowledge/` into `knowledge/` (see Background run);
   - writes `apply.json` `{applied, declined, vetoed}` (`refused` too for a staged run).
   All drafts declined: run with `--yes none` so `apply.json` exists.
8. `bank curate commit --run <id>` stamps `curated: <run-id> <hash12>` (stubs: `<run-id>`), records drafter and writer skips in `curate/decisions.jsonl`, runs `bank check` and prints errors as `warn:` without halting, and refuses to run when non-skip drafts exist but `apply.json` does not.
   It writes `body.txt` from the run data, never an LLM: head `curate: <project>: <n> knowledge, <n> rules, <n> logs` (counts from the writer manifest and apply.json), the manifest summary lines, the `applied:`/`declined`/`vetoed` lines from apply.json, one `<log> -> <outcomes>` line per log (`bank recent` accepts a leading `- ` and `→`), and `run: <id>`. No dedup or todo artifacts exist.
   Then it calls `bank sync --msg body.txt` and writes `committed.txt` with the sha of the commit whose body has `run: <id>`. If no such commit exists (sync exited 0 but made no commit, e.g. index.lock), it exits 1 without writing `committed.txt`, and a rerun is safe. A `bank sync` failure makes `commit` return 1.
9. `bank sync` already ran in step 8 (fetch, rebase `--autostash`, push); a push failure is one stderr line with exit 0, reported, not retried.

Completion: one `curate:` commit exists, processed logs carry `curated:`.
An interrupted run leaves its run dir in `.cache/`; rerun prep.

## Background run

`bank curate --bg [--project p] [--quiet]` runs steps 1-6 unattended and stages the result; `/curate review` (`SKILL.md`, there steps 8-9) runs steps 7-8 here on it.
Module owners: `bin/curate-bg.mjs` (entry and gate), `bin/curate-bg-run.mjs` (driver), `bin/curate-bg-agent.mjs` (headless agents), `bin/curate-runs.mjs` (status, lock, gate), `bin/curate-stale.mjs` (stale units).

- **Trigger and gate:** SessionEnd and the pi `session_shutdown` handler run `curate --bg --quiet` after `log-stub` and `sync --bg`.
  The gate (`gate()`) passes only when `claude` is on PATH, the project has at least `CURATE_AT` (5, `bin/logs.mjs`) uncurated, settled (not fresh) logs, no run is `running`, no run is unreviewed (`ready`), no run of the project failed within `FAILED_COOLDOWN_MS` (6 h, `bin/curate-runs.mjs`; refusal reason `cooldown`), and the atomic lock is taken.
  `--quiet` makes every refusal a silent exit 0; without it a manual call prints the reason and exits 1 (`unreviewed` prints "a run is waiting for review; run /curate review").
  The hook returns at once: the entry spawns itself detached with `--bg-run`, and that child runs the driver and releases the lock on every exit path.
- **Driver:** plain Node, no LLM orchestrator.
  It runs `prep --stage --batch 3 --latest 30`, then extract (a rolling pool of at most 4 extractors: a free slot takes the next batch at once), `validate`, `grep`, `inputs`, writer and drafter in parallel, `verify`, each as a `bank curate <sub>` CLI call; a failing validate or verify respawns the blamed agents once.
  Roles are `claude -p --agent curate-<role> --model haiku` children with cwd = run dir, a per-role budget and timeout, and path-scoped `--allowedTools` (Read on the bank; Edit and Write only in the run dir; no Bash) and `--tools Read,Edit,Write --disallowedTools Bash`.
  Each extractor may also Read only the transcript files named by the `transcript:` line of its own batch's stubs (`batchTranscripts()`), not the other session dirs; writer and drafter get no transcript access.
  `claude` missing, a failed agent (non-zero exit, timeout, budget) or a failed stage ends the run `failed` with `step` and `error` in `status.json`.
  The entry's detached child writes its stderr to `.cache/curate/bg.log` (append), so a crash leaves a trace.
- **Status and lock:** `<run>/status.json` is `{state: running|ready|failed, project, step?, error? (<= 300 chars), counts?: {drafts, updates, newNotes}, costUsd?, manual?, at}`; a run with `committed.txt` reads as `reviewed`.
  Effective states (`STATES`, `bin/curate-runs.mjs`): `running`, `ready`, `failed`, `expired`, `reviewed`.
  A `running` run older than `RUN_STALE_MS` (2 h, above the worst-case run time) reads as `failed` and is no longer open, but its project's 6 h failed cooldown applies (`cooldown`); a `ready` run older than `READY_EXPIRY_MS` (7 days) reads as expired and blocks nothing, so one forgotten review cannot block curate forever.
  Runs of `failed`, `expired` and `reviewed` state older than 30 days are deleted at each gate pass (`pruneRuns`).
  The gate is global across projects: project A's `running` or `ready` run blocks a bg run for project B; only the failed cooldown is per project.
  The lock is the directory `.cache/curate/bg.lock`, taken with a non-recursive `mkdir` (the second taker loses); a lock older than `LOCK_STALE_MS` (= `RUN_STALE_MS`) is reclaimed.
  A `failed` run frees its units: later runs and manual `/curate` take them again.
  SessionStart prints one notice for the newest `ready` run, or `failed` run within 7 days, of the project: "curate run <id> ready: k rule drafts, j note updates, m new notes; run /curate review" or "curate run <id> failed at <step>".
  While a run is open for the project the "Run curate now?" ask is not printed.
- **Staging:** `units.json` `staged: true` moves the note root from the bank to `<run>/stage/`: the writer writes notes to `<run>/stage/knowledge/<scope>/<slug>.md` (`noteRoot()` in `bin/curate-lib.mjs`); `verify`, `apply` and stale-unit dropping read that root; `commit` does not use `noteRoot` (it stamps logs and calls sync).
  `verify` also fails a staged note file not named by a writer manifest entry (`orphan staged note knowledge/<path>: not in writer manifest`).
  Rule drafts stay at `<run>/rules/` as before.
  Drafts and staged notes are machine-local: `.cache` is not synced, so a run is reviewable only on the machine that ran it.
- **`BANK_BG=1`:** the driver sets it for the CLI calls and agent children it spawns.
  Under it `log-stub`, `sync`, `context-guard`, `curate --bg` and the SessionStart `context` commands print nothing and exit 0 (`noopInBg` in `bin/util.mjs`), so a headless child writes no stub, syncs nothing and loads no bank context; `context agent <role>` still prints the role's slice and exits 1 on failure (the driver treats empty output or a non-zero exit as a failed step).
  The detached `--bg-run` child runs with it set and still reaches the driver (checked before the nested guard).
- **Review (`apply` on a staged run):** `--show` and `--yes` first drop stale units: a unit whose log changed since prep (hash differs or file gone) is removed from `units.json`, together with every manifest note (staged file deleted) and draft sourced from it; `--show` prints `dropped stale:`, `dropped note:`, `dropped draft:` lines; a note whose claims also come from a live unit is kept and printed `kept note <target>: partly stale`.
  `--yes` refuses with exit 1 (`units went stale since --show; rerun --show`) when a log went stale after `--show`.
  Then each non-vetoed `new|updated` note is promoted (copied into `knowledge/`), unless refused: a target that does not resolve under both roots is refused as `bad-target` (no write); `new` refused as `exists` when the bank file exists; `updated` refused as `target-changed` when the bank file is gone or differs from `startCommit` (a later commit or an uncommitted edit).
  A refused note is deleted from the stage, leaves the manifest, its units are dropped without cascade so they are not stamped `curated:`, and a later run re-stages them; `apply.json` lists them under `refused: [{target, reason}]` and only promoted notes under `applied`.
  A veto discards the staged file and nothing else; the vetoed note's logs are still stamped.
  `commit` refuses a staged run without `apply.json` (a commit before `apply` would stamp logs and lose the notes).

## Approval

Rule drafts are reviewed using `bank curate apply --run <id> --show` and applied with `bank curate apply --run <id> --yes <numbers> --decline-reasons ...`.
Declined drafts need a user-supplied reason; the drafter's `decline-hint` is a suggestion the user confirms or edits, never the stored reason.
Notes are reviewed in the same `--show` (MANIFEST block) and vetoed with `--veto-notes` before commit.
For a staged run the user only approves drafts: staged notes are promoted unless vetoed, and a veto costs nothing (nothing to remove, nothing in history).
The principle is "agent appends, human erases": a background run only appends staged drafts and notes, and only the human's `/curate review` promotes them into the bank or erases them (veto).
A lesson changing `protocol/protocol.md` gets no prompt: the user opens a framework PR.

## Reference

| Item | Value |
|---|---|
| Trigger | `bank curate --bg` (SessionEnd, pi `session_shutdown`; review with `/curate review`), or `/curate` (skill at `$BANK_FRAMEWORK/agent-skills/curate/SKILL.md`, linked into the CLI skills dir, see README), or a manual call in another CLI |
| Inputs | `$MEMORY_BANK`, `work/<project>/log/*.md` |
| Outputs | `knowledge/**`, `rules/**`, `curated:` markers, one `curate:` commit per project; a background run stages under `.cache/curate/<run>/` until review |
| Script | `$BANK_FRAMEWORK/bin/curate.mjs` via `bank curate`, `bank check` ([adapters](adapters.md#script)) |
