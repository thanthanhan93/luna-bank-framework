---
name: evaluate-prompt-change
description: "Editing a prompt, skill, command, agent or hook output in luna-bank-framework, opening or approving its PR, running a smoke or probe, or the user asks to check it works. Use to run prompt checks and run an eval when the item's Todo line names one or the owner asks."
---

Follow `docs/policies/prompt-standards.md` "Testing prompt changes".
Two layers:
- **Check** (CI, no tokens): `tools/check-prompts/check-prompts.mjs` on the diff, `bin/prompt-refs.test.mjs`, `bank check`, `check-playbooks`. Runs without asking.
- **Eval** (`probe`, `trigger`, `rank`, `compare`, `fails-on`): runs only when the item's Todo line names the method and suite, or the owner asks; Probe included, no eval runs by default. Map: `eval/README.md`; single entry: `eval/run.mjs`.

## Before
1. Run `node tools/check-prompts/check-prompts.mjs origin/main`.
2. Run `node eval/run.mjs --changed`: lists suites (from `suite.mjs` `owns` vs `git diff origin/main...HEAD`), never runs them.
3. Check the item's Todo line or owner request for the named eval (method + suite); if none is named, stop after the Check layer.
4. When an eval is named or asked, show the plan (method, suite, cases, runs, model, cost cap) and wait for owner go-ahead.

## Methods
Map and flags: `eval/README.md` and `eval/run.mjs`.
| Method | Answers | Model | Steps |
|-|-|-|-|
| Probe | an agent reading only the changed text gets it right | yes, few calls | `references/probe.md` |
| Trigger | the `description` loads the skill when it should and not otherwise | yes | `references/trigger.md` |
| Rank | search ranking metrics | no | `eval/README.md` |
| Compare | old and new text on the same cases: what changed | yes | `references/ab.md` |
| Fails-on | case fails on its `failsOn` SHA | yes | `eval/README.md` |
| Live smoke | the real flow runs end to end on new code | yes | `references/live-smoke.md` |

Running `agy -p`, `claude -p`, `opencode run` or `pi -p` for any model method: `references/headless-cli.md` (`agy -p` default by budget; `claude -p` when the prompt's real reader is Claude and budget allows).

## After
1. Classify each fail per `docs/policies/prompt-standards.md` before editing the text again.
2. Post one evidence comment on the PR: `| method | command | head SHA | result |`, plus any named method not run and why.
