# pstack as the change workflow, bridged to the bank

Status: settled by the owner's order of 2026-11-15 ("pstack thay toàn bộ phần orchestrate của project"; "tôi cần phương án để pstack hoạt động").
Item: `pstack-bank-bridge-trial` (parent `pick-pstack-redesign-options`).

## Problem

pstack's SessionStart hook routes every multi-file change to `poteto-mode`, and `orchestrate`'s description self-triggered on the same tasks, so one session could start both.
Bundled pstack steps also collide with the bank and the owner's rules: harness worktrees under `.claude/worktrees/`, rebase and squash-merge, a resume store outside the bank (`resume.mjs`), its own PR body, and landing without a per-PR approval.

## Choice

Keep pstack upstream (no fork, no port) and bridge it through the two extension points pstack ships:
- `.agents/playbooks/bank.md`: a project playbook that changes bundled steps by quoted anchors (item worktrees, merge `origin/main`, `pr` skill, session log, per-PR merge approval, `--merge`, bank handoff instead of `resume.mjs`).
- `.claude/pstack-models.md`: the project model sheet (no `fable`, two-model panels).

`orchestrate` becomes typed-only (`disable-model-invocation: true`), so only pstack claims change tasks; `/orchestrate` still runs when typed, and `bank setup` links it as an opencode command because opencode drops `/name` for such skills.

## Options weighed

Two thinkers (opus, sonnet) ranked them independently and agreed on the order.

| Option | Gain | Cost |
|-|-|-|
| Bridge through extension points (chosen) | upstream upgrades flow in; `check-playbooks.mjs` names a broken anchor | bridge text is prose a run may skip |
| Fork pstack | edit any step directly | 175-line router and 23 playbooks merged by hand per release |
| Port into `agent-skills/` | repo conventions | rebuilds orchestrate; loses upgrades; highest cost |

## Reverses

`$MEMORY_BANK/docs/reports/2026-11-12-merge-orchestrate-auto-report.md` decision 2 accepted losing `disable-model-invocation` so orchestrate could self-start.
That reason is gone: pstack now owns self-started change work.

## Rejected

- A `WorktreeCreate` hook to move isolation copies into `.worktrees/`: probed live 2026-11-15, it works, but the bank's `agent-isolation` hook already strips isolation for briefs naming `.worktrees/`, and the playbook asks for that brief; a second mechanism adds a hook for no new behaviour.
- A guard denying `Agent` with `isolation`: same reason.

## Verification

- `check-playbooks.mjs` and `check-sheet.sh` pass on pstack 0.9.138.
- Headless smoke in a sandbox bank: results in the PR body.

## Reversal

Revert the PR: orchestrate self-triggers again and pstack runs unbridged.
