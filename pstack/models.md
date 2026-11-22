# pstack model table

One owner of which role runs on which CLI and which model.
`bank setup` generates the pstack model sheets from this file; `bank check` validates it.
Model names live only in the Models section; every other file points here.

## Roles

Registry: each framework role and the file that defines it.

| role | file |
| --- | --- |
| lead | agents/lead.md |
| implementer | agents/implementer.md |
| reviewer | agents/reviewer.md |
| thinker | agents/thinker.md |
| researcher | agents/researcher.md |

## Profiles

A session picks one profile; default `cheap`.
Cells name the CLI that runs the role.
Soft guidance for the lead, not enforced.

| profile | lead | implementer | reviewer | thinker | researcher |
| --- | --- | --- | --- | --- | --- |
| cheap (default) | claude | agy | agy | agy | agy |
| cross-family | claude | opencode | agy | claude | agy |
| claude-only | claude | claude | claude | claude | claude |

## Models

Model per pstack role and CLI.
A cell holds one model, or a comma list for a panel (one entry per spawned subagent).
A model may carry an effort, as in `name @xhigh`.
Cell `-` omits the line from that CLI's sheet.

| pstack role | claude | opencode | agy |
| --- | --- | --- | --- |
| feature, refactoring | sonnet | jet-executor/glm-5p3-flash | gemini-4-hydrogen-high |
| bug-fix | opus | jet-executor/glm-5p3 | gemini-4-neon-high |
| perf-issue | opus | jet-executor/glm-5p3 | gemini-4-neon-high |
| hillclimb | opus | jet-executor/glm-5p3 | gemini-4-neon-high |
| judgment and prose | opus | jet-executor/glm-5p3 | gemini-4-neon-high |
| strongest judgment | opus | jet-executor/glm-5p3 | gemini-4-neon-high |
| arena runners | opus, sonnet | jet-executor/glm-5p3, jet-executor/glm-5p3-flash | gemini-4-neon-high, gemini-4-hydrogen-high |
| arena cross-judge pool | opus, sonnet | jet-executor/glm-5p3, jet-executor/glm-5p3-flash | gemini-4-neon-high, gemini-4-hydrogen-high |
| swarm workers | sonnet | jet-executor/glm-5p3-flash | gemini-4-hydrogen-high |
| interrogate reviewers | opus, sonnet | jet-executor/glm-5p3, jet-executor/glm-5p3-flash | gemini-4-neon-high, gemini-4-hydrogen-high |
| thermos reviewers | opus | jet-executor/glm-5p3 | gemini-4-neon-high |
| no-comments reviewer | sonnet | jet-executor/glm-5p3-flash | gemini-4-hydrogen-high |
| default effort | session | - | - |
| session hook | on | on | on |
