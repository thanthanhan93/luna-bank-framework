# Simplify git in the bank

Status: decisions settled with user 2026-10-24; implemented on branch `simplify-git-1024` (code, spec, skill, protocol).
Backlog: `simplify-git-in-bank`. Work doc: `bank:work/luna-bank-framework/docs/2026-10-24-simplify-git-in-bank-design.md`.
Goal (user, 2026-10-24): "mục dích git là lưu trữ và snapshot"; the current git layer is "quá chặt, nhưng ko có value".

## Today

Two git writers, each with its own selection logic:
- `curate commit` (`bin/curate.mjs:232-305`): baseline (`baseline.txt`, `baseline-hash.json`) to tell run changes from foreign ones, `staged.json` hashes with a `changed after stage` halt, `git commit --only -- <paths>`, `bank check` errors split into halt (run paths) and warn (others), reset on failure.
- `bank sync` (`bin/bank.mjs:946-1070`): snapshot of dirty `work/` only (`bank: snapshot <date>`, `--only`), then fetch, rebase `--autostash`, push.
- `curate restore` (`bin/curate.mjs:310-335`): recovers logs deleted by old curate runs; a one-off migration.
- `protocol/protocol.md:48`: a session never commits in the bank.

Cost: about 23 of 107 curate commits since 10-10 touched stage/commit/baseline/hash; open items `curate-stage-commit-robust` and `bank-commit-ad-path` live in this layer.
The selective `--only` commit is what makes the AD path (staged-then-deleted file) fail every rerun.
Since 10-17 about half the bank commits are `snapshot`, `drop no-log` or reverts.

## Decisions

D1. One git writer: `bank sync [--msg <file>]`.
- `git add -A` over the whole bank; a file with a possible secret is held back (unstaged) and named, as sync does today.
- Commit when anything is staged: message from `--msg`, else `bank: <project> <YYYY-MM-DD>`.
- Fetch, rebase `--autostash`, push, as today.
- Never fails the caller: push failure, offline, `index.lock` or rebase conflict prints one line and exits 0; the next sync picks the changes up.

D2. Callers.
- SessionEnd hook (`hooks/hooks.json`): after `log-stub`, run `bank sync`.
- End of /curate: `curate commit` calls `bank sync --msg <run>/body.txt`.
- The user, any time.

D3. `curate commit` shrinks to:
1. Stamp `curated: <run-id>` on processed logs and stubs (stays at run end: an earlier stamp loses lessons if the run stops before the rule prompt).
2. Run `bank check`; print errors, never halt on them.
3. Write `body.txt` from run JSON as today: summary lines, `<log> -> <outcomes>`, rule decisions, `run: <id>`.
4. `bank sync --msg body.txt`; write `committed.txt` with the sha of the commit whose body has `run: <id>`.

D4. Drop: `baseline.txt`, `baseline-hash.json`, `changes()`, `staged.json` and the `changed after stage` check, `git commit --only`, halt/warn split by run path, reset-on-failure, the `work/`-only snapshot path in sync, `curate restore` (code, tests, spec section).

D5. False-receipt check stays, without git.
- Prep writes run start time `started` (ms) into `units.json`.
- `stage` flags a report `new|updated|invalidated` whose note mtime < `started`, and a report `dup|already-in-bank` whose named note mtime >= `started`.
- Accepted gap: a session editing the same note during the run hides a false `dup`.

D6. Git reads stay: `bank recent` (`git log`), drafter dedupe over the last 20 `curate:` bodies.

D7. Protocol: replace `protocol/protocol.md:48` with "A session never runs git in the bank; the SessionEnd hook and /curate snapshot it; `bank sync` pushes."

D8. Rename `curate stage` to `curate verify`: it applies todos and checks receipts, no git index involved (user 2026-10-24).

D9. opencode does not sync: it has no session end (`bin/bank.mjs:727`) and a sync per turn end is too many commits; the next Claude Code session end or /curate snapshots its changes (user 2026-10-24).

## Consequences

- A `curate:` commit may carry notes written by other sessions; git history, not commit purity, is the safety net (revert).
- A pre-existing `bank check` error no longer blocks curate; it is printed every run until fixed.
- More commits: one per session end with changes (about 20 a day at current pace).
- SessionEnd gets network work; run sync detached (spawn, unref) so the hook returns at once.
- Closes `bank-commit-ad-path` (no `--only`); `curate-stage-commit-robust` Todo is all done except merging PR 106, which has merged: close it.

## Touch points

| File | Change |
|---|---|
| `bin/bank.mjs` | `syncBank`: whole-bank add, `--msg`, never non-zero on network/lock; usage string; drop restore dispatch |
| `bin/curate.mjs` | prep `started`; `stage` renamed `verify`, receipt by mtime; `commit` per D3; delete `changes`, `restore` |
| `hooks/hooks.json` | SessionEnd adds detached `bank sync` |
| `agent-skills/curate/SKILL.md` | steps 5-8, `stage` -> `verify` |
| `protocol/protocol.md` | line 48 per D7 |
| `docs/spec/memory/curator.md` | Behaviour (commit, halt), Steps 1, 5, 7, 8, Restore section |
| `docs/spec/memory/README.md` | who-writes-what: script and session rows |
| `docs/spec/memory/adapters.md` | `sync` row |
| `docs/map.md` | run-dir file list, curate line |
| tests | `bin/curate.test.mjs` (drop baseline/staged/restore tests, add mtime receipt), `bin/bank.test.mjs` (sync whole bank, `--msg`, offline exit 0) |
