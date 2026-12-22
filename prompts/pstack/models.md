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
The bot (for a lead) and the lead (for its helpers) pick another effort level by the complexity of the work.
The lead may run `reviewer` on the `explore` row's model for a small, low-risk change; every other review uses the `reviewer` row.
On agy the cell holds the base name; compose the exact full id `<base>-<level>` at dispatch (`agy models` lists the suffixed ids).
On agy, `escalation` runs at `high` effort.
For an in-session subagent on agy (`invoke_subagent`), pass `TypeName: "self"`, `Workspace: "inherit"`, and the display name from `agy models` matching `<base>-<level>` (for example, `"Gemini Helium (Medium)"` for medium effort on `feature, refactoring` and `lead`).
Because an agy subagent launched with no `Model` inherits the lead's model, `reviewer` must always name `"Gemini Neon (<Level>)"` explicitly.
On opencode the cell holds a `provider/model` id under the `jet-general` provider (`opencode models` lists the full ids).
Cell `-` omits the line from that CLI's sheet.

| pstack role | claude | opencode | agy |
| --- | --- | --- | --- |
| feature, refactoring | sonnet | jet-general/glm-5p3-flash | gemini-helium |
| bug-fix | sonnet | jet-general/glm-5p3-flash | gemini-helium |
| perf-issue | opus | jet-general/glm-5p3-flash | gemini-helium |
| hillclimb | opus | jet-general/glm-5p3 | gemini-4-neon |
| judgment and prose | opus | jet-general/glm-5p3 | gemini-4-neon |
| strongest judgment | opus | jet-general/glm-5p3 | gemini-4-neon |
| arena runners | opus, sonnet | jet-general/glm-5p3, jet-general/glm-5p3-flash | gemini-4-neon, gemini-helium |
| arena cross-judge pool | opus, sonnet | jet-general/glm-5p3, jet-general/glm-5p3-flash | gemini-4-neon, gemini-helium |
| swarm workers | sonnet | jet-general/glm-5p3-flash | gemini-helium |
| interrogate reviewers | opus, sonnet | jet-general/glm-5p3, jet-general/glm-5p3-flash | gemini-4-neon, gemini-helium |
| thermos reviewers | opus | jet-general/glm-5p3 | gemini-4-neon |
| no-comments reviewer | sonnet | jet-general/glm-5p3-flash | gemini-helium |
| reviewer | opus | jet-general/glm-5p3 | gemini-4-neon |
| explore | sonnet | jet-general/glm-5p3-flash | gemini-helium |
| lead | role-lead | jet-general/glm-5p3-flash | gemini-helium |
| escalation | opus | jet-general/ember-1 | gemini-4-neon |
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
