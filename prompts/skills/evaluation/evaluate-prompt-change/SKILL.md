---
name: evaluate-prompt-change
description: "Editing a prompt, skill, command, agent or hook output in luna-bank-framework, opening or approving its PR, running a smoke or probe, or the user asks to check it works. Use to run prompt checks, suggest an eval with a cost estimate, and run only the scope the owner picks."
---

Applies to any edit of text an agent reads (`prompts/`, `rules/`, hook output in `bin/feature/session/context.mjs`).
Question answered: is the new text better, or at least not worse, than the old.

## Layers
- **Check** (CI, no tokens): `tools/check-prompts/check-prompts.mjs` on the diff, `bin/prompt-refs.test.mjs`, `bank check`, `check-playbooks`. Runs on every PR without asking.
- **Eval** (`probe`, `trigger`, `rank`, `compare`, `fails-on`, Live smoke): suggested with an estimated cost per scope (a few cases, part, full); a session runs only the scope the owner picks, which may be none. Probe included, no eval runs by default. Map: `eval/README.md`; single entry: `eval/run.mjs`.
- Renaming, moving or deleting a prompt file is a path change: run `node --test bin/prompt-refs.test.mjs` and fix every reported reference in the same commit (owner rule: `docs/policies/coding-standards.md`, `structure[prompt-refs]`).

## Before
1. Run `node tools/check-prompts/check-prompts.mjs origin/main`.
2. Run `node eval/run.mjs --changed`: lists suites (from `suite.mjs` `owns` vs `git diff origin/main...HEAD`), never runs them.
3. Pick the eval to suggest: the one the item's Todo line or the owner names, else the method for the change kind (`Pick the method`) and the suite step 2 lists.
4. Estimate each scope: a few cases, part, full (cases x runs per text x texts).
   - Per sample: tokens from `results[].usage` in the suite's latest `report.json` under the main checkout's `eval/results/<suite>/`, priced at the model's rate; a suite with no report: say the cost is unmeasured.
   - An `agy` run spends the account's Gemini quota, not dollars: give the sample count instead.
5. Send the owner the suggestion: method, suite, model, and each scope with its estimate and the cases it covers; then wait.
6. Run only the scope the owner picks (`--only <case ids>`, `--cap <usd>` at its estimate); when the owner picks none, record the eval as not run.

## Pick the method
| Change | Method |
|-|-|
| Wording, a pointer, a cited key or number | `probe` on the named suite/cases |
| How a role judges (`prompts/agents/`, curate agents) | `compare` on the role's suite |
| Steps of a skill, command or bot | `compare` replaying an input that failed or reaches the changed step |
| A skill `description` | `trigger` |
| Search ranking | `rank` |
| Bug fix regression check | `fails-on` on the case's `failsOn` SHA |
| Hook output, an adapter, a pipeline step | Live smoke |

- For edits to `prompts/commands/lead/`, `prompts/bots/bot.md`, `prompts/pstack/bank.md` or `prompts/protocol/dispatch.md`: suggest `eval/suites/roles`; each role fix item adds its case there.
- For edits to `prompts/agents/reviewer.md` or `prompts/agents/implementer.md`: suggest `eval/suites/agents` (method `scenario`).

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

## Run rules
- Write the check before running it: for a fix, see it fail on the old text (`fails-on`); for a behaviour-neutral change, old and new give the same result. A check that never failed proves nothing.
- Check final state and tool calls, never the agent's words. Script before judge.
- Compare old against new: same cases, harness and model; only the text differs; old = `origin/main`; at least 3 runs per text for a model method.
- Isolation: run every model method on a sandbox bank and an empty `CLAUDE_CONFIG_DIR`, never on the real bank or the user's CLI config.

## After
1. Classify every fail before editing again: definition (text wrong), check (question wrong), infra (timeout, model error: rerun), flaky.
2. Post one evidence comment on the PR: `| method | command | head SHA | result |`, plus any suggested method not run and why.
   - A green suite and a reviewer APPROVE do not replace an eval the owner picked; report each method run with its command, head SHA and result, and any picked method not run (a head that only got a merge or rebase was not re-run).
   - A method that cannot run is reported as not run, never replaced by reasoning.
