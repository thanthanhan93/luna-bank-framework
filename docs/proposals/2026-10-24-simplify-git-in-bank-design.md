# Simplify git in the bank

Status: direction agreed with user 2026-10-24; proposal + spec edits pending.

## Goal
Git in the bank is storage and snapshot only.
The current curate git layer is strict without value: baseline, hashes, `--only` commits, halt/warn split by run path.
It caused backlog items `curate-stage-commit-robust` and `bank-commit-ad-path`.

## Decisions
- One git writer: `bank sync [--msg <file>]` = `git add -A` (hold back possible-secret files), commit, fetch, rebase, push.
- Called at SessionEnd (hook, default message `bank: <project> <date>`) and at the end of /curate (message = curate body).
- Push fails or offline: print one line, exit 0; the next sync pushes. `index.lock` or rebase conflict: skip; a later sync picks the changes up.
- `curate commit` shrinks to: stamp `curated:` on processed logs, write `body.txt` (same body as today: summary lines, `<log> -> <outcomes>`, rule decisions, `run:`), call `bank sync --msg`.
  Stamp stays at run end: an earlier stamp loses lessons if the run stops before the rule prompt.
- `bank check` errors do not block the commit; print them for the user to fix.
- Drop: `baseline.txt`, `baseline-hash.json`, `staged.json` and the `changed after stage` check, `git commit --only`, halt/warn split by run path, the `work/`-only snapshot in sync (`bin/bank.mjs:980-995`), `curate restore`.
- Keep false-receipt check, without git: prep records run start time in `units.json`; `new|updated|invalidated` report with note mtime < start, or `dup|already-in-bank` with mtime >= start, is a false receipt.
- Keep git reads: `bank recent` (`git log`), drafter dedupe (`git log --grep='^curate:'`).
- Protocol: replace `protocol/protocol.md:48` ban with "A session never runs git in the bank; the SessionEnd hook and /curate snapshot it; `bank sync` pushes."
- Optional: rename `curate stage` to `curate verify` (it no longer touches git).

## Touch points
- `bin/curate.mjs`: `changes()`, `stage()`, `commit()`, restore (`:186-330`).
- `bin/bank.mjs`: sync (`:975-1070`), SessionEnd hook path (log-stub), usage string.
- `agent-skills/curate/SKILL.md` steps 5-8.
- Spec: `docs/spec/memory/curator.md` (Behaviour, Steps, Restore), `README.md` (who writes what), `adapters.md` (sync), `docs/map.md:36-39`; opencode adapter SessionEnd equivalent.
- Tests: `bin/curate.test.mjs`, sync tests.

## Closes
`bank-commit-ad-path`; most of `curate-stage-commit-robust` (check its remaining Todo first).
