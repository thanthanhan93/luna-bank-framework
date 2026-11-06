---
label: wayfinder:grilling
status: closed
priority: 2
assignee: than.an
blocked-by: [01-guard-capability-inventory]
---
# Guard boundary

## Question

Which capabilities does the engine owe a guard declaration?

1. **Tool-cap and pull-main against the Guard conditions:**
   - Does each of them meet the three conditions?
   - If one does not, what is it instead: framework code, a plain hook, or out?
2. **Support for a guard that meets the conditions:**
   - Which missing capabilities join the boundary (state across events, several outcomes, a message from an effect the engine performs, path-less command, framework import)?
   - Which stay outside and push a guard to a framework guard?
3. **Test for a future guard:** what test tells a new guard's author whether it fits the boundary or needs an engine change first?

## Resolution

Grilled with the user 2026-11-06. Evidence: `research/01-capability-inventory.md`; Syzon hooks-kit `syzon-system/extracted/hooks-kit/hooks/`.

- **Tool-cap and pull-main are guards:**
  - Tool-cap meets all three conditions; its check writing a counter is a support gap (state across events), not a reason to drop it.
  - Pull-main meets them once its fix runs to completion inside the hook and a failure or change reaches the agent before the next step; PR 272's detached pull does not.
- **Capability rule:** a capability or effect joins the boundary only when a real guard that meets the three conditions needs it (user: the engine must stay open to extension; that is a requirement on the engine refactor shape).
- **Effects kept: block, inject, fix.** Witnessed by the 7 current guards and the Syzon templates (`Template_Block`, `Template_Nudge`, `Template_PromptContext`, Stop WARN steps).
  - **inject:** the engine picks the channel. Where the moment has an inject path the message arrives now; where it has none (today only Claude Code turn-end; opencode and pi have inject paths at every moment, per `research/08-cli-effect-verification.md`, which corrects the first run) the engine queues it and delivers it at the next prompt. Relay stops being an author-chosen effect.
  - **fix:** runs to completion inside the hook (no detach), under a per-guard time budget capped by the hook timeout. A failure or a change reaches the agent as an inject at that event; "unchanged" stays silent to save context.
- **Effects disabled, code kept: ask, continue, replace, rewrite, snapshot.** No current guard uses them (snapshot: worktrees and git already cover recovery; continue: Syzon's `$BLOCK_STEPS` is empty, `hooks/stop/stop-chain.ps1:37-39`).
  - Lint rejects a guard declaring one.
  - Each gets a note in `docs/spec/memory/guards.md` only, never in `protocol/`: what it does and at which moment, why disabled with the date, code `file:line` and its `PATHS` cell, per-CLI verified or UNVERIFIED state, and the re-enable condition (a real guard needs it; re-enable in lint, then probe the CLI).
  - Re-enable candidate for continue: "test before calling a fix done".
- **Boundary = what `main` has plus four capabilities:**
  - On `main`: `match`, `check.mjs`, external state read (git, `gh`, files) within the check timeout, effects block, inject, fix with paths.
  - Missing: state across events (tool-cap, context-check); check chooses an effect from a declared list (tool-cap); check reaches framework code (tool-cap, claim reminder); path-less fix with a per-guard time budget (pull-main).
  - How the engine provides each is the engine refactor shape ticket's question. The user's order there: cherry-pick these features from PR 271 and PR 272.
- **Test for a new guard:** it fits the boundary when (1) it meets the three conditions on the CLIs it declares, (2) its effect is block, inject or fix, and (3) it needs only boundary capabilities. When (2) or (3) fails: change the engine first with this guard as the witness, or make it a framework guard changed by PR.
  - Worked example: "no uncommitted changes before `gh pr create`" is a bank guard on `main` today (`match-command` plus a `check.mjs` running `git status`, effect block).
- **CLI support:** settled by CLI effect verification (`research/08-cli-effect-verification.md`): block, inject and fix work on opencode and pi as well as Claude Code, so `PATHS` is the gap and a guard needs no `cli` declaration for these three effects; `cli` stays for a CLI that lacks a path.
