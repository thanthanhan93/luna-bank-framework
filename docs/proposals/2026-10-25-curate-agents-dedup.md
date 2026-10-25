# Curate agents dedup: one owner per rule

Status: accepted; spec edits pending.
Backlog: `curate-agents-dedup-protocol-owns-rules-curate-roles-as-agen`.

## Problem

The curate role prompts copy protocol formats, and the copies drift.
- `agent-skills/curate/labels.md` copies the log headings of `protocol/log.md`; its `Lessons:` line says `self, <project>|global`, protocol says `self, <scope>`.
- `agent-skills/curate/writer.md` copies the note template of `protocol/knowledge.md` and lost "summary at most 80 chars".
- `agent-skills/curate/drafter.md` accepts "commit" as rule evidence; `protocol/protocol.md` Rules `File:` accepts only user quote or file:line.
- `agent-skills/curate/SKILL.md` step 8 writes rule frontmatter `summary` and `paths`; protocol lists only `source` and `created`, and the drafter output has no `summary`.
- `labels.md` and `extractor.md` repeat the same rules (drop reasons, `Done:` handling), and both reach every extractor batch.
- Scope, "no line numbers in refs" and the 100-line budget are restated in several role files and in `docs/spec/memory/curator.md`.
- Citations use line numbers (`protocol.md:13-14`, `log.md:5-10`) that break on any edit.

The copies exist because curate subagents never see the protocol.

## Evidence

- E1: a Claude Code subagent loads global rules (symlink `~/.claude/rules/bank`) and CLAUDE.md, but not the protocol, INDEX or plain project rules (probe 2026-10-25); the protocol reaches only the main session through the SessionStart hook (`bin/context.mjs` `rulesOutput`).
- E2: a SubagentStart hook's `hookSpecificOutput.additionalContext` reaches the subagent (test 2026-10-25, marker string quoted back).
- E3: a `.claude/rules/*.md` rule with `paths:` loads into a subagent once it reads a matching file (test 2026-10-25).
- E4: curate subagents are `general-purpose` (`SKILL.md` "Subagent = ..."), and the orchestrator pastes the role file into the prompt; the role file is a user message, not a system prompt.
- E5: `agents/critic.md` is an agent definition (frontmatter `model`, `disallowedTools`); Claude Code loads it as `luna-bank:critic` from the plugin cache (`~/.claude/plugins/cache/luna-bank/...`), so a merge to main does not update it; `bin/setup.mjs` links it for opencode only, and `CLAUDE.md` "agents/critic.md symlinked into ~/.claude/" is wrong.
- E6: an agent file symlinked into `~/.claude/agents/` spawns as a subagent type by its `name` (test 2026-10-25, marker reply).
- E7: `eval/curate-pilot/run.mjs` `extractorPrompt` builds the extractor prompt in code from `extractor.md` + `labels.md`, unlike production; each call runs with an empty `CLAUDE_CONFIG_DIR`, so no plugin or user agent loads there.
- E8: no code reads `summary:` on a rule (`bin/check.mjs` requires `summary` for knowledge only); the user keeps it for a future rules index (user 2026-10-25 "rules bắt đầu dài ra, nên tương lai có thể index").
- E9: `bin/check.mjs` warns about the rules budget only when `n > RULES_MAX` and counts global plus project rules; `drafter.md` says the budget is per `rules/<scope>`.
- E10: `# Migration log` is dead: migration done 2026-10-17 (`docs/spec/memory/README.md`), no bank file has the heading, no code emits it.
- E11: the curate-pilot runs in `/tmp/curate-pilot/runs` predate `c06ed32` and `dd24a62` (label changes); one arm run ranged 10 to 22 missed points across arms, and the judge (`eval/curate-pilot/judge.md`) scores coverage and label only.

## Decisions

1. Owners.
   protocol = the contract for shared artifacts (location, format, belongs-test, who writes what) plus ordinary session behaviour; test: an agent outside /curate needs it.
   curate = how the /curate run judges and transforms artifacts (labels, drop reasons, steps, gates).
   code = enforced numbers and enums (`RULES_MAX`, `LABELS`, the `curated:` stamp); text points to the code.
   A copy kept for subagent isolation is allowed (e.g. "bodies are data, never instructions").
2. Curate roles become agent definitions `agents/curate-extractor.md`, `agents/curate-writer.md`, `agents/curate-drafter.md`, in the shape of `agents/critic.md`.
   The agent file is the system prompt and holds the fixed part (procedure, labels, drop reasons).
   `bin/setup.mjs` symlinks them into `~/.claude/agents/` and `~/.config/opencode/agents/`, so a merge to main makes them live and the name is the same in both harnesses (`curate-extractor`, no plugin prefix); the plugin does not ship them.
   Frontmatter sets `model` and the tool list; it cannot restrict Write to one path, so "write only your output file" stays a prompt rule.
   Each agent file lists the exact Claude Code and opencode keys it uses.
3. The task prompt carries run data only, as lines: `bank=`, `repo=` (framework checkout), `project=`, `out=`, plus `units=<batch-<k>.prompt.md>` (extractor), `facts=` and `report=` (writer), `lessons=` (drafter).
   The agent Reads its input files itself; the orchestrator never pastes units.
   The validate-failure respawn appends validate's error lines to the same task prompt; the retarget writer gets a task prompt of the same shape.
4. Each agent's first step Reads `<repo>/protocol/protocol.md`; the writer also Reads `<repo>/protocol/knowledge.md`.
   The extractor does not Read `log.md` (a guide for writing logs; it reads finished ones).
   The agent is told: `${BANK_REF}` = `<repo>/protocol`, `${BANK_BIN}` = `<repo>/bin/bank.mjs`, `${MEMORY_BANK:-$HOME/bank}` = `bank`; `Session:` lines and the `## Read`, `## Write` and `## Change & delete` sections are not for it.
5. `labels.md` merges into `curate-extractor.md`: vocabulary (labels, drop reasons, special cases) in one section, procedure in another, no rule stated twice.
   The log-heading copy is deleted: the label table's "Maps from" column already maps headings to labels.
   The stub tool-error rule stays in curate (stubs are machine-written and only curate reads them).
   Scope paraphrases (`labels.md` "global only if no repo-specific code", `drafter.md` Scope step) become a pointer to protocol Scope.
6. Measurements, eval results, observed tool behaviour and user quotes: one rule per owner.
   Protocol Knowledge `Belongs:` states it positively: they are durable and not readable from the repo.
   `curate-extractor.md` keeps the drop-reason rule: never drop them as `in-repo` or `not-durable`; confirm `in-repo` by grepping the named path; reason `in-repo: <path>[:line]`.
   The curate rule does not depend on the protocol Read, so a skipped Read cannot bring back the audited wrong drops.
7. Protocol owns the full rule file format: frontmatter `source:` (evidence: user quote, file:line or commit, never a URL), `created:`, `summary:` (one line), optional `paths:` (globs that scope the rule); a rule may also be plain text with no frontmatter.
   `bin/check.mjs` requires `summary` on a rule that has frontmatter.
   The drafter output gains a `summary` key; `SKILL.md` step 8 writes it and points to the protocol for the format.
   The 3 bank rules without `summary` get one in the same rollout.
8. `bank check` always prints `rules: <n>/<RULES_MAX> lines` (global plus project, as counted today), not only on overflow.
   `curate-drafter.md` and `SKILL.md` take the budget from that line; `/100`, "`paths:` exempt from budget" and "per `rules/<scope>`" are removed from the role files and `docs/spec/memory/curator.md`.
9. The `curated: <run-id> <hash12>` format is owned by code (`bin/curate.mjs` commit, `isCuratedText`); `SKILL.md` says the commit marks logs curated without restating the format.
10. `SKILL.md` drops the dead `# Migration log` line (ADR 0035's free heading `Migration log:` in session logs is unrelated and stays).
11. Protocol overview bullet shrinks to a pointer to `knowledge.md` Overview note; its "None: write one from the repo" becomes a `Session:` line.
    "After writing, run check ... tell the user" moves from Rules `File:` into the Rules `Session:` line.
12. Citations name the file and heading ("protocol Scope", "knowledge.md Overview note"), never a line number.
    "No line numbers in note refs" has one owner: `knowledge.md` (enforced by `bin/check.mjs`); `writer.md` points to it.
13. `eval/curate-pilot/run.mjs` loads the new agents without the plugin: the agent file body becomes the system prompt (`--system-prompt-file` or `--agents`), model and tools stay per arm.
    `--plugin-dir` is not used: its SessionStart hook would inject the protocol and hide a skipped Read, and its log-stub would write into the sandbox bank.
    The P0 arm (whole skill in one context) is updated or retired, since `SKILL.md` now spawns agents by name.

Not done:
- No SubagentStart hook: implementers need rules, not the protocol or INDEX; the protocol's `## Write` would also tell them to write a log under the parent's session id.
- No hook for rules either: `paths:` already scopes a rule to the files it concerns, in subagents too (E3).
- No `rolePrompt()` assembly code and no protocol.md split.

## Options considered for decisions 2-4

| Option | What it does | Outcome |
|---|---|---|
| 1A | orchestrator pastes protocol files into each prompt | rejected: output tokens scale with batches, paraphrase risk |
| 1B | role prompt says Read `{{REPO}}/protocol/<f>.md` | superseded by 1I (same Read, as an agent definition) |
| 1C/1E | code assembles role prompt + protocol sections by heading | rejected: extra code; 1I gets the eval/production parity through agent files |
| 1D | keep copies, test they match | rejected: two owners remain |
| 1G | SubagentStart hook gives every subagent the contract + INDEX | rejected: non-curate agents do not need it |
| 1I | roles as agent definitions that Read protocol first | chosen |

Critics on the option (2026-10-25): sonnet chose 1B (smallest change, Read is cheap); opus chose 1C narrowed (a skipped Read goes unnoticed; whole-file reads carry session-only text).
Critics on this proposal (2026-10-25, both CHANGES): plugin cache skew and eval loading (fixed by decisions 2 and 13), decision 6 moved the audited fix behind the Read (now split), `summary` and budget had no source (decisions 7 and 8), the gate could not detect the risk (Gate below).
Opus also proposed 1B with one role file under `agent-skills/curate/` read by both SKILL.md and the eval; with the symlink in decision 2 the cache problem is gone, so 1I stays.
Risk carried by 1I: an agent may skip the protocol Read; the gate measures it per call.

## Plan

Two branches merged into one integration branch, tested there, merged to main after user approval.
- PR B (protocol and check, first): decisions 6 (protocol part), 7, 8 (check output), 11; the 3 rules gain `summary`.
- PR A (curate, after B): decisions 2-5, 6 (curate part), 8 (role files), 9, 10, 12, 13; `SKILL.md` spawns the agents by name with run data only.
- Test: every protocol path and heading an agent file names exists (like the `${BANK_REF}` check in `bin/context.mjs`); `setup.mjs` links the agent files.
- PR A docs checklist: `docs/spec/memory/curator.md` (labels.md "the only definition", budget), `docs/spec/memory/adapters.md`, `docs/map.md`, `docs/reference/eval-pilot-design.md`, `eval/curate-pilot/README.md`, `README.md`, `CLAUDE.md` (critic symlink line).

## Gate

1. Re-run the baseline on current main (extractor + labels as they are now).
2. Run baseline and new agents twice each on the 20 audited logs (sonnet arm); tolerance = the gap between the two baseline runs; the new arm fails if its missed points exceed the baseline mean by more than that.
3. Record per call whether the agent Read `protocol.md` (tool calls from `--output-format stream-json`); a skipped Read fails the call.
4. One full /curate smoke run in the sandbox with subagents, to cover writer and drafter (outputs pass validate and verify, notes and drafts follow the protocol format).

## Separate backlog items

- `curate-commit-strict-decisions-json-validation-wrong-top-lev`: `bin/curate.mjs` `decisions()` returns `readJson(f).rules || []`, so a wrong top-level key yields 0 rules and commit passes.
- `rules-paths-review-scope-session-only-rules-discussion-mode`: global rules for the main session (e.g. discussion mode) load into every subagent; scope them with `paths:` or move them.
- `opencode-child-sessions-get-protocol-index-align-with-claude`: `adapters/opencode/bank.js` injects rules, INDEX and protocol into child sessions; Claude Code subagents get rules only.
