---
name: changelog
description: Update CHANGELOG.md (and the README Features table if present) from commits merged to main since the last entry. Trigger on /changelog or when asked to update the changelog.
---

# Update the changelog

`CHANGELOG.md` records user-visible changes, newest first. If the README has a `## Features` table it is the current state; both change together.

## Format

```md
## YYYY-MM-DD · <short name of the merge>
### Added
- area: what the tool now does (commit)
### Changed
### Fixed
### Removed
```

- One section per merge to `main`; heading = merge date + 2-4 word name. Direct commits on `main` (no merge): group by date, one section per day.
- Drop empty `###` groups. Order: Added, Changed, Fixed, Removed.
- Line: `area: <behaviour a user sees>` + short commit(s) in parens. Areas: short tags for the parts of the project; use the project's own list if its CHANGELOG.md or AGENTS.md defines one (example from luna-bank-framework: `bank`, `context`, `context-check`, `guard`, `log-stub`, `curate`, `check`, `opencode`, `plugin`, `agents`, `adapters`, `eval`, `search`, `spec`, `docs`, `repo`).
- Say what the tool does now, not what code moved. "opencode: log-stub fires on `session.deleted`", not "refactor bank.js handlers".
- Skip: refactor, tests, typo/wording fixes, internal spec edits with no behaviour change, `CHANGELOG:` commits.

## Steps

1. Read `<!-- covered through: <sha> -->` at the top of `CHANGELOG.md`; that commit and everything before it is done (skipped commits included).
2. New work: `git fetch -q origin main`, then `git log --first-parent --format='%h %ad %s' --date=short <sha>..origin/main`. Each merge is one section; its commits: `git log --no-merges --format='%h %s' <merge>^1..<merge>`. Nothing new: say so and stop.
3. Commit subject vague ("fixes", "stub fixes")? Read `git show --stat <h>` then the relevant hunk; write the real behaviour.
4. Write the sections above the previous newest one; set the marker to `git rev-parse --short origin/main`. Edit, never rewrite the file.
5. Feature added, removed, or changed: update the README `## Features` table if the project has one (e.g. one row per feature; columns Feature, Does, harness support). Put the row under the matching bold group row; add a new group only if none fits.
6. Show the user the diff. Commit on the current branch (never on `main`): `CHANGELOG: <section names>`.
