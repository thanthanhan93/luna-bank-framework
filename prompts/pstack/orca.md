---
extends: feature, bug-fix, refactoring, perf-issue, investigation
when: Any feature, bug-fix, refactoring, perf-issue, or investigation run where the bank protocol's Dispatch section routes a role or item owner through Orca.
---
### Orca cross-CLI dispatch

The bank protocol's Dispatch section decides subagent or Orca worker and the model; this playbook holds the Orca mechanics. `no-comments` and `/thermos` stay in-session.

#### Mechanics

- **CLI routing:** follow `prompts/protocol/dispatch.md` (`Presets`): one CLI runs a ticket (`lead` and its in-session subagents stay on the lead's CLI); `Presets` chooses the CLI when a bot launches a `lead` or hires a `researcher`, or when the user explicitly names another CLI or model.
- **Model and effort split:** follow `prompts/protocol/dispatch.md` (`Model`, including the effort ceiling); pass per-CLI flags:
  - `claude` `<model>`: pass `--agent claude --model <model> --effort <level>`.
  - `opencode` `<provider/model>`: pass `--agent opencode --model <provider/model[#variant]>` with no `--effort`.
  - `agy` `<base-name>`: pass `--agent antigravity --model <base-name>-<level>`, the full id composed per `prompts/pstack/models.md` (never a shortened alias).
- **Worktree:** policy in `prompts/pstack/bank.md`.
  - Pass `--worktree current` or `--worktree path:<item-worktree>` for a single implementer and for reviewers; independent reviewers may run concurrently after implementation stabilizes.
  - Never pass `--worktree new-top-level`: it checks out at the repo root and leaves an empty junk shell after removal.
- **Child worktree integration:** after a parallel implementation finishes, merge its branch into the item branch before the PR, then remove its child worktree at `.worktrees/<child-branch>` with `git worktree remove`.
- **Worktree lineage:** for a child worktree at `.worktrees/<child-branch>` created for a parallel implementation:
  - After `git worktree add`, run `orca worktree set --worktree path:<worktree> --parent-worktree current --display-name "<item-id>: <short title>" --comment "<Intent>"` from the item worktree, so Orca shows it as a child of the item worktree, named per `prompts/protocol/dispatch.md` (`Naming`).
  - Never rely on Orca's inferred parent, which resolves to the main checkout.
  - On the item worktree itself, add `--pr <number>` via `orca worktree set` once the PR exists.
- **Worker spec paths:** before dispatching, resolve each path to an existing file on disk.
  - Resolve `<worker-md>` to `<claude-dir>/plugins/cache/pstack-claude/pstack/<version>/skills/poteto-mode/worker.md`, the plugin `bank setup` installs: `<version>` from `prompts/pstack/version`, `<claude-dir>` is `~/.claude` unless config `paths.claude_config_dir` names another.
  - Never leave a placeholder or guess an unverified worker-CLI cache path.
  - Resolve `<role-md>` to `~/.config/luna-bank/framework/prompts/agents/<role>.md`.
- **Worker spec template:** start every worker spec with `Read <worker-md> before anything else.`, then `Read <role-md> and act as that role.` (per `prompts/protocol/dispatch.md` `Roles`; invoke `poteto-mode` when the worker must follow playbooks), plus the task scope, files and checks.
- **Run and worker starts:**
  - Run `orca orchestration run-create` as its own command and confirm it succeeds before the first `worker-start`: a failed run creation that still starts a worker duplicates workers.
  - Run each `orca orchestration worker-start` as its own command and read its full output before the next.
  - Then rename the worker tab per `prompts/protocol/dispatch.md` (`Naming`) with `orca terminal rename --terminal <handle>`, `<handle>` the terminal id in the receipt's terminal effect.
  - Write the worker spec to a file and pass its absolute path with `--spec-file` rather than command substitution in `--spec` (the role guard reads the command as typed).
- **Review and escalation:** policy in `prompts/protocol/dispatch.md` (`Review`); a reviewer or escalation re-run on another CLI starts as an Orca worker per Worker spec template, with the `reviewer` row or the implementer CLI's `escalation` cell in `prompts/pstack/models.md`.
- **`agy` account switch:**
  - Run `orca account list --json` and inspect `result.rateLimits.antigravityAccounts[].rateLimits` (`session.usedPercent` (5h) and `weekly.usedPercent`).
  - Pick the account with the lowest 5h `session.usedPercent` whose `weekly.usedPercent` is below 90 and that is not the account that hit the limit.
  - Run `orca account select --agent antigravity --account <id>`.
  - Run `orca account list --json` again to confirm `result.antigravity.activeAccountId`, and reselect once if it reverted.
  - Record one item comment (`DEFAULT: switched agy account <from> to <to> (<5h/weekly usage>) - owner to confirm`).
  - The switch applies to every new launch on the Orca host; already-running workers retain the old account.
- **Mechanical follow-ups (lead sessions; a dispatcher follows `prompts/commands/dispatcher/SKILL.md` step 7):** start a new `implementer` on the preset's `implementer` CLI (using the `feature, refactoring` row in `prompts/pstack/models.md`) — an in-session subagent when that is the session's CLI, else a new worker with `orca orchestration worker-start` — for mechanical follow-ups such as rerunning checks on an existing worktree; never use `orca orchestration send` to run a mechanical follow-up inside a Claude dispatch because `send` reopens that Claude session and accepts no model flag.
- **Worker attribution:** before reporting which agent or model ran a unit, read `worker.startOptions.launch.effective` (`agent`, `model`, `effort`) from `orca orchestration worker-show --dispatch <id> --full --json` (`orca orchestration worker-list` omits `model` for `agy` dispatches); never state a role, agent, or model from memory.

#### Changes

- **In** "Delegate code-writing to a subagent using your configured feature model": When a bot or the user explicitly chooses another CLI per `prompts/protocol/dispatch.md` (`Presets`), dispatch an Orca worker as above using the model per `prompts/protocol/dispatch.md` (`Model`) instead of the bundled delegate call; otherwise keep the bundled in-session subagent step.
- **In** "Delegate implementation to a subagent using your configured bug-fix model": When a bot or the user explicitly chooses another CLI per `prompts/protocol/dispatch.md` (`Presets`), dispatch an Orca worker as above using the model per `prompts/protocol/dispatch.md` (`Model`) instead of the bundled delegate call; otherwise keep the bundled in-session subagent step.
- **In** "Delegate the mechanical edits to a subagent using your configured refactoring model": When a bot or the user explicitly chooses another CLI per `prompts/protocol/dispatch.md` (`Presets`), dispatch an Orca worker as above using the model per `prompts/protocol/dispatch.md` (`Model`) instead of the bundled delegate call; otherwise keep the bundled in-session subagent step.
- **In** "Delegate implementation to a subagent using your configured perf-issue model": When a bot or the user explicitly chooses another CLI per `prompts/protocol/dispatch.md` (`Presets`), dispatch an Orca worker as above using the model per `prompts/protocol/dispatch.md` (`Model`) instead of the bundled delegate call; otherwise keep the bundled in-session subagent step.
- **In** "Trace the code the question is about.": Run the trace as role `researcher` (`prompts/agents/researcher.md`), following `prompts/protocol/dispatch.md` (`Presets`): same CLI as the session, an in-session subagent; another CLI chosen by a bot or the user, an Orca worker as above; the model follows `prompts/protocol/dispatch.md` (`Model`).
