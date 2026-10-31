# Proposal: background curate - mechanical stages run unattended, the user only approves

- **Status:** spec edits applied in PR #195; amends [0032](../adr/0032-memory-bank.md) (curate manual, one commit per run) and [curator spec](../spec/memory/curator.md); [0037](../adr/0037-layer-membership-definitions.md) unchanged.
- **Date:** 2026-10-31
- **Source:** discussion with the user 2026-10-31; sonnet + opus critics, 5 rounds; log `2026-10-31-0018-claude-mem-vs-luna`.

## Goal
User: "/curate's mechanical stages (extract, dedup, rank, draft) run in the background on a cheap model after sessions end, so the main session pays nothing and the user only approves drafts; keeps the evidence gate and 'agent appends, human erases'."
Out of scope: capture (episodic spool, backlog item `episodic-auto-capture`).
Input is the logs and stubs that exist today.

## Problem
- A curate run costs $8.64 with the session model as orchestrator (`2026-10-28-curate-funnel.md:9`).
- No unattended trigger exists: SessionEnd runs only `log-stub` and `sync --bg` (`hooks/hooks.json:26`), so curate waits for the user to remember `/curate`.
- ADR 0037:19-24 requires a witnessed miss or a user order for a rule, so the agent cannot judge a rule on its own; a human gate stays.
- claude-mem finding: dedup, reinforcement ranking and digests are off by default there and unproven (log `2026-10-31-0018-claude-mem-vs-luna`); copying them adds cost without evidence.

## Decision
1. **Trigger: `bank curate --bg`**, started detached (like `bin/cmd/sync.mjs`) from SessionEnd in `hooks/hooks.json` and from the pi adapter (`adapters/pi/bank.ts:114`).
   - Gate: non-fresh uncurated logs >= `CURATE_AT`; the constant moved from `bin/context.mjs` to `bin/logs.mjs:9` (one owner).
   - No run is running and no run is unreviewed.
   - An unreviewed `ready` run expires after N days, so one forgotten review cannot block curate forever.
   - The gate is taken with an atomic `mkdirSync` lock in `.cache/curate/` with a stale timeout.
   - `claude` must be on PATH, else quiet no-op.
   - Manual `bank curate --bg` is refused while an unreviewed run exists.
   - Per-run batch cap via prep `--batch` / `--latest`.
2. **Driver: plain Node, no LLM orchestrator.**
   - Runs prep, validate, grep, inputs, verify as CLI calls.
   - Runs extractor, writer, drafter as `claude -p --agent <name> --model haiku --max-budget-usd X` with a wall-clock timeout; a non-zero exit writes status `failed` with `step` and `error`.
   - Enforcement is at the tool boundary: cwd = run dir, path-scoped `--allowedTools` (Read on the bank and transcript dirs; Edit/Write only in the run dir; no Bash), no write access to the bank.
   - The extractor reads transcripts with Read `offset`/`limit` instead of `sed | jq` (`agent-skills/curate/agents/curate-extractor.md:40`).
   - No post-step diff check: the allowlist is the enforcement.
   - First build task: smoke test of the permission syntax and headless `--agent` loading (passed, see Cost).
3. **Env guard `BANK_BG=1`**, set by the driver.
   - `log-stub`, `sync`, `curate --bg` and SessionStart context no-op when set.
   - Without it each headless child writes a stub, syncs and loads bank context.
4. **The bg run writes nothing into the bank outside `.cache/curate/<id>/`** (git-ignored).
   - The writer stages notes (new and updated); the drafter stages rule drafts.
   - No bank commit, no push.
5. **`/curate review`**: new mode = SKILL steps 8-9 only.
   - Rule drafts: y/n/e per draft; the agent never writes `rules/` (0037 unchanged).
   - Staged notes are promoted unless vetoed (today's `--veto-notes` meaning), so the user only approves drafts.
   - A staged updated note is refused and re-staged if the target changed since `startCommit`.
   - A new note never overwrites an existing file.
   - Stamps `curated:` on the run's logs; commits once.
   - A rejected note is never promoted: nothing to `rm`, nothing in history; "invalidate never delete" (0032:16) is untouched.
   - The principle "agent appends, human erases" stands: the bg run only appends staged drafts and notes, only the human's review promotes or erases; erasing a staged note costs nothing.
6. **Prep dedups against unreviewed runs.**
   - It excludes units listed in any unreviewed run's `units.json`.
   - It adds staged note targets to the writer's `index.txt`: no duplicate notes, no re-extraction by manual `/curate`.
   - Review of a stale run (logs changed since prep, `bin/curate-stale.mjs`) drops the stale units and every note and draft whose `reportSrc` (`curate-lib.mjs:211`) names a dropped unit; those units are re-staged by a later run.
7. **Notice** in the SessionStart context line (`bin/context.mjs:29-35` `curateNotice()`), read from the status file: "curate run <id> ready: k rule drafts, j note updates, m new notes; run /curate review" or "failed at <step>".
   Drafts are machine-local (`.cache` is not synced); accepted.
8. **Code touch list.**
   - `curate-verify.mjs` (`noteRoot(R)` at 67, 83, 116), `curate-apply.mjs`, `curate-stale.mjs`: take a run-dir staging root (`noteRoot` in `curate-lib.mjs:203`).
     `curate-commit.mjs` does not: it stamps logs and calls sync, and refuses a staged run without `apply.json`.
   - `agent-skills/curate/agents/curate-writer.md:18,33`: writes into the run dir when `stage=` is given.
   - `apply` gains a promote step; veto of a staged updated note = discard the staged file.
9. **Spec/ADR amendments (applied in PR #195).**
   - ADR 0032:16-18: curate manual, one commit per run -> bg stages, review commits once; add "amended by this proposal" to its Status.
   - `docs/spec/memory/curator.md` (Behaviour, Background run, Approval).
   - ADR 0037: unchanged.

## Cost
All haiku, zero orchestrator tokens.
The main session pays only for review rendering and y/n: "pays nothing" reads "pays only for review".
Smoke (live, real data): ready; 13 units, 5 batches, 526 s wall; 0 drafts, 3 updates, 14 new; bank untouched outside `.cache` (stub count and log count unchanged); notice line and prep dedup verified.
The smoke found that agent cost was never persisted; fixed: `runBg` sums each `runAgent` `costUsd` into `status.json` `costUsd`.
The writer left 10 staged notes out of its manifest (near-duplicates of listed notes, never promoted); `verify` now flags them as `orphan staged note`.
The interactive review step was not run in the smoke (it would commit to the real bank).

## Rejected
- **launchd / schedule:** extra setup; the gated hook already batches.
- **Notes written in place, unapproved:** un-erasable once any sync commits them, breaks 0032:16, duplicates on re-extract.
- **Commit in the bg run:** pushes unreviewed notes.
- **Content-hash skip:** logs already carry `curated:` hash (`curate-commit.mjs:138-144`).
- **Post-step git porcelain revert:** reverts user work and races `sync` `add -A`.
- **claude-mem reinforcement ranking, weekly digests, owner-goals:** unproven there (alpha=0 default); backlog items.
- **Bash for the extractor:** breaks path scoping.

## Dissent / UNVERIFIED
- `claude -p` hook env and auth when started from a SessionEnd hook: the smoke ran the driver from a shell, not from a hook.
- Headless `--agent` and path-scoped `--allowedTools` syntax: verified by the smoke (`//abs` form).
- Hook ordering within SessionEnd: hooks run in parallel; the non-fresh gate and cooldown cover a stub not yet written.
- Live cost per run (haiku): one smoke run only; cost is recorded per run in `status.json` `costUsd`.

## Consequences
- Curate cost leaves the main session; the user sees a one-line notice and one review step.
- A new run state (`running`, `ready`, `failed` with `step`, `expired`, `reviewed`) and a lock live in `.cache/curate/`.
- Drafts exist on one machine only until reviewed.
- Next step after approval: spec edits, then plan; first task is the smoke test in Decision 2.

## Added during implementation
Not in the proposal as approved; added in the plan after it.
- **Failed cooldown:** a project's run that failed within `FAILED_COOLDOWN_MS` (6 h) blocks a new bg run (gate reason `cooldown`), so a persistent failure does not respawn agents every session end.
- **`bgCovers`:** the SessionStart nudge drops its "Run curate now?" ask while a run is open for the project.
- **Respawn and blame routing:** a failing `validate` re-asks the failing extractors once; a failing `verify` re-asks the blamed role(s) once (`blame()` splits error lines between writer and drafter).
- **`costUsd`:** the driver sums agent cost into `status.json` (found missing by the smoke).
- **Other:** per-extractor transcript Read allowlist, `--tools Read,Edit,Write --disallowedTools Bash`, `bg.log`, pruning of runs older than 30 days, `prep --json`, `orphan staged note` check in verify.
