# pstack model table

One owner of which role runs on which CLI and which model.
`bank setup` generates the pstack model sheets from this file; `bank check` validates it.
Model names live only in the Models section; every other file points here.

## Roles

Registry: each framework role and the file that defines it.

| role | file |
| --- | --- |
| implementer | prompts/agents/implementer.md |
| reviewer | prompts/agents/reviewer.md |
| thinker | prompts/agents/thinker.md |
| researcher | prompts/agents/researcher.md |
| dumbee | prompts/agents/dumbee.md |
| lead | prompts/agents/lead.md |
| comment-sicko | prompts/agents/comment-sicko.md |
| thermo-nuclear-reviewer | prompts/agents/thermo-nuclear-reviewer.md |
| poteto-agent | prompts/agents/poteto-agent.md |

## Presets

A session picks one preset; default `cheap`.
Cells name the CLI that runs the role.
The `lead` column names the CLI that runs each item lead; the `claude lead` row of Models holds its model.
Soft guidance for `prompts/pstack/orca.md`, not enforced.

| preset | lead | implementer | reviewer | thinker | researcher |
| --- | --- | --- | --- | --- | --- |
| cheap (default) | claude | agy | agy | agy | agy |
| cross-family | claude | opencode | agy | claude | agy |
| claude-only | claude | claude | claude | claude | claude |

## Models

Model per pstack role and CLI.
A cell holds one model, or a comma list for a panel (one entry per spawned subagent).
A cell names the model only: the orchestrator picks the effort per unit at dispatch, starting from the `default effort` row (per-CLI carry and level ladder: Effort levels below).
On agy the cell holds the base name; compose the exact full id `<base>-<level>` at dispatch (`agy models` lists the suffixed ids).
Cell `-` omits the line from that CLI's sheet.

| pstack role | claude | opencode | agy |
| --- | --- | --- | --- |
| feature, refactoring | sonnet | jet-executor/glm-5p3-flash | gemini-4-hydrogen |
| bug-fix | opus | jet-executor/glm-5p3 | gemini-4-neon |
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
| claude lead | role-lead | - | - |
| escalation | - | - | gemini-4-argon |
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
