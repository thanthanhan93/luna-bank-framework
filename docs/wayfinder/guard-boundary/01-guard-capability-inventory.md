---
label: wayfinder:research
status: closed
priority: 1
assignee:
blocked-by: []
---
# Guard capability inventory

## Question

For each existing or candidate guard, which engine capabilities does it need, and does it meet the three Guard conditions (`protocol/glossary.md`, Guard)?

**Guards in scope:**
- **Framework guards:** `git-guard`, its three checks; `context-check`, turn count and token warning.
- **Bank guards:** `pull-main` (PR 272), `tool-call-cap` (PR 271).
- **Candidates:** guard-shaped lessons in bank logs (`Lessons:` lines with a user quote) and guard backlog items such as `feat-mutation-gate-for-block-guards`.

**Per guard, record:**
- Moment.
- Effects, with the outcome chosen at run time when there are several.
- State across events.
- External state read (git, `gh`, files).
- Framework code imported.
- Message from an effect the engine performs.
- Path-less command.
- Which CLIs it needs.
- Verdict on each of the three Guard conditions, with the reason.

**Per capability, also record:**
- Whether `main` supports it, with `file:line`.
- Whether PR 271 or 272 adds it, with `file:line` on the PR branch.

## Resolution

Findings: [research/01-capability-inventory.md](research/01-capability-inventory.md). The run was stopped early to save cost; its Unknown list holds the gaps.
- **Guard conditions:**
  - All 7 existing guards meet the three Guard conditions: git-guard ×3, context-check ×2, pull-main, tool-call-cap.
  - **Claim reminder:** meets condition 3 on Claude Code only.
  - **pull-main on PR 272:** meets condition 3 only in part, because the pull runs detached and a failure is never reported.
- **Capabilities `main` lacks** that most guards need:
  - State across events.
  - A provided way for `check.mjs` to reach framework code.
  - opencode and pi routing beyond before-tool block and ask.
- **Capabilities the PRs add:**
  - PR 271: several outcomes, chosen by the check.
  - PR 272: path-less fix and a message from fix stdout.
- **Framework guards already need state:** context-check keeps counter files, so state across events is not new with tool-cap.
