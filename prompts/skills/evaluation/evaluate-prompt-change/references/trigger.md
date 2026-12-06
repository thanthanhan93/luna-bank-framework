# Trigger

Asks whether the `description` loads the skill at its cues and not elsewhere.
Run via `node eval/methods/trigger/trigger.mjs --skill <dir> [--cases <file.jsonl>] [--old] [--repeat 3] [--model role-fast] [--cap <usd>]`.

1. Write 3+ prompts per cue in the description that should load the skill, and 3+ near misses that should not (same topic, no cue).
2. Build a sandbox `CLAUDE_CONFIG_DIR`: copy the skill under test into `skills/<name>/` and symlink every other entry of `~/.claude/skills/` beside it, so the skill competes with the real list.
3. Per prompt, run from the repo checkout with `--output-format stream-json --verbose --dangerously-skip-permissions --max-turns 3`: the first tool call decides, later turns only cost.
4. Score by script: a `tool_use` named `Skill` whose `input.skill` is the skill name counts as loaded.
5. For an edited description, run the same prompts with the old description as control (`--old`); pass: new loads on at least as many should-load prompts as old, and on no more near misses.
6. For a new skill: pass when every should-load prompt loads it and no near miss does.
7. For a bank learned skill with `match-command`, misses after merge show in `node bin/bank.mjs audit report --id skill-miss-share`.
