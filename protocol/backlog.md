# Backlog item format

File `work/<project>/backlog/<id>.md`; a long plan can go to a doc linked from `Intent:` or `Handoff:`.

```
---
created: YYYY-MM-DD
---
# <title>
Intent: <why + where it stands, one line>
Todo:
- [ ] next action               # open lines first; the first is next
- [ ] X (blocked: Y)
- [ ] <action> when <trigger>   # parked, last
- [x] finished line             # kept
Handoff: <path>                 # optional
Plan: <path>                    # optional
```

- `Plan:` names the plan's bank path, relative to `$MEMORY_BANK`. writing-plans writes it after saving the plan; orchestrate reads it to find the plan.
- Update the Todo: mark finished lines `[x]` and keep them; remaining `- [ ]` lines go first, in order.
- Change status through the backlog commands only: `claim`, `release` (frees the item claim), `done`, `drop` (deletes the item), `list`. Never create, rename or move an item claim or item file by hand.
