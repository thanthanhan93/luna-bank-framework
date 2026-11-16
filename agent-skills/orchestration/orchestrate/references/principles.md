# Principles

The design principles a run applies, from pstack's 24 (MIT).
Read the row whose trigger holds; when it changed a choice, the PR body names it (step 6).
Owner: where this repo already states the principle; read it there, this row only points.
Check: what catches a breach; `review` means only a reviewer does.

## Core

| Principle | Trigger | Do | Owner | Check |
|-|-|-|-|-|
| Laziness protocol | Sizing a diff, tempted by a new layer or abstraction | The smallest change that solves it; bias to deletion | `rules/CODING_STANDARDS.md` "Small change" | review |
| Foundational thinking | Before writing logic | Choose the data shape and what concurrent actors share first | - | review |
| Redesign from first principles | A new requirement makes a design assumption false | Redesign as if it had been there from the start | `rules/CODING_STANDARDS.md` "Redesign from first principles" | review |
| Attack the premise | Two fixes on one premise failed the same check | Write the premise down and test it before a third fix | `playbooks/bug-fix.md` | review |
| Subtract before you add | Sequencing an addition or reshape | Remove dead code and orphan references first | `playbooks/refactoring.md` | review |
| Minimize reader load | Code or prose is hard to trace | Count layers and hidden state; collapse one-caller wrappers | `rules/CODING_STANDARDS.md` "A function does one step" | review |
| Outcome-oriented execution | A planned migration with phases | Converge on the target; no throwaway compatibility state | `references/planning.md` | review |
| Experience first | A scope or UX trade-off | Prefer what the user sees over implementation ease | - | review |
| Exhaust the design space | A decision with no precedent in the repo | Build two or three competing prototypes and compare them before committing | step 1 options brief; `playbooks/prototype.md` | review |
| Build the lever | Any non-trivial edit, migration, analysis or check | Default to the script that does or proves it; the script is what a reviewer reruns | - | review |

## Architecture

| Principle | Trigger | Do | Owner | Check |
|-|-|-|-|-|
| Model the domain | Stateful logic, many branches, a shape assumed in several files | Encode it in one structure (table, state machine, record) | `playbooks/feature.md` | review |
| Boundary discipline | Validation, error handling, adapters | Guards at the system edge; pure logic inside | `rules/CODING_STANDARDS.md` "A shared mechanism has one owner"; `rules/HOOK_STANDARDS.md` | review |
| Type system discipline | Typed code | Make illegal states unrepresentable | - (this repo is untyped JS) | review |
| Make operations idempotent | Commands or loops that may crash and rerun | Converge to the same end state | - | test where written |
| Migrate callers then delete legacy APIs | A new internal API while old callers exist | Migrate and delete in one wave | `playbooks/refactoring.md` | review |
| Separate before serializing shared state | Concurrent writers to one file, branch or key | Remove the sharing first | step 2e (parallel tasks get own worktrees) | `git-guard`, `agent-isolation` hooks |

## Verification

| Principle | Trigger | Do | Owner | Check |
|-|-|-|-|-|
| Prove it works | Before calling a task done | Check the real artifact, not a proxy or a self-report | step 4 | step 4 |
| Fix root causes | Debugging | Fix at the first place the system went wrong | `playbooks/bug-fix.md` | review |
| Sequence verifiable units | Multi-step work, stacking commits | Small units, each checked before the next | step 4 | step 4 |
| Test behavior, not implementation | Writing or keeping a test | Assert what users of the code observe | step 4 red-first | step 4 |
| Explain the number | Before trusting or reporting a measured number | Find what limits it; rule out measuring something else | - | review |

## Delegation

| Principle | Trigger | Do | Owner | Check |
|-|-|-|-|-|
| Guard the context window | Large outputs, long files, fan-out | Route bulk reading to subagents; keep conclusions | `delegate-to-subagent` | review |
| Never block on the human | Tempted to ask about reversible, read-only work | Run the check or prototype and report; a state change still waits for the user (`references/decisions.md`) | `playbooks/prototype.md` | review |

## Meta

| Principle | Trigger | Do | Owner | Check |
|-|-|-|-|-|
| Encode lessons in structure | The same instruction written a second time | Make it a test, lint, guard or script | `rules/CODING_STANDARDS.md` "Enforcement" | review |
