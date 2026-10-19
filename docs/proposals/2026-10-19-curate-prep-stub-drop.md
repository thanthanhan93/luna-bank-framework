# Proposal: curate prep drops no-signal stubs, prints no transcript lines

- **Status:** accepted 2026-10-19; implemented.
- **Date:** 2026-10-19
- **Source:** discussion with the user 2026-10-19.
- **Amends:** `docs/proposals/2026-10-18-curate-prep-all.md` decision 3 (output lines, drop paths).

## Problem
User: "bank curate prep vẫn in ra list transcript. phải bug k" 2026-10-19.
PR #51 (`e351d35`) hid the transcript path and size, but prep still prints `transcript <stub.md>` for every stub of a session that left no log (`bin/bank.mjs:174,187`).
The prefix reads as "go read the transcript", although the skill says read only the stub (`agent-skills/curate/SKILL.md:41`).
On 2026-10-19 `curate prep --dry` printed 13 `transcript` lines; 11 had no signals, so the curator opened each stub only to record `dropped:no-log`.
12 stubs written before PR #51 still say "Curator: read the transcript (fallback)" in their body.
Pre-existing bug: a stub whose transcript is gone is dropped at `bin/bank.mjs:188-203` without checking its signals, so its signals are lost.

## Decisions
1. Signals first: any no-log stub with a `signals:` section prints `signals <file>: <inlined signals>` (same form as `bin/bank.mjs:161`), whatever the transcript or `cwd:` state.
   This fixes the lost-signals bug.
2. A no-log stub without signals that passed the liveness checks (`bin/bank.mjs:150,169,183,189`; unchanged) is removed by prep with `git rm` after the snapshot commit, committed as `logs: drop no-log` with the file names in the body.
   This replaces both `drop ... no-transcript` paths: the local-cwd `git rm` and the missing-cwd `drop` line (option C' extended, over C "prep prints `drop <file> no-log`, curator records it in the ledger").
   Reason: the curator never reads transcripts now, so whether the transcript or cwd exists matters only for liveness; a no-signal stub carries no candidate.
3. If `git rm` or its commit fails, prep prints `drop <file> no-log` for those files so the curator records them; nothing is lost because the snapshot commit holds them.
4. The curator sees only `read` and `signals` lines.
   `SKILL.md` drops the `transcript` and `drop` bullets except the `drop <file> no-log` fallback of decision 3.
   The summary line keeps `N dropped`.
5. Remove `--enable-transcript` (parse, usage strings, `withTranscript` parameter, test `bin/bank.test.mjs:836`, sentence in `docs/spec/memory/curator.md:26`).
   User: "bỏ" 2026-10-19.
   No caller uses it; the stub keeps `transcript: <path>` for a human, and a future transcript read would need its own design.

## Critic review
Sonnet: C' (reject C: N ledger lines, N deletions and noisier `curate:` bodies that step 5 re-reads).
Its fix for the git failure path (gate `git rm` on `snapshotSha !== 'none'`) was rejected: `snapshotSha` is also `'none'` when nothing changed (`bin/bank.mjs:216,234`), so stubs would never drop on a second run.
Opus: C' with three conditions (signals first, keep liveness gates before the drop, print `drop` lines on `git rm` failure) and the extension of decision 2; found the lost-signals bug.
Disagreement kept: sonnet said C exposes the legacy "read the transcript" text; opus said neither option reads the stub body. Opus is right: C prints a `drop` line and the curator opens no file.

## Would change it
- The user wants every no-log session counted in the `curate:` ledger (pattern "agent forgot to write a log"): switch to C.
- A stub from another machine (missing `cwd:`) needs a human look: keep the missing-cwd `drop` line.
- A cheaper transcript read appears (e.g. a script extracting a summary): design a new flag for it.

## Edits
- `bin/bank.mjs` `curatePrepProject` and the `curate` CLI block.
- `bin/bank.test.mjs`: curate prep tests (~790-840): signals-first with gone transcript, no-signal stub removed and committed as `logs: drop no-log`, live stub kept, `--dry` changes nothing, flag removed.
- `agent-skills/curate/SKILL.md:40-44`.
- `docs/spec/memory/curator.md:18-27`, `docs/spec/memory/README.md:129`, `docs/spec/memory/adapters.md:18`.
- `docs/proposals/2026-10-18-curate-prep-all.md`: Status gets "amended by 2026-10-19-curate-prep-stub-drop".
