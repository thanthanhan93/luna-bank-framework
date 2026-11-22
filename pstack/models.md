# pstack model table

One owner of which role runs on which CLI and which model.
`bank setup` generates the pstack model sheets from this file; `bank check` validates it.
Model names live only in the Models section; every other file points here.

## Roles

Registry: each framework role and the file that defines it.

| role | file |
| --- | --- |
| implementer | agents/implementer.md |
| reviewer | agents/reviewer.md |
| thinker | agents/thinker.md |
| researcher | agents/researcher.md |

## Presets

A session picks one preset; default `cheap`.
Cells name the CLI that runs the role.
Soft guidance for `pstack/orca.md`, not enforced.

| preset | implementer | reviewer | thinker | researcher |
| --- | --- | --- | --- | --- |
| cheap (default) | agy | agy | agy | agy |
| cross-family | opencode | agy | claude | agy |
| claude-only | claude | claude | claude | claude |

## Models

Model per pstack role and CLI.
A cell holds one model, or a comma list for a panel (one entry per spawned subagent).
Effort lives in the cell per CLI syntax: claude `@level`, opencode `#variant`, agy name suffix.
Cell `-` omits the line from that CLI's sheet.

| pstack role | claude | opencode | agy |
| --- | --- | --- | --- |
| feature, refactoring | sonnet @high | jet-executor/glm-5p3-flash#high | gemini-4-hydrogen-high |
| bug-fix | opus @high | jet-executor/glm-5p3#high | gemini-4-neon-high |
| perf-issue | opus @high | jet-executor/glm-5p3#high | gemini-4-neon-high |
| hillclimb | opus @high | jet-executor/glm-5p3#high | gemini-4-neon-high |
| judgment and prose | opus @high | jet-executor/glm-5p3#high | gemini-4-neon-high |
| strongest judgment | opus @high | jet-executor/glm-5p3#high | gemini-4-neon-high |
| arena runners | opus @high, sonnet @high | jet-executor/glm-5p3#high, jet-executor/glm-5p3-flash#high | gemini-4-neon-high, gemini-4-hydrogen-high |
| arena cross-judge pool | opus @high, sonnet @high | jet-executor/glm-5p3#high, jet-executor/glm-5p3-flash#high | gemini-4-neon-high, gemini-4-hydrogen-high |
| swarm workers | sonnet @high | jet-executor/glm-5p3-flash#high | gemini-4-hydrogen-high |
| interrogate reviewers | opus @high, sonnet @high | jet-executor/glm-5p3#high, jet-executor/glm-5p3-flash#high | gemini-4-neon-high, gemini-4-hydrogen-high |
| thermos reviewers | opus @high | jet-executor/glm-5p3#high | gemini-4-neon-high |
| no-comments reviewer | sonnet @high | jet-executor/glm-5p3-flash#high | gemini-4-hydrogen-high |
| reviewer | opus @high | jet-executor/glm-5p3#high | gemini-4-neon-high |
| escalation | - | - | gemini-4-argon-high |
| default effort | session | - | - |
| session hook | on | on | on |
