---
name: orca-dispatch
description: Before spawning an implementer for an orchestrate implement or fix call, or an agent to write a plan or proposal: load this, it replaces that spawn with an Orca opencode agent. Skip when the user says to use subagents.
---
When `orchestrate` names a subagent call for a moment below, launch an Orca agent instead: this text replaces that call, and the other steps of that skill stay.

## Scope
- Dispatch these moments: implement calls, fix calls, plan writing, proposal writing (settled rulings already in files).
- Keep in the session: fact gathering, plan review, code and doc review, verify, grep, and every user-facing step.
- When the user says to use subagents for this run, skip this skill.

## Before launch
- Pick the model by the band in the `pick-model` skill, opencode column: implement S or M, plan and proposal M.
- Pass the ref as `--model jet-executor/<model>` or `jet-planner/<model>` per that column.
- Sequential task, plan, proposal: use the item worktree.
- Parallel task: use `git worktree add` under `.worktrees/` from the item branch's HEAD, and pass it to the launch as `path:<worktree>`.
  ```
  cd <repo>
  git worktree add .worktrees/<item-slug>-<task> \
    -b <item-slug>-<task>-<MMDD> \
    <item branch>
  ```
  - A task worktree does not claim the item: the claim stays on the item worktree.
- Write the Lumen work context into the worktree before the launch: the plugin reads `<worktree>/.lumen/contexts.json` and a fresh worktree has none.
  ```
  cd <worktree>
  node -e '
  const fs = require("fs")
  const src = require("<main checkout>/.lumen/contexts.json").contexts.default
  const b = process.argv[1]
  const d = { ...src, branch: b, branch_at_confirmation: b }
  fs.mkdirSync(".lumen", { recursive: true })
  fs.writeFileSync(".lumen/contexts.json", JSON.stringify({ contexts: { default: d } }, null, 2))
  ' "$(git branch --show-current)"
  ```
  - Keep `source_tool` as copied (`pi`): the plugin deletes a `default` whose `source_tool` is `opencode2`.
  - Set `branch_at_confirmation` to the worktree's branch: the plugin rejects the context when the branch differs and its name matches a Jira key pattern (a trailing `-<digits>`).
  - The ticket is the project's `default`; write the coordinator's ticket instead only when the user names one.

## Brief
- Implement or fix call: run `implementer-brief` first; it owns the brief content. The brief pastes the plan task verbatim and every `Ruling:` line touching it (orchestrate step 3).
- Do not retell settled context: point at files on disk (item, proposal, rulings, plan task path).
- Tell the agent to read its role file first: `${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/agents/implementer.md` for implement and fix, the `writing-plans` skill for plans. A launched session does not carry a subagent type's fixed rules.
- Budget, verbatim, with the cap (implementer, plan and proposal agent: 60): "You have a fixed tool-call budget. When it is spent, every further tool call is blocked. Plan to finish inside it. When blocked or near the end, report what is done and what remains, then stop: do not retry blocked calls. Budget: 60 tool calls."
- Write boundary: implement and fix, the files its plan task lists; plan or proposal, that plan or proposal path. A launched session loses `disallowedTools`.
- Ownership line, verbatim: "The coordinator owns the item, its Todo, the session log and every `bank backlog` command: run none, and write no bank file outside your write boundary."
- Commit its work.
- Update its Orca card comment at implementing, done and blocker:
  ```
  orca worktree set \
    --worktree path:<worktree> \
    --comment "<text>"
  ```
- Mandatory last line, printed as the final output: `REPORT: <red evidence | full-suite exit code | sha or file path>`.

## Launch
```
orca agent launch \
  --agent opencode \
  --surface terminal \
  --worktree path:<worktree> \
  --model <ref> \
  --prompt "<brief>" \
  --json
```
- `--surface terminal` is required: otherwise the agent may open as a chat, which has no terminal handle for the return path.

## Collect
- Wait:
  ```
  orca terminal wait \
    --terminal <handle> \
    --for tui-idle \
    --timeout-ms <ms>
  ```
- Read the report line once per brief: `orca terminal read --terminal <handle> --screen`. It is a completion signal, never the verdict.
- Take results from git (commits, plan `Task <N>: done <sha>` lines, written files), not from the screen.
- Run the tests yourself in the task's worktree and judge by exit code, as orchestrate's verify step says.
- Plan write: write the item's `Plan:` line yourself (`protocol/backlog.md`).
- Fix call: send the error lines to the same agent, once: `orca terminal send --terminal <handle> --text "<lines>" --enter`; it keeps the commit chain.
  - When the screen shows the "Lumen Work Context" picker, send Escape first (`--text $'\x1b'`, no `--enter`): the picker opens in every new session, keeps focus, and an Enter there picks a ticket.

## After
- Merge a parallel task back as orchestrate step 4 says, then remove its worktree with `git worktree remove`.
- Run `orca worktree rm --worktree path:<worktree> --force` only when Orca still lists it; it also tries to delete the branch, safe once merged.
