# pstack model table

## Models

Reference, not a limit: start from these cells; with strong evidence from the task, the lead may use another model or effort on the same CLI and records why.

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
