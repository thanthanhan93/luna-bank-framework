---
name: orca-dispatch
description: Before spawning an implementer for an orchestrate implement or fix call, or an agent to write a plan or proposal: load this, it replaces that spawn with an Orca opencode agent. Skip when the user says to use subagents.
---
When `orchestrate` names a subagent call for a moment below, launch an Orca agent instead: this text replaces that call, and the other steps of that skill stay.

## Scope
- Dispatch these moments: implement calls, fix calls, plan writing and its revise call, proposal writing (settled rulings already in files).
- Keep in the session: fact gathering, plan review, code and doc review, verify, grep, and every user-facing step.
- When the user says to use subagents for this run, skip this skill.

## Before launch
- Pick the model by the `pick-model` skill's band for the call, opencode column, and pass that ref as `--model`.
- Sequential task, plan, proposal: use the item worktree.
- Parallel task: use `git worktree add` under `.worktrees/` from the item branch's HEAD, and pass it to the launch as `path:<worktree>`.
  ```
  cd <repo>
  git worktree add .worktrees/<item-slug>-<task> \
    -b <item-slug>-<task>-<MMDD> \
    <item branch>
  ```
  - A task worktree does not claim the item: the claim stays on the item worktree.
- Write the Lumen work context into the worktree before the launch:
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
  - Keep `source_tool` as copied (`pi`), and keep `branch_at_confirmation` equal to the worktree's branch.
  - The ticket is the project's `default`; write the coordinator's ticket instead only when the user names one.

## Brief
- Implement or fix call: run `implementer-brief` first; it owns the brief content, including the plan task and `Ruling:` paste (orchestrate step 3).
- Do not retell settled context: point at files on disk (item, proposal, rulings, plan task path).
- Tell the agent what to read first: implement and fix, `${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/agents/implementer.md`; plan, the `writing-plans` skill; proposal, the item and the rulings it builds on.
- Budget, verbatim, with the cap (implementer, plan and proposal agent: 60): "You have a fixed tool-call budget. When it is spent, every further tool call is blocked. Plan to finish inside it. When blocked or near the end, report what is done and what remains, then stop: do not retry blocked calls. Budget: 60 tool calls."
- Write boundary: implement and fix, the files its plan task lists; plan or proposal, that plan or proposal path.
- Ownership line, verbatim: "The coordinator owns the item, its Todo, the session log and every `bank backlog` command: run none, and write no bank file outside your write boundary."
- Plan brief: tell the agent to skip writing the item's `Plan:` line.
- Implement, fix and proposal: commit the work.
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
- Take the handle from `result.launch.outcome.handle`; `outcome.kind` must be `terminal`, else stop and tell the user.
- Parallel tasks: launch every task of the frontier before the first wait.

## Collect
- Wait:
  ```
  orca terminal wait \
    --terminal <handle> \
    --for tui-idle \
    --timeout-ms 900000
  ```
- Read the report line once per brief: `orca terminal read --terminal <handle> --screen`. It is a completion signal, never the verdict.
- Timeout, or no `REPORT:` line on the screen: read the screen once more, then treat the call as failed (orchestrate's fix-call count) and tell the user what the screen shows.
- Take results from git (commits, written files), not from the screen; append `Task <N>: done <sha>` to the plan yourself, as orchestrate step 4 says.
- Run the tests yourself in the task's worktree and judge by exit code, as orchestrate's verify step says.
- Plan write: write the item's `Plan:` line yourself.
- Fix or revise call with the task's agent still open: send the error lines or review findings to it, once: `orca terminal send --terminal <handle> --text "<lines>" --enter`.
  - When the screen shows the "Lumen Work Context" picker, send Escape first (`--text $'\x1b'`, no `--enter`).
- Fix call with no open agent for the work (merge conflict, review findings after the task's terminal closed): launch a new agent with the fix brief.

## After
- Close each agent's terminal once its work is verified: `orca terminal close --terminal <handle>`.
- Merge a parallel task back as orchestrate step 4 says, then remove its worktree with `git worktree remove`.
- Run `orca worktree rm --worktree path:<worktree> --force` only when Orca still lists it, and only after the merge.
