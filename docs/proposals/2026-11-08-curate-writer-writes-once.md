# Proposal: curate writer writes once

- Date: 2026-11-08
- Item: curate-writer-writes-once
- Artifact: `agent-skills/user-invoked/curate/agents/curate-writer.md`
- Evidence: run `~/bank/.cache/curate/20261107-201258-luna-bank-framework`, writer transcript `agent-a38c6ad7f0154c2a8.jsonl` of session `1069c125-22a2-4ddb-8ceb-5cd166d991f1`.

## Problem

User, 2026-11-08: "trong các curate session writer chạy rất chậm, tìm lý do".
Slowness is output tokens, not context.
- Writer (haiku, no effort set) ran 19.5 min, 39 calls, $1.69, 264k output tokens. Visible text and tool input are only ~10k tokens.
- Context is healthy: max 87k, cache hit 97%, 0 rewrites, 0 errors.
- 31 Write calls produced 5 final notes: `pull-main-guard-retired.md` 8x, `pr272-path-less-fix-removed.md` 8x, `pi-child-session-start-reason.md` 3x, `archify-dataflow-limits.md` 3x, `claude-code-exitplanmode-disabled.md` 2x.
- It wrote notes, `rm`'d four of them after matching a past `thin` skip in `decisions=`, then re-wrote some. Step 2 (`curate-writer.md:26-34`) judges, but nothing records the judgement before Step 3 (`:35`) writes, so judging happens after Write.
- It rewrote `source:` repeatedly: the log path is forbidden (`:35`), so it hunted for another source. It fixed a summary over 80 chars only at the end.
- Calls 6-39 re-investigated facts: `gh api graphql` introspection, a `git worktree add` probe, repo-wide greps over bank, `docs/`, `rules/`, reading `docs/wayfinder/...` and `docs/overview/10-guard-engine.html`. Step 1 (`:25`) asks only for each claim's source log line, and Step 2 for the `grep` hits already in `facts=`. `## Limits` (`:48-50`) lists what to write and never forbids probing.
- Run output: 27 claims, manifest of 20 entries (6 `new`, 14 `skip`).

## Change

Edit `curate-writer.md` only.
1. Step 2 ends: write the per-group keep/skip decision into the `out=` manifest draft (full schema of Step 4, every claim id in one entry) before any note Write. Step 3 writes only `new`/`updated` entries.
2. Step 3: each note file is written once and never `rm`'d. Check `summary` is at most 80 chars and `source` is a non-log value before the Write. A claim with no non-log source is judged `thin` in Step 2.
3. Limits: evidence comes only from `grep.hits` in `facts=` and the claim's source log line. No `gh`, `git` or repo-wide grep probes. A claim needing more evidence is judged `thin`.

## Smoke test

Live, per bank rule `live-smoke-before-merge`. Sandbox bank, real notes untouched.
1. Build the sandbox: `export MEMORY_BANK=$(mktemp -d)`; copy `~/bank/work/luna-bank-framework/log/` and the `knowledge/` tree as it stood before the run (bank git checkout of the commit before 2026-11-07 20:12, exported with `git archive`; `committed.txt` in the run dir lists what the run added).
2. Copy `claims-fact-grepped.json`, `index.txt`, `decisions-note.txt` from the run dir to a scratch dir `$S`.
3. Spawn the new writer (worktree copy of `curate-writer.md`, haiku) with `bank=$MEMORY_BANK`, `repo=<this worktree>`, `project=luna-bank-framework`, `facts=$S/claims-fact-grepped.json`, `index=$S/index.txt`, `decisions=$S/decisions-note.txt`, `out=$S/manifest.json`.
4. Measure the transcript with `node tools/session-analysis/session-analysis.mjs <transcript.jsonl>`.

Pass, all checked by script on the transcript and sandbox:
- Each target file has exactly one Write call.
- Zero `rm` calls.
- Zero Bash calls running `gh` or `git`, or a grep outside the log dir.
- Every claim id of `facts=` is in exactly one manifest entry (27 ids).
- All summaries at most 80 chars; no `source:` equals a log path.
- Output tokens below 264k and wall time below 19.5 min.

Then diff the new manifest against `~/bank/.cache/curate/20261107-201258-luna-bank-framework/writer/manifest.json` (6 `new`, 14 `skip`): list targets whose status or `reason` differ and say why. A different split is not a fail; a skip reason with no matching evidence is.
Classify any fail (definition, check, infra, flaky) before editing again.

## Rejected

- **Switch to sonnet:** not tested; the cause is process (judge after Write, probing), not capability.
- **Set an effort level:** same; it does not stop rewrites or probes.
- **Split into judge agent + writer agent:** larger change; defer to a backlog item.
- **Script the write step:** defer; first see whether the text edit is enough.

## Out of scope

- Extractor, drafter and `/curate` SKILL.md.
- The `ungrepped` and `skipped_before` manifest fields.
- Fixing the zsh `for spec in "..."` word-split slip (call 6).
