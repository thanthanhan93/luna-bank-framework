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
```

- Update the Todo: mark finished lines `[x]` and keep them; remaining `- [ ]` lines go first, in order.
- Change status through the backlog commands only: `claim`, `release` (frees the item claim), `done`, `drop` (deletes the item), `list`. Never create, rename or move an item claim or item file by hand.
