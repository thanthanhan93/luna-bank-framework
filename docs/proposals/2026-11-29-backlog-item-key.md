# Backlog items get a short key beside the slug id

Owner settled on 2026-11-29 (session log `work/luna-bank-framework/log/2026-11-29-0901-protocol-rule-cleanup.md`).
Implementation: backlog item `backlog-item-key`.

## Goal

The owner refers to a backlog item by a short, Jira-like key instead of its full slug, and always sees the key next to the title, so the topic stays clear.

## Owner answers (2026-11-29)

- Add a short key as an alias; the slug stays the item id (option A).
- Show the key together with the title everywhere an item is shown ("vừa id vừa thêm tên ticket để biết chủ đề").
- The key prefix is per project, derived from the project folder name, with an override in the project's overview note.
- Only open items get a key when the change lands; done items keep none.

## Options

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| A: short key as alias (chosen) | `key:` in frontmatter; verbs accept key or slug | short, memorable; no existing data changes | one counter that needs a lock |
| B: key replaces the id | file, branch and worktree named by key | one name only | branches and logs lose their topic; ~400 files renamed |
| C: slug prefix shorthand | `eslint` matches `eslint-in-ci` | no data change | ambiguous across items; not memorable |

## Decision

- **Key format:** `<PREFIX>-<n>`, e.g. `LBF-42`. `<n>` is a positive integer, never reused within a project.
- **Prefix:** the uppercase initials of the project folder name's dash-separated words (`luna-bank-framework` gives `LBF`). A `Key prefix: <PREFIX>` line under the `## Aliases` heading of `knowledge/<project>/overview.md` overrides it (the overview template in `prompts/protocol/knowledge.md` gains that line). A prefix is 2 to 6 uppercase letters.
- **Assignment:** `bank backlog add` writes `key:` into the new item's frontmatter: one more than the highest key number found in the project's open and done items. Assignment holds a project-wide lock, so two concurrent `add` calls never get the same number.
- **Resolution:** every `bank backlog` verb that takes an item id also accepts its key, case-insensitive; a key that matches no item fails as an unknown item does today.
- **Id stays the slug:** file name, `.claim`, branch, worktree, `Parent:`, `waits-on:` and the ledger keep the slug.
- **Display:** `backlog list`, `backlog show`, the `bank ui` Kanban card and the dispatcher's reports show `<key> <title>`. An item without a key shows its title alone.
- **Log references:** `(backlog <slug>)` stays the machine-read form (`bin/entity/ledger.mjs`, `bin/entity/log.mjs` parse it); text for the owner writes `<key> <title>`.
- **Backfill:** a one-off run gives each open item a key in `created:` order; done items get none.

## Rejected

- Branch names like `LBF-42-eslint-in-ci`: the lead's worktree and claim steps key on the slug; renaming costs more than it gives.

ADR: not needed: easy to reverse (a frontmatter field and a lookup), so it fails the hard-to-reverse test.
