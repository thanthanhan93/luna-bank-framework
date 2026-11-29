# Trigger

Asks whether the `description` loads the skill at its cues and not elsewhere.

1. Write 3+ prompts per cue in the description that should load the skill, and 3+ near misses that should not (same topic, no cue).
2. Per prompt, run `claude -p` per `headless-cli.md` Claude in a sandbox `CLAUDE_CONFIG_DIR` holding the skill and the user's other skills, with `--output-format stream-json --verbose`.
3. Score by script: a `tool_use` named `Skill` whose `input.skill` is the skill name counts as loaded.
4. Run the same prompts with the old description as control.
5. Pass: new loads on at least as many should-load prompts as old, and on no more near misses.
6. For a bank learned skill with `match-command`, misses after merge show in `node bin/bank.mjs audit report --id skill-miss-share`.
