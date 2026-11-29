---
name: evaluate-prompt-change
description: "Editing a prompt, skill, command, agent or hook output in luna-bank-framework, opening or approving its PR, running a smoke or probe, or the user asks to check it works. Use to pick the eval methods, run Static, and propose the model methods."
---

Run the minimum methods that `docs/policies/prompt-standards.md` "Testing prompt changes" sets for the change, cheapest first.

## Before
1. List the changed text files: `git diff --name-only origin/main...HEAD`.
2. Map each change to its rows in the policy table; the union of their methods is the plan.
3. Run Static, then show the user the model-method plan (methods, cases, runs, model, cost cap) and wait for the go-ahead: an earlier go-ahead does not cover a changed setup.
4. For a method that compares old and new text, build the old checkout: `git worktree add .worktrees/fw-old-<MMDD> origin/main`.

## Methods
| Method | Answers | Model | Steps |
|-|-|-|-|
| Static | every cited key, path and slice value resolves | no | `references/static.md` |
| Probe | an agent reading only the changed text gets it right | yes, few calls | `references/probe.md` |
| A/B | old and new text on the same cases: what changed | yes | `references/ab.md` |
| Trigger | the `description` loads the skill when it should and not otherwise | yes | `references/trigger.md` |
| Live smoke | the real flow runs end to end on new code | yes | `references/live-smoke.md` |

Running `agy -p`, `claude -p`, `opencode run` or `pi -p` for any model method (Probe, A/B, Trigger, Live smoke): `references/headless-cli.md` (`agy -p` default by budget; `claude -p` when the prompt's real reader is Claude and budget allows).

## After
1. Classify each fail per the policy before editing the text again.
2. Remove the old checkout: `git worktree remove .worktrees/fw-old-<MMDD>`.
3. Post one evidence comment on the PR: `| method | command | head SHA | result |`, plus each minimum method not run and why.
