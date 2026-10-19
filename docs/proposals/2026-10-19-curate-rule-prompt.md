# Proposal: curate rule prompt carries enough context to decide

- **Status:** accepted; spec edited.
- **Date:** 2026-10-19
- **Source:** discussion with the user 2026-10-19; critics sonnet+opus; backlog `curate-rule-prompt-context`.

## Problem
User 2026-10-19: "hiện tại curate xong phần câu hỏi vào rules, tôi thường phải hỏi lại cái này là cái gì, context, rất khó để y/n".
User 2026-10-19: "cần nổi bật từng phần bằng màu hay format, hiện tại như 1 đoạn văn dính chùm".
Evidence, curate run 2026-10-19: the user answered [4]/[5] "chưa rõ context" and asked "1 2 3 đã sửa gì" after approving [1]/[2].
Today's step 5 prompt (`agent-skills/curate/SKILL.md:54-59`) shows a one-line summary and a source pointer in one code block: no plain account of what happened, no exact rule text, no report of what was written.

## Options
- A: richer prompt per item, one at a time, markdown-formatted (heading, bold labels, ```diff block); answers y / n / e; print the written diff after y.
- B: A's content written to one review file (markdown or HTML); the user answers all at once ("1y 2n 3e").
- C: no y/n; the agent writes rules, the user reviews a batched diff at the end and reverts.

## Critic verdicts
Both critics: A trimmed; reject C.
- C: ADR 0032 requires y/n on each RULES change (`docs/adr/0032-memory-bank.md:35`).
- C: rules are always loaded, so unapproved rules reach parallel sessions before any revert.
- Both: drop the "why a rule, not knowledge" field (agent self-justification, adds length).
- Both: show "prior rejected near-duplicate" only when one exists.
- Both: `e` needs a defined handler and a ledger outcome.

Disagreements, kept visible:
- B: opus keeps an optional one-line-per-item overview table before the prompts when there are more than 3 items; sonnet rejects B (breaks the in-session flow, batch answers brittle under voice dictation). Opus also notes B loses crash safety (`docs/spec/memory/curator.md:57`, write before the next question) and chained EDITs on one rule conflict when diffs are computed up front.
- Evidence: opus wants a one-line source, because step 7 deletes processed logs (`agent-skills/curate/SKILL.md:69`); sonnet wants log path plus anchor.
- Cost: opus inline in the header; sonnet its own line.

## Decision
A, trimmed per opus.
- Evidence: one italic source line after "What happened:".
- Cost: inline code line under the heading.
- B overview table: deferred until a curate run has more than 3 rule prompts.
- Labels in English: user 2026-10-19 "format nên bằng tiếng anh".

## Format
Items are separated by `---`.
Labels are English, the account is in the user's language, rule text English.

````markdown
### [2/4] EDIT `rules/global/pushback.md`
`+1 lines · always · 81/100`

**What happened:** ngày 10-19 bạn bảo "sai rồi", agent nhận sai ngay không kiểm tra lại file; thực ra agent đúng.
*Source: log 10-19, Failures section*

**Change:**
```diff
- User says I'm wrong on a fact: re-check the source before conceding.
+ User says I'm wrong on a fact: re-check the source (rerun, file:line) before conceding or holding; cite it.
```

**Previously rejected:** 10-12 "always re-run tests before conceding" (quá hẹp)

> **y** write · **n** skip · **e** edit text
````

- Header: `### [i/n] <NEW|PROMOTE|EDIT|DEMOTE> \`path\``.
- Cost line: `+N lines · always|paths · <total>/100` (`paths` when the rule has `paths:` frontmatter).
- **What happened:** 1-2 lines in the user's language, then an italic source line.
- **Change:** a ```diff block with the exact rule text; NEW shows body `+` lines only, no frontmatter.
- **Previously rejected:** only when a near-duplicate was rejected before.
- After `y`: write to disk, then print the written diff of that file before the next item.
- After `e`: the user gives new text; the agent re-renders **Change:** and asks y / n again; on y the ledger outcome is `approved (edited)`.

## Unverified
- Diff color rendering (red `-`, green `+`) in the user's terminal.

## Spec edits pending
- [x] `agent-skills/curate/SKILL.md` step 5: replace the template (lines ~53-62) with the format above, including the y and e handling.
- [x] `agent-skills/curate/SKILL.md` step 8 ledger: add `approved (edited)` to the outcome list (line ~71).
- [x] `docs/spec/memory/curator.md`: update the prompt example (lines ~46-60) and add `e` handling.
- [x] `eval/`: add a case checking that the rule prompt includes "What happened:" and a diff block.
- No ADR: reversible, no real trade-off against an accepted decision.
