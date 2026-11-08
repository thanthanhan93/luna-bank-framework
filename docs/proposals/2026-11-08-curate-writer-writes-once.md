# Proposal: curate writer writes once

- Date: 2026-11-08
- Item: curate-writer-writes-once
- Artifact: `agent-skills/user-invoked/curate/agents/curate-writer.md`
- Evidence: run `~/bank/.cache/curate/20261107-201258-luna-bank-framework`, writer transcript `agent-a38c6ad7f0154c2a8.jsonl` of session `1069c125-22a2-4ddb-8ceb-5cd166d991f1`.

## Problem

User, 2026-11-08: "trong các curate session writer chạy rất chậm, tìm lý do".
Slowness is output tokens, not context.
- Writer (haiku, no effort set) ran 19.5 min, 39 model turns, 68 tool calls, $1.69, 264k output tokens.
- About 254k of the 264k are hidden reasoning (thinking blocks are empty in the transcript); visible text and tool input are about 10k.
- Context is healthy: max 87k, cache hit 97%, 0 rewrites, 0 errors.
- 28 Write calls: 27 note Writes plus 1 manifest. The run's notes: `pull-main-guard-retired.md` 8x, `pr272-path-less-fix-removed.md` 8x, `pi-child-session-start-reason.md` 3x, `archify-dataflow-limits.md` 3x, `git-worktree-add-refuses-checked-out-branch.md` 2x, `claude-code-exitplanmode-disabled.md` 2x, `github-issue-graphql-fields.md` 1x.
- Final manifest: 20 entries, 6 `new` (`pi-child-session-start-reason`, `pr272-path-less-fix-removed`, `pull-main-guard-retired`, `archify-dataflow-limits`, `git-worktree-add-refuses-checked-out-branch`, `github-issue-graphql-fields`), 14 `skip`. `claude-code-exitplanmode-disabled` ended as `skip`.
- 4 `rm` calls (tool calls 32, 38, 41, 46) on 3 files: `pull-main-guard-retired`, `archify-dataflow-limits`, `claude-code-exitplanmode-disabled`. Only exitplan has a past `thin` line in `decisions=` (2026-11-05). The reason for the other deletions is unverified.
- Step 2 (`curate-writer.md:26-34`) judges, but nothing records the judgement before Step 3 (`:35`) writes, so judging happens after Write.
- It rewrote `source:` repeatedly: the log path is forbidden (`:35`), so it hunted for another source. It fixed a summary over 80 chars only at the end.
- Calls 6-68 re-investigated facts: a `gh api graphql` introspection probe (call 16), repo-wide greps over bank, `docs/`, `rules/`, reading `docs/wayfinder/...` and `docs/overview/10-guard-engine.html`. Step 1 (`:25`) asks only for each claim's source log line, and Step 2 for the `grep` hits already in `facts=`. `## Limits` (`:48-50`) lists what to write and never forbids probing.

## Options

Judged by the smoke below. Recommendation: the smallest option that meets the pass criteria (A before B before C when tied).

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| A | Edit `curate-writer.md`, keep haiku | Fixes process | May not cut hidden reasoning |
| B | Raise model to sonnet, prompt unchanged | Stronger judgement | Higher cost per token |
| C | A plus B | Both levers | Largest change |

Option A edits `curate-writer.md` only:
1. Step 2 ends: write the per-group keep/skip decision into the `out=` manifest draft (full schema of Step 4, every claim id in one entry) before any note Write. Step 3 writes only `new`/`updated` entries.
2. Step 3: each note target is written once and never `rm`'d. Check `summary` is at most 80 chars and `source` is not a log path before the Write.
3. Limits: evidence comes only from `grep.hits` in `facts=` and the claim's source log line. No `gh`, `git` or repo-wide grep probes. A claim needing more evidence is judged `thin`.

Option B changes the `model:` frontmatter of `curate-writer.md` to sonnet.
Option C does both.

## Smoke test

Live, per bank rule `live-smoke-before-merge`. Four arms on the same inputs: baseline (current main-checkout file, haiku), A, B, C.
1. Scratch bank per arm: `D=$(mktemp -d /tmp/writer-smoke-<arm>.XXXXXX)`; `git -C ~/bank archive 18ae83e8 knowledge work/luna-bank-framework/log | tar -x -C $D`. `18ae83e8` is `fedd59d^` (the run's `committed.txt` holds `fedd59d`). Set `bank=$D`, `MEMORY_BANK=$D`.
2. Copy `claims-fact-grepped.json`, `index.txt`, `decisions-note.txt` from the run dir to a scratch dir `$S`.
3. Agent: the registered `curate-writer` loads from the main checkout via the `~/.claude` symlink, so it cannot run the worktree file. Spawn a general-purpose agent whose prompt is the body of the file under test (worktree file for A and C, main-checkout file for baseline and B; model sonnet for B and C, haiku otherwise).
4. Task prompt as production (`agent-skills/user-invoked/curate/SKILL.md` step 6): paste the output of `node /Users/than.an/workspace/luna-bank-framework/bin/bank.mjs context agent writer`, then the lines `bank=$D`, `repo=<this worktree>`, `project=luna-bank-framework`, `facts=$S/claims-fact-grepped.json`, `index=$S/index.txt`, `decisions=$S/decisions-note.txt`, `out=$S/manifest-<arm>.json`.
5. Measure per arm from the transcript: wall time (first to last timestamp), output tokens (`tools/session-analysis/session-analysis.mjs` or transcript `usage`), Write+Edit count per note target (manifest excluded), `rm` count, Bash count running `gh` or `git`.
6. Real bank untouched: `git -C ~/bank status --porcelain` identical before and after.

Pass, per arm, checked by script:
- Each note target has exactly one Write or Edit.
- Zero `rm` calls.
- Zero `gh` or `git` probes.
- Every claim id of `facts=` is in exactly one manifest entry (27 ids).
- All summaries at most 80 chars.
- Output tokens at most 50% of the baseline arm's output tokens in this smoke (not the old 264k).

Compare each arm's kept/skip split to the old manifest (`~/bank/.cache/curate/20261107-201258-luna-bank-framework/writer/manifest.json`: 6 `new`, 14 `skip`) and name the differing targets. A different split is not a fail; a skip reason with no matching evidence is.
Classify any fail (definition, check, infra, flaky) before editing again.

## Rejected

- **Split into judge agent + writer agent:** larger change; defer to a backlog item.
- **Script the write step:** defer; first see whether the text edit is enough.

## Out of scope

- Extractor, drafter and `/curate` SKILL.md.
- The `ungrepped` and `skipped_before` manifest fields.
- Changing the meaning of `thin` (e.g. "no non-log source means thin").
- Effort level: untested. Most output tokens are hidden reasoning, which an effort setting limits directly, so it is a candidate for a later item; model (option B) is the tested lever.
- Fixing the zsh `for spec in "..."` word-split slip (tool call 4).
