# Key-prefixed item worktree naming

Date: 2026-12-02
Owner: than.an
Item: LBF-59 `key-prefixed-worktree-naming`
Amended by: `docs/proposals/2026-12-02-key-prefixed-item-ids.md` (the id itself carries the key; the `<key>-<id>` composition here is replaced by prefixed ids)

## Choice

The item worktree and its branch are named `<key>-<id>` when the item has a key, and `<id>` when it does not.
The `<id>` is the existing title slug (title <= 5 words, `ID_MAX` 60, `prompts/protocol/backlog.md` Id rule); the key is `<PREFIX>-<n>`, assigned on add.
Example: item `wiki-retrieval-early-test` with `key: LBF-57` gets worktree `.worktrees/LBF-57-wiki-retrieval-early-test` on branch `LBF-57-wiki-retrieval-early-test`.
The key is used exactly as stored (`LBF-59`, uppercase), joined to the id with a single `-`.
First worktree following this rule: `.worktrees/LBF-59-key-prefixed-worktree-naming` (this item's own worktree, renamed in place at settle time).

## Options

| Option | Worktree name | Verdict |
|---|---|---|
| a. Status quo | `.worktrees/<id>` | Rejected: a bare slug loses the Jira key the owner navigates by; two leads in this repo already drifted to key-only names (LBF-57, LBF-58), so the convention fights habit. |
| b. Key only | `.worktrees/<key>` | Rejected: drops the human-readable title, and the drift that produced `.worktrees/LBF-57` showed the name alone then identifies nothing. |
| c. Key + id (chosen) | `.worktrees/<key>-<id>` | Chosen: keeps both handles, matches ids the owner already uses in other projects (`cds-3710-ab-verification-harness-for-gha-change`), and makes the drifted key-only names a strict prefix away. |

## Open questions and answers

1. **Item id too?** No.
   The id stays the title slug.
   Ids index claim files, `done/` files, ledger entries and work docs; renaming them ripples everywhere, while the branch is created later, at dispatch time, when the key already exists.
2. **Unkeyed items?** Worktree and branch stay `.worktrees/<id>`, matching the `show`/`list` "(title alone when unkeyed)" precedent.
3. **Guard?** `bank backlog claim` prints a warning (does not fail) when the branch is neither `<id>` nor `<key>-<id>`, on both claim paths (`--branch` and an in-worktree claim): the naming rule governs the branch, not the claim form.
   This closes the gap that let today's `LBF-57`/`LBF-58` claims through: `claim` accepted any branch name and `git-guard` only reminds about a missing claim.
   A failure would break legitimate legacy branches (`global-claude-md-in-framework`) still in flight.
4. **In-flight worktrees `LBF-57` and `LBF-58`?** Leave them running; their leads are active.
   When each goes idle, rename in place: `bank backlog release <id> --force`, `git branch -m <key>-<id>`, `git worktree move`, `bank backlog claim <id> --branch <key>-<id> --checkout <git-common-dir>`, the exact sequence used for LBF-59.
5. **Orca display name?** Unchanged: `<item-id>: <short title>` per `prompts/protocol/dispatch.md` Naming.
   The tab title is for the user's eyes; the worktree path is for the filesystem.

## Implementation plan (one pass)

Prompts: `prompts/commands/lead/SKILL.md` step 2, `prompts/pstack/orca.md` Orca cross-CLI dispatch paragraph, `prompts/protocol/backlog.md` `claim` line (warning text).
Spec: `docs/spec/orchestrate/README.md` item-worktree rows.
Guides: `docs/guide/orchestration.md` and `docs/guide/orchestration.en.md` (worktree commands and the `new-top-level` warning).
Code: `bin/feature/backlog.mjs` `claim` prints the naming warning on a non-matching branch, on both claim paths (`--branch` and in-worktree).
Tests: `bin/feature/backlog.test.mjs` covers warn-on-other-name and silence on both accepted shapes.

ADR: not needed: the naming warn test in `bin/feature/backlog.test.mjs` pins the behavior, and every touched file is a reversible prompt, guide or single-warning code edit.
