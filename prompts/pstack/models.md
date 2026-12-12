# pstack model table

One owner of which model runs per role and CLI.
Roles registry and Presets live in `prompts/protocol/dispatch.md`.
`bank setup` generates the pstack model sheets from this file; `bank check` validates it.
Model names live only in the Models section; every other file points here.
Curate role models are owned by `config/defaults.json` `curate.*_model` (each key carries its env override), not this file.

## Models

Model per pstack role and CLI.
A cell holds one model, or a comma list for a panel (one entry per spawned subagent).
A cell names the model only: the orchestrator picks the effort per unit at dispatch, starting from the `default effort` row, a starting reference only (every dispatch passes `--effort`; per-CLI carry and level ladder: Effort levels below).
Row `implementer` is the default model for an implementer unit; the lead may run the `feature, refactoring` row's model at `high` effort instead for a mechanical unit (migration or rename, assertion update, prompt wording, comment-gate fix).
On agy the cell holds the base name; compose the exact full id `<base>-<level>` at dispatch (`agy models` lists the suffixed ids).
On opencode the cell holds a `provider/model` id; two interchangeable budget prefixes, `jet-executor` and `jet-planner` (`jet-planner` lists more models), full ids from `opencode models`.
Cell `-` omits the line from that CLI's sheet.

| pstack role | claude | opencode | agy |
| --- | --- | --- | --- |
| implementer | opus | jet-executor/glm-5p3 | gemini-4-neon |
| feature, refactoring | sonnet | jet-executor/glm-5p3-flash | gemini-4-hydrogen |
| bug-fix | sonnet | jet-executor/glm-5p3 | gemini-4-neon |
| perf-issue | opus | jet-executor/glm-5p3 | gemini-4-neon |
| hillclimb | opus | jet-executor/glm-5p3 | gemini-4-neon |
| judgment and prose | opus | jet-executor/glm-5p3 | gemini-4-neon |
| strongest judgment | opus | jet-executor/glm-5p3 | gemini-4-neon |
| arena runners | opus, sonnet | jet-executor/glm-5p3, jet-executor/glm-5p3-flash | gemini-4-neon, gemini-4-hydrogen |
| arena cross-judge pool | opus, sonnet | jet-executor/glm-5p3, jet-executor/glm-5p3-flash | gemini-4-neon, gemini-4-hydrogen |
| swarm workers | sonnet | jet-executor/glm-5p3-flash | gemini-4-hydrogen |
| interrogate reviewers | opus, sonnet | jet-executor/glm-5p3, jet-executor/glm-5p3-flash | gemini-4-neon, gemini-4-hydrogen |
| thermos reviewers | opus | jet-executor/glm-5p3 | gemini-4-neon |
| no-comments reviewer | sonnet | jet-executor/glm-5p3-flash | gemini-4-hydrogen |
| reviewer | opus | jet-executor/glm-5p3 | gemini-4-neon |
| dumbee | sonnet | jet-executor/glm-5p3-flash | gemini-4-hydrogen |
| explore | sonnet | jet-executor/glm-5p3-flash | gemini-4-hydrogen |
| lead | role-lead | jet-planner/glm-5p3-flash | - |
| escalation | opus | jet-planner/ember-1 | gemini-4-argon |
| default effort | medium | - | medium |
| session hook | on | on | on |

## Effort levels

Per-CLI effort ladder; `bank setup` renders the sheet headers from this table.
The default level for a value without one is the `default effort` row in Models; a `-` cell there (opencode) means the model's own default variant: pass the bare `provider/model` with no `#variant`.

| cli | carry | levels |
| --- | --- | --- |
| claude | `@level` | low, medium, high, xhigh, max |
| opencode | `#variant` | low, high, max |
| agy | `-<level>` id suffix | low, medium, high, xhigh |
