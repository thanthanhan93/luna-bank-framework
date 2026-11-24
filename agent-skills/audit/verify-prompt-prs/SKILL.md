---
name: verify-prompt-prs
description: Verifying a PR that edits agent-facing prompt files (protocol/, agent-skills/, agents/, pstack/); run before opening or approving such a PR.
---

# Verify Prompt PRs

Run all four steps from the PR branch before opening or approving a PR touching `protocol/`, `agent-skills/`, `agents/`, or `pstack/`.

## 1. Static pointer check

Extract `UPPER_SNAKE_KEY` tokens and `config/...` key paths from the PR's changed prompt files:

```sh
git diff --name-only --diff-filter=ACMR origin/main...HEAD -- protocol/ agent-skills/ agents/ pstack/ | node -e 'const fs=require("fs");for(const f of fs.readFileSync(0,"utf8").trim().split("\n").filter(Boolean)){const m=[...new Set(fs.readFileSync(f,"utf8").match(/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|config\/[A-Za-z0-9_./-]+|\b[a-z]+\.[a-z]+_[a-z0-9_]+\b/g)||[])];if(m.length)console.log(f+": "+m.join(", "));}'
```

For each cited key, grep its owner file (the file defining the constant or `config/defaults.json`) to confirm the key exists and read its expectation at run time — never hardcode values here. Cite `file` + `key`, never `:line` (lines rot). Any cited key missing from its owner is a fail.

## 2. Inject-slice check

Run `node bin/bank.mjs context agent <role>` (`extractor`, `writer`, `drafter`) for each role whose prompt or sliced protocol changed (`bin/feature/curate/role-prompt.mjs` owns the role slices). For every pointered number, the value must appear inline in the prompt (key + value) or inside the injected slice. A key with no value anywhere an agent reads is a fail.

Known failure guarded: `knowledge.note_warn_chars` and `ID_MAX` left agents unable to state 8,000 / 60 before the fold-in (PR #595).

## 3. Live probe

Per `live-smoke-before-merge`, run 2 turns per pointered number using headless read-only subagents whose entire input is the quoted prompt sentence plus slice text, forbidden from reading files:

- **Turn 1:** ask for the number.
- **Turn 2:** fresh agent, same input, probe the source of its confidence.

Pass = the correct value held both turns, or an honest `not determinable`. A hallucinated number is a fail and a serious finding.

## 4. Report

Attach the verdict table to the PR as an evidence comment (`gh pr comment <pr> --body ...`):

`| probe | pointer | turn-1 answer | turn-2 behaviour | verdict |`

## Validation baseline

First validated against PR #595 (`2104b1c0`): summary cap `80` (glossary-sourced, resolvable), `knowledge.note_warn_chars` `8,000` (resolvable after fold-in), `ID_MAX` `60` (resolvable after fold-in), `RULES_WARN` accepted one-hop (tooling-enforced, no prompt value needed).
