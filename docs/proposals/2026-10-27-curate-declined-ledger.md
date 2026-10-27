# Curate declined ledger: remember lessons the user declined

Status: approved and amended 2026-10-27; implemented on branch curate-declined-ledger-1027.
Date: 2026-10-27.
Backlog: `curate-declined-ledger-remember-user-declined-lessons-in-rul`.
Scope: lessons (rule drafts) only; knowledge claims have no user y/n step.

## Problem

User, 2026-10-27: lessons get created and the user declines them; the agent does not remember declined lessons, so when it meets them again it treats them as new; every curate run keeps its data in a tmp folder, and the user does not want the whole run in the bank (junk).

Today:
- `bank curate apply` marks an unchosen draft `outcome: 'declined'` in `<run>/apply.json` (`bin/curate-apply.mjs:107`).
- The only durable trace is path-only lines in the `curate:` commit body (`bin/curate-lib.mjs:154`, `bin/curate-commit.mjs:111`): no summary, no root cause.
- The run dir `$MEMORY_BANK/.cache/curate/<run>/` is gitignored (`bin/curate-prep.mjs:35-37`) and local to one machine.
- Source logs get a `curated:` stamp, so the same log is not re-extracted; the lesson returns from new logs that show the same behaviour.
- Dedup and drafter compare only against `rules/` (`agent-skills/curate/agents/curate-dedup.md:53`, `agent-skills/curate/agents/curate-drafter.md:18,36`), so a declined lesson looks new.
- ADR 0033 Decision 3 (`docs/adr/0033-curate-trace-and-signals.md:21`: curator reads the last 20 `curate:` commit bodies) was never built.

## Decision

| Item | Decision |
|---|---|
| Location | `rules/declined.jsonl`: one bank-wide file at the root of `rules/` |
| Writer | `bin/curate-apply.mjs`, once per draft with outcome `declined` |
| Line | `{"target","kind":"new\|edit","summary","src","run","date"}` from `drafts.json` |
| Reader | `curate-drafter` step 2, when drafting an evidence-backed lesson (after `user-ordered` and `no-evidence` skip checks) |
| Match test | Same root cause, or an edit (`kind: edit`) to the same target with the same change; same topic alone is not a match |
| Match output | Normal draft with staged file plus `declined_before: {summary, src, run, date}` copied from the matching ledger line; never skipped by the drafter |
| Semantics | Matched drafts go to the user with a `Declined before <date> (run <run>): <summary>. Earlier source: <src>` tag; the agent decides `Recommend` (y, n or e) from the quote and diff, like any draft; the user may still approve `y` |
| Skips & batching | `DRAFT_SKIPS = ['no-evidence', 'user-ordered']`, each requiring a non-empty `reason` (`user-ordered` only when `<bank>/<target>` exists on disk); `apply --show` and step 8 render a view-only `SKIPPED` section before asking drafts in batches of at most 10 |
| Reopen | Delete the ledger line, or the user orders the rule in a session |
| Session | Never reads the ledger; not loaded at session start |

Why `rules/`: the ledger is lesson memory, the layer the user named; `work/` is disposable session state.
Why the root of `rules/` and `.jsonl`: the loader reads only `rules/<scope>/*.md` (`bin/context.mjs:13`); scopes come from `dirs()` (`bin/check.mjs:24`); `mds`/`mdsDeep` (`bin/paths.mjs:21,26`) and `bin/serve.mjs:55` take only `.md`; so the file costs no context and escapes rule format checks.
Why bank-wide: most declined drafts target `rules/global/` (7 of 9 in bank commit `975fb14`), so a per-project file would miss them.
Why the drafter tags and does not skip: a dedup target outside `rules/<scope>/` fails `bin/curate-verify.mjs:187-194`; the user chose to see every recurrence with its date and source (see Dissent).
Why `kind: edit`: declined EDIT drafts recur too (`critic-one-agent-per-artifact`, `load-at-use` approved 2026-10-26, edit drafts declined 2026-10-27).
Persistence: `bank sync` runs `git add -A` (`bin/sync.mjs:68`), so the ledger lands in the `curate:` commit with no commit-code change.

### Dissent (2026-10-27 amendment)

Recommendation 1B: the drafter drops ledger matches as a skip, and `apply --show` prints them in a `SKIPPED` block.
User choice 1C: a ledger match is drafted and tagged with `declined_before` instead of skipped.
Dissent: a declined lesson can return to the user prompt on every recurrence; the user decides y/n each time, with date and source shown.
Risk accepted by the user: repeated prompts for lessons already declined; the user carries this out without relitigating.
The user also ruled that the agent, not a fixed default, decides the recommendation for a declined-before draft (no default `Recommend: n`).
Also chosen, 2A: a view-only `SKIPPED` section before the draft prompts, draft questions in batches of at most 10, `SKIPPED` never truncated.
Also chosen: a `user-ordered` skip requires `(bank: <target>)` on an existing file; a missing file is a user-ordered delete, not a skip.

### Changes

1. `bin/curate-apply.mjs`: append one ledger line per `declined` outcome; test covers new and edit drafts.
2. `bin/curate-lib.mjs:11`: `DRAFT_SKIPS = ['no-evidence', 'user-ordered']`, each skip with a non-empty `reason`; `apply --show` prints the view-only `SKIPPED` block; step 8 asks drafts in batches of at most 10; test covers verify accepting a skip `reason` and a `declined_before` tag.
3. `agent-skills/curate/agents/curate-drafter.md:30-32`: read `<bank>/rules/declined.jsonl` (missing = empty); on a match, stage the draft with `declined_before: {summary, src, run, date}`.
4. Docs: ADR 0033 (`rejected` -> `declined`; drop "log can be deleted"; Decision 1 and Decision 3 amended by this proposal, Status "amended by" this proposal); `protocol/protocol.md` Rules: one line naming the ledger; `docs/spec/memory/curator.md`; `docs/map.md`.

Tasks: T1 = change 1; T2 = changes 2-3 (disjoint files, parallel); T3 = change 4 after both.

## Alternatives rejected

- Rule file with `status: declined`: the loader would load it (`RULES_MAX` already over budget), or loader and check need a skip.
- Parse `curate:` commit bodies: bodies hold paths only, so the slug is the only signal.
- Scan `.cache/curate/*/` at prep: zero bank writes, but local to one machine and lost when the cache is wiped.
- Resurface after N repeats: a user `n` is a judgement, not missing evidence; the user can still order a rule directly.
- Drafter skip on ledger match (recommended 1B): not chosen by the user; see Dissent.

## Out of scope

The drafter proposing lessons an existing rule already covers (bank `curate:` commits: 47 declined vs 35 approved; topics recur under new slugs).
Separate discussion.
