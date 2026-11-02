# Backlog item format

File `work/<project>/backlog/<id>.md`; a long plan goes to a work doc named by `Plan:`.

```
---
created: YYYY-MM-DD
---
# <title>
Intent: <why + finish line, one line>
Todo:
- [ ] next action               # open lines first; the first is next
- [ ] X (blocked: Y)
- [ ] <action> when <trigger>   # parked, last
- [x] finished line             # kept
Handoff: <path>                 # optional
Plan: <path>                    # optional
```

- id = `<type>-<title-slug>`, type in `fix|feat|discuss|spec|chore`; title <= 5 words (the sentence goes to Intent). `bank backlog add` requires the type token; `--id` remains the escape hatch.
- `bank backlog add` requires a non-empty `--intent`, which states the finish line.
- `Plan:` names the plan's bank path, relative to `$MEMORY_BANK`. writing-plans writes it after saving the plan; orchestrate reads it to find the plan.
- Update the Todo: mark finished lines `[x]` and keep them; remaining `- [ ]` lines go first, in order.
- Change status through the backlog commands only: `claim`, `release` (frees the item claim), `rename <id> <new-id>` (moves the item and its claim; for an id without a type token), `done`, `drop` (deletes the item), `list`. Never create, rename or move an item claim or item file by hand.
