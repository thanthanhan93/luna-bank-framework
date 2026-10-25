# Drop dead code

- **Status:** accepted 2026-10-25
- **Date:** 2026-10-25
- **Source:** user decisions 2026-10-25; code scan of `bin/recent.mjs`, `bin/backlog.mjs`, `bin/bank.mjs`; git history of `logs: snapshot` and `backlog clean`

## Problem

Three features have no live caller or producer and add code, tests, and docs that the agent reader must parse.
Each one is kept alive only by its own tests and documentation.

1. **`bank recent` snapshot branch**: `bin/recent.mjs:13-35` scans git log for `logs: snapshot` commits and merges them with on-disk logs.
No producer exists since the last `logs: snapshot` commit on 2026-10-23.
No code deletes logs now, so the branch never adds entries that are not already on disk.
2. **Backlog `prio` field**: `prio:` is written by `--prio`, parsed, and used as a sort key (ADR 0034 `:20,35,36`).
No rule says when to set it.
All 10 non-default values were assigned by a model, not by a user or a rule.
3. **`backlog clean` verb**: `bin/backlog.mjs` and `bin/bank.mjs` expose `clean [--apply]`, which uses `gh pr list` to find merged branches.
No caller exists since commit `0303673` (`docs/proposals/2026-10-24-curate-role-split.md:75`).
`release` on a missing worktree is a guess, and stale claims already show as `[taken: <branch>]` at SessionStart.

## Options Considered

Problem 1 (snapshot branch):

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| 1A keep | Leave `logs: snapshot` scan | No change | Dead branch, extra tests |
| 1B drop (chosen) | Remove snapshot scan and `[snapshot sha]` entries | Less code | Old deleted logs not listed by `recent` |

Problem 2 (backlog `prio`):

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| 2A drop (chosen) | Remove `--prio`, `prio:` write and parse; sort taken then id | Simpler sort and format | Old `prio:` lines ignored |
| 2B keep and define rule | Write a rule for when to set `prio` | Keeps a feature | Needs a rule nobody asked for |

Problem 3 (`backlog clean`):

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| 3A drop (chosen) | Remove `clean`, `--apply`, `gh pr list` use, tests | Removes unused verb and remote dependency | Manual stale-claim cleanup via `release` |
| 3B keep | Keep `clean` for manual use | No change | Unused verb with a remote call |

## Decisions

### 1. Drop the snapshot branch in `bank recent`

- Remove the `logs: snapshot` git-log scan, the `snap` map, the `onDisk` dedupe, and `[snapshot sha]` entries.
- The 212 old deleted logs stay reachable via `git -C ~/bank show`, not via `recent`.
- The recall chain drops the deleted-log step (`protocol/protocol.md:26`); manual recovery lives in `docs/spec/memory/README.md` (git history).
- User decision: "1. đồng ý" (2026-10-25).

### 2. Drop backlog `prio` entirely

- No `--prio` flag.
- No `prio:` written.
- Not parsed.
- Sort becomes taken first, then id.
- Old `prio:` lines in items are ignored.
- No migration.
- User decision: "2. 2A" (2026-10-25).

### 3. Drop `backlog clean`

- Delete the verb, its `--apply` flag, the `gh pr list` use, and its tests.
- `done` and `release` (including `--force`) stay for direct use.
- `gh` stays for `git-guard` (`gh pr view`).
- User decision: "1 y" (confirming 3A, 2026-10-25).

## Changes

- Code: `bin/recent.mjs`, `bin/backlog.mjs`, `bin/bank.mjs` (USAGE, verb whitelist).
- Tests: `bin/recent.test.mjs`, `bin/backlog.test.mjs`, `bin/stub-quality.test.mjs:108`.
- Protocol and docs: `protocol/protocol.md:26,47`, `protocol/backlog.md:8`, `README.md:20`, `docs/map.md:38,90,106`, `docs/spec/memory/README.md:26,97,119,128,155`, `docs/spec/memory/adapters.md:12`.
- ADR 0034 (`:20,35,36`, prio field and sort) amended by this proposal.
- ADR 0033 (`:18`, curate writes `logs: snapshot`) amended by this proposal: no writer and now no reader.

## Out of Scope

- `docs/spec/memory/README.md:112` manual git recovery: still valid, kept.
- Historical `docs/reports/*`: records, not edited.
- Generated `docs/overview/*`: regenerated separately.
- `protocol/protocol.md:37` backlog-on-decision gap: deferred to /curate.
- Re-prompt rule edit: deferred to /curate ("để sau trong curator").

## Pending Spec and Code Edits

- Code edits per Changes section.
- Spec edits: `docs/spec/memory/README.md` and `docs/spec/memory/adapters.md` per Changes section.
- ADR Status lines: 0033 and 0034 (see Changes).
- Spec edits wait for review before merge, per discussion-mode rule.
