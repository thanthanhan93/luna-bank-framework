# Dispatch

`Roles` and `Presets` below; `Models` and `Effort levels` live in `prompts/pstack/models.md` (never exceed the target CLI's effort ceiling).

## Roles

Registry: each framework role, its pstack need, and the file that defines it.

| role | pstack need | file |
| --- | --- | --- |
| implementer | `feature, refactoring`, `bug-fix`, `perf-issue`; `escalation` after two failed reviews | prompts/agents/implementer.md |
| reviewer | `reviewer` | prompts/agents/reviewer.md |
| researcher | `judgment and prose`, or `explore` | prompts/agents/researcher.md |
| thinker | `judgment and prose`, or `strongest judgment` | prompts/agents/thinker.md |
| dumbee | — | prompts/agents/dumbee.md |
| comment-sicko | — | prompts/agents/comment-sicko.md |
| thermo-nuclear-reviewer | — | prompts/agents/thermo-nuclear-reviewer.md |
| poteto-agent | — | prompts/agents/poteto-agent.md |

- When delegating a read-only investigation (reading code, logs or data, no edits) to a subagent, use the `researcher` role, not `general-purpose`.
- Never run `bank role-register` from a prompt; it is a manual command only.

## Presets

A session picks one preset; default `cheap`.
Cells name the CLI that runs the role.
The `lead` column names the CLI that runs each item lead; the `lead` row of `prompts/pstack/models.md` `Models` holds its model.

| preset | lead | implementer | reviewer | researcher |
| --- | --- | --- | --- | --- |
| cheap (default) | agy | agy | agy | claude |
| company | opencode | opencode | opencode | opencode |
| claude-only | claude | claude | claude | claude |

- `cheap` (default): personal projects.
- `company`: company projects.
- `claude-only`: on the owner's request.
- One CLI runs a lead turn: the lead and all its helpers share it, and a new lead turn on the same ticket may use another preset.
- `Presets` chooses the CLI when a bot launches a `lead` or hires a `researcher` before a lead exists, or when the user explicitly names a CLI or model (`provider/model` runs on `opencode`).
