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
On agy the cell holds the base name; compose the exact full id `<base>-<level>` at dispatch (`agy models` lists the suffixed ids).
For an in-session subagent on agy (`invoke_subagent`), pass `TypeName: "self"`, `Workspace: "inherit"`, and the display name from `agy models` matching `<base>-<level>` (for example, `"Gemini Helium (Medium)"` for medium effort on `feature, refactoring`, or `"Gemini Neon (Medium)"` for medium effort on `reviewer` and `lead`).
On opencode the cell holds a `provider/model` id under the `jet-general` provider (`opencode models` lists the full ids).
Cell `-` omits the line from that CLI's sheet.

| pstack role | claude | opencode | agy |
| --- | --- | --- | --- |
| feature, refactoring | sonnet | jet-general/glm-5p3-flash | gemini-helium |
| bug-fix | sonnet | jet-general/glm-5p3 | gemini-helium |
| perf-issue | opus | jet-general/glm-5p3 | gemini-4-neon |
| hillclimb | opus | jet-general/glm-5p3 | gemini-4-neon |
| judgment and prose | opus | jet-general/glm-5p3 | gemini-4-neon |
| strongest judgment | opus | jet-general/glm-5p3 | gemini-4-neon |
| arena runners | opus, sonnet | jet-general/glm-5p3, jet-general/glm-5p3-flash | gemini-4-neon, gemini-4-hydrogen |
| arena cross-judge pool | opus, sonnet | jet-general/glm-5p3, jet-general/glm-5p3-flash | gemini-4-neon, gemini-4-hydrogen |
| swarm workers | sonnet | jet-general/glm-5p3-flash | gemini-4-hydrogen |
| interrogate reviewers | opus, sonnet | jet-general/glm-5p3, jet-general/glm-5p3-flash | gemini-4-neon, gemini-4-hydrogen |
| thermos reviewers | opus | jet-general/glm-5p3 | gemini-4-neon |
| no-comments reviewer | sonnet | jet-general/glm-5p3-flash | gemini-4-hydrogen |
| reviewer | opus | jet-general/glm-5p3 | gemini-4-neon |
| dumbee | sonnet | jet-general/glm-5p3-flash | gemini-4-hydrogen |
| explore | sonnet | jet-general/glm-5p3-flash | gemini-4-hydrogen |
| lead | role-lead | jet-general/glm-5p3-flash | gemini-4-neon |
| escalation | opus | jet-general/ember-1 | gemini-4-argon |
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
