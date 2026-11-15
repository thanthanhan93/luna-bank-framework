---
name: implementer-brief
description: 'Writing any implement or fix brief for an implementer subagent. Use before the brief to list what it must hold: files, behaviour, test, decision, pointers, checklist items, edge cases, earlier attempts.'
---

- Hold in every brief: files it may touch (nothing else), behaviour, test to add, decision verbatim and the settled rulings (`delegate-to-subagent` Brief), spec and code pointers as line ranges (`proposal.md:146-182`, `curate.mjs:208-295`), and code and helper files to read as `file:line` ranges, including shared helpers it will call (e.g. `infra/roots.mjs`).
- Make every doc/spec edit or comparison source the call must cover a required checklist item, never "optional": review the diff or report against that list.
- When a brief is for code that parses, escapes or encodes text, list its edge cases (quotes, newlines, unicode, empty input) as required checklist items.
- When a report's deviation, assumption or blocker touches a later call's file or function, paste it verbatim into that brief.
- When a brief is a fix, list every earlier attempt on the same failure (what it changed: sha or diff stat, and the output that showed it failed); the implementer must not repeat one.
- When a brief changes a shared schema, list every fixture and test support file writing the old shape, by `file:line` from a grep of the old file name.
- When a brief deletes code, name the imports and variables it orphans in test files, so the implementer cleans them in the same call.
- When a brief is a "verbatim move" of shape-polymorphic code, state the shape matrix (which fields hold string vs array content): without it the mover re-implements and narrows the shape.
- When the call runs bank commands (`bank check`, curate) only to test, set `MEMORY_BANK` to a fresh temporary directory in the brief.
- Require the implementer report to prove the full-suite exit code, not "tests pass".
