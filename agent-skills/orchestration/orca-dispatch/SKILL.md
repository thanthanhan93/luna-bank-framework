---
name: orca-dispatch
description: Orchestrate implement or fix calls, plan or proposal writing, curate extractor, writer and drafter stages: run each as an Orca opencode agent session, not a subagent. Skip when the user says to use subagents.
---
When `orchestrate` or `curate` names a subagent call for a moment below, launch an Orca agent instead: this text replaces that call, and the other steps of those skills stay.

## Scope
- Dispatch these moments: implement calls, fix calls, plan writing, proposal writing (settled rulings already in files), and curate's extractor, writer and drafter.
- Keep in the session: fact gathering, plan review, code and doc review, verify, curate prep, validate, grep, inputs, verify, apply, and every user-facing step.
- When the user says to use subagents for this run, skip this skill.

## Before launch
- Pick the model by the band in the `pick-model` skill, opencode column: implement S or M, plan and proposal M. Curate: extractor and writer S, drafter M.
- Pass the ref as `--model jet-executor/<model>` or `jet-planner/<model>` per that column.
- Sequential task, plan, proposal: use the item worktree.
- Parallel task: create its worktree under `.worktrees/` from the item branch's HEAD, never with `orca worktree create` (it places worktrees outside `.worktrees/`).
  ```
  cd <repo>
  git worktree add .worktrees/<item-slug>-<task> \
    -b <item-slug>-<task>-<MMDD> \
    <item branch>
  ```
- Curate stage: use the main checkout and write to `.cache/curate/<run>/` as the curate skill says.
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

## Launch
```
orca agent launch \
  --agent opencode \
  --worktree path:<worktree> \
  --model <ref> \
  --prompt "<brief>" \
  --json
```
- Brief = short prompt pointing at files on disk (item, proposal, rulings, plan task path). Do not retell settled context.
- Brief tells the agent to read its role file first: `${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/agents/implementer.md` for implement and fix, `.../agent-skills/curate/agents/curate-<stage>.md` for curate, the `writing-plans` skill for plans: a launched session does not carry a subagent type's fixed rules.
- Curate brief also pastes the output of `bank context agent <role>` (extractor, writer, drafter), as the curate skill does for subagents.
- Brief states the files the agent may write, since a launched session loses `disallowedTools`: extractor its batch file; writer knowledge notes plus its manifest; drafter staged rules, skills and `drafts.json`; implementer the files its plan task lists.
- Brief ends with a mandatory last line the agent prints as its final output: `REPORT: <red evidence | test pass or fail with exit code | sha or file path>`.
- Brief tells the agent to commit its work, and to update its Orca card comment at implementing, done and blocker.

## Collect
- Wait: `orca terminal wait --terminal <handle> --for tui-idle`.
- Read the report line once per brief: `orca terminal read --terminal <handle> --screen`. It is a completion signal, never the verdict.
- Take results from git (commits, plan `Task <N>: done <sha>` lines, written files), not from the screen.
- Run the tests yourself in the task's worktree and judge by exit code, as orchestrate's verify step says.
- Fix call: send the error lines to the same agent, once: `orca terminal send --terminal <handle> --text "<lines>" --enter`; it keeps the commit chain.
- Curate batch failure: send its error lines the same way, once. Launch at most 10 agents per wave.

## After
- Merge a parallel task back and remove its worktree as orchestrate step 4 says; remove with `git worktree remove`, then `orca worktree rm --worktree path:<worktree> --force` when Orca still lists it.
- After a curate run, check `work/<project>/log/` for session records of the Orca agents: records of the run's own extractor, writer and drafter agents are noise for the next curate; tell the user when any landed.
