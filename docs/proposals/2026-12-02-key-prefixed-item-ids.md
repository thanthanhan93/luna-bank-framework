# Key-prefixed item ids, no unkeyed fallback

Date: 2026-12-02
Owner: than.an
Item: LBF-61 `key-prefixed-item-ids`
Amends: `docs/proposals/2026-12-02-key-prefixed-worktree-naming.md`

## Choice

The backlog item id itself carries the key prefix: `backlog add` assigns the key (`<PREFIX>-<n>`, stored as-is, e.g. `LBF-62`) and derives the id as `<key>-<title-slug>` lowercased through `slug()` (ids are `[a-z0-9][a-z0-9-]*`), so `LBF-62` + "Model effort eval sweep" lands as `lbf-62-model-effort-eval-sweep`; the id is capped by `ID_MAX` 60.
There is no unkeyed naming case: every item gets a key on add (`backfill-keys` covers items that predate keys), so prompts name the worktree and branch `<id>` alone — the id already says `lbf-42-skill-idle-lifecycle-sweep`.
`bank backlog claim` warns (does not fail) unless the branch equals the item id; the `<key>-<id>` composition check from LBF-59 is gone because a prefixed id makes it a double prefix.
`--id` stays as the explicit user override — a chosen input, not a fallback.

## Options

| Option | Id / branch shape | Verdict |
|---|---|---|
| a. Composition (LBF-59 as merged) | id `wiki-retrieval-early-test`, branch `<key>-<id>` | Rejected: keeps an unkeyed fallback (`<id>`) alive in every prompt and a two-shape rule the reader must know. |
| b. Prefixed id (chosen) | id and branch `LBF-57-wiki-retrieval-early-test` | Chosen: one shape everywhere, matches ids the owner already uses in other projects (`cds-3710-ab-verification-harness-for-gha-change`), and lets the fallback die. |

## Migration (done by hand in the bank, 2026-12-02)

Open items renamed in `~/bank/work/luna-bank-framework/backlog/` (lowercase ids: the id regex is `[a-z0-9-]`; keys stay uppercase in frontmatter):
- `skill-idle-lifecycle-sweep` → `lbf-42-skill-idle-lifecycle-sweep` (no claim attached).
- `model-effort-eval-sweep` → `lbf-62-model-effort-eval-sweep` (key assigned via `bank backlog backfill-keys`).
Deferred, with reasons recorded on LBF-61:
- `global-claude-md-in-framework` (LBF-44): PR #823 open from branch `global-claude-md-in-framework`; rename the item file and branch after the PR merges.
- `personal-wiki-guide` (LBF-60): live lead on branch `LBF-60-wiki`; migrate when its run settles.
`done/` items keep their old ids — history, not open tickets.

## Implementation plan (one pass)

Code: `bin/entity/backlog.mjs` `add` derives the id as `<key>-<title-slug>` after assigning the key; `bin/feature/backlog.mjs` `warnItemBranchName` warns unless the branch equals the id, message names `.worktrees/<id>` on branch `<id>`.
Prompts: `prompts/commands/lead/SKILL.md` and `prompts/pstack/orca.md` drop the `(unkeyed: <id>)` clauses and name worktree/branch `<id>`; `prompts/protocol/backlog.md` Id bullet states the prefixed id and keeps `--id` as the escape hatch.
Docs: `docs/guide/orchestration.md`, `.en.md`, `docs/guide/pstack.md`, `.en.md`, `docs/map/backlog-and-orchestrate.md`, `docs/spec/orchestrate/README.md` switch the worktree examples from `<key>-<id>` to `<id>` and drop unkeyed notes.
Amendment: add "Amended by: this proposal" to the LBF-59 proposal, whose `<key>-<id>` branch composition this replaces with prefixed ids.
Tests: `bin/feature/backlog.test.mjs` covers add deriving the prefixed id and claim warning on any branch other than the id.

ADR: not needed: the id-generation and claim-warn tests in `bin/feature/backlog.test.mjs` pin the behavior; the bank-side migration is already done and recorded above.
