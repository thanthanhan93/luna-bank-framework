# Backlog item format

File `work/<project>/backlog/<id>.md`; a long plan goes to a work doc named by `Plan:`.

```
---
created: YYYY-MM-DD
kind: fix|feat|chore|decision
---
# <title>
Intent: <why + finish line, one line>
Parent: <item id>               # optional
Cause: <path:line or PR n>      # kind fix: the first place the system went wrong
catchable: yes|no               # kind fix: whether the process should have caught it
Todo:
- [ ] next action               # open lines first; the first is next
- [ ] X (blocked: Y)
- [ ] <action> when <trigger>   # parked, last
- [x] finished line             # kept
Plan: <path>                    # optional
## Notes                        # optional
```

- Kind: `fix` restores intended behaviour; `feat` adds behaviour; `chore` changes no behaviour (docs, refactor, data); `decision` the finish line is a recorded decision. Every kind ends as in Done.
- Id: title slug, no type prefix, title <= 5 words (the sentence goes to Intent); existing ids keep their prefix and it carries no meaning; `--id` remains the escape hatch. Kind is read from frontmatter only.
- Add: `bank backlog add "<title>" --kind <kind> [--parent <id>] --intent "<finish line>"`; `--kind` and a non-empty `--intent` (the finish line) are required; `--parent` names an open or done item.
- Link: `<id>.claim`; line 1 the branch, line 2 `checkout: <absolute git common dir>`, line 3 `linked: <ISO time>`. Meaning: glossary `Item link`. `claim` refuses a detached HEAD and `done/` items.
- Cause: a `kind: fix` item carries `Cause:` and `catchable:` before it closes; `backlog done` and `backlog sync` warn when either is missing.
- Done: `backlog sync` moves an item whose link has landed to `done/`; `backlog done <id> --evidence <path>` closes any kind by hand (decision without PR, merge outside GitHub, parent, stacked PR) and writes the same `Done:` line. States: glossary `Item status`.
- Todo: lines are steps done on the branch before merge; never write merge or `backlog done` steps; a step that must run after merge becomes its own item before the PR opens.
- Parent: a child item carries `Parent: <item id>` and its own `Plan:`; the parent closes as in Done.
- Plan: names the plan's bank path, relative to `$MEMORY_BANK`. writing-plans writes it after saving the plan; orchestrate reads it to find the plan.
- Notes: `## Notes` holds the next-session state (content rule: `handoff.md`).
- Update the Todo: mark finished lines `[x]` and keep them; remaining `- [ ]` lines go first, in order.
- Commands: `claim`, `release` (frees the link; used for idle links), `rename <id> <new-id>` (any slug; moves the item and its link), `done [--evidence <path>]`, `drop` (deletes the item), `list`, `sync`. Never create, rename or move a link or item file by hand.
