---
name: implementer-brief
description: Checklist for an implementer brief. Use when dispatching an implementer subagent on a brief that changes a shared schema, deletes code, or must prove tests, e.g. with orchestrate.
---

Merged from the bank rule implement-brief-names-affected-files (cluster-merge pass, ADR 0037); temporary standalone skill - fold into `orchestrate` later if it earns it.

- A brief that changes a shared schema lists every fixture and test support file writing the old shape, by `file:line` from a grep of the old file name.
- A deletion brief names the imports and variables it orphans in test files, so the implementer cleans them in the same call.
- The implementer report proves the full-suite exit code, not "tests pass".
