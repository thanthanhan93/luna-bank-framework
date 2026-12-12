---
name: evaluate-prompt-change
description: "Editing a prompt, skill, command, agent or hook output in luna-bank-framework, opening or approving its PR, running a smoke or probe, or the user asks to check it works. Use to run prompt checks, suggest an eval with a cost estimate, and run only the scope the owner picks."
---

Follow `docs/policies/prompt-standards.md` "Testing prompt changes".
Two layers:
- **Check** (CI, no tokens): `tools/check-prompts/check-prompts.mjs` on the diff, `bin/prompt-refs.test.mjs`, `bank check`, `check-playbooks`. Runs without asking.
- **Eval** (`probe`, `trigger`, `rank`, `compare`, `fails-on`, Live smoke): suggested with an estimate; runs only the scope the owner picks. Map: `eval/README.md`; single entry: `eval/run.mjs`.

## Before
1. Run `node tools/check-prompts/check-prompts.mjs origin/main`.
2. Run `node eval/run.mjs --changed`: lists suites (from `suite.mjs` `owns` vs `git diff origin/main...HEAD`), never runs them.
3. Pick the eval to suggest: the one the item's Todo line or the owner names, else the method for the change kind (`docs/policies/prompt-standards.md` table) and the suite step 2 lists.
4. Estimate each scope: a few cases, part, full (cases x runs per text x texts).
   - Per sample: tokens from `results[].usage` in the suite's latest `report.json` under the main checkout's `eval/results/<suite>/`, priced at the model's rate; a suite with no report: say the cost is unmeasured.
   - An `agy` run spends the account's Gemini quota, not dollars: give the sample count instead.
5. Send the owner the suggestion: method, suite, model, and each scope with its estimate and the cases it covers; then wait.
6. Run only the scope the owner picks (`--only <case ids>`, `--cap <usd>` at its estimate); when the owner picks none, record the eval as not run.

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
2. Post one evidence comment on the PR: `| method | command | head SHA | result |`, plus any suggested method not run and why.
