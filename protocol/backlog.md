# Backlog item format

File `work/<project>/backlog/<id>.md`; it may hold context as needed. A long plan can still go to a doc linked from `Intent:` or `Handoff:`.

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
- Status is derived: `<id>.claim` beside the file = taken; first Todo line `(blocked: …)` = blocked; every open line `when …` = parked; moved to `done/` = done.
- Change status through the backlog commands only (`claim`, `release`, `done`, `drop`); never create, rename or move the claim and item files by hand.
