---
name: orca-dispatch
description: 'The user names Orca for this run ("use orca", "dispatch via orca"): load this before spawning an implementer for an orchestrate implement or fix call, or an agent to write a plan or proposal; it replaces that spawn with an Orca opencode agent.'
---
When `orchestrate` names a subagent call for a moment below, launch an Orca agent instead: this text replaces that call, and the other steps of that skill stay.

## Scope
- Dispatch these moments: implement calls, fix calls, plan writing and its revise call, proposal writing (settled rulings already in files).
- Keep in the session: fact gathering, plan review, code and doc review, verify, grep, and every user-facing step.

## Before launch
- Pick the model by the `pick-model` skill: the call's task row, then the opencode column of the current mode; the launch sets the ref.
  - When the agent's screen shows `No active credentials` for that model, close it and launch again on the next stronger model (personal mode: `pick-model`'s group order; work mode: the next band's ref), and name the failed model to the user in the final report; at XL there is none: stop and report.
- Sequential task, plan, proposal: use the item worktree.
- Parallel task: use `git worktree add` under `.worktrees/` from the item branch's HEAD, and pass it to the launch as `path:<worktree>`.
  ```
  cd <repo>
  git worktree add .worktrees/<item-slug>-<task> \
    -b <item-slug>-<task>-<MMDD> \
    <item branch>
  ```
  - A task worktree does not claim the item: the claim stays on the item worktree.

## Brief
- Implement or fix call: run `implementer-brief` first; it owns the brief content, including the plan task and `Ruling:` paste (orchestrate step 3).
- Do not retell settled context: point at files on disk (item, proposal, rulings, plan task path).
- Tell the agent what to read first: implement and fix, `${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/agents/implementer.md`; plan, the `writing-plans` skill; proposal, the item and the rulings it builds on.
- Write boundary: implement and fix, the files its plan task lists; plan or proposal, that plan or proposal path.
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
- Write the brief to a file outside the repo and the bank: `/tmp/orca-brief-<task>.txt`.
- `<ref>` is the opencode ref of the call's task row in `pick-model` for the current mode, without an effort suffix: the config route does not validate `#<effort>` (`#bogusvariant` ran), so effort is not applied on this launch.
```
orca terminal create \
  --worktree path:<worktree> \
  --command "BANK_DISPATCH=1 OPENCODE_CONFIG_CONTENT='{\"model\":\"<ref>\",\"agents\":{\"build\":{\"model\":\"<ref>\"}}}' opencode --standalone --prompt \"\$(cat <brief file>)\"" \
  --json
```
- Take the handle from `result.terminal.handle`.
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
- Fix call with no open agent for the work (merge conflict, review findings after the task's terminal closed): launch a new agent with the fix brief.

## After
- Close each agent's terminal once its work is verified: `orca terminal close --terminal <handle>`.
- Merge a parallel task back as orchestrate step 4 says, then remove its worktree with `git worktree remove`.
- Run `orca worktree rm --worktree path:<worktree> --force` only when Orca still lists it, and only after the merge.
