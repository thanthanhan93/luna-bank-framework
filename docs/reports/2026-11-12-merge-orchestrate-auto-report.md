# Report: merge auto-mode into orchestrate (arg auto)

Date: 2026-11-12. Mode: auto (/auto-mode). Decision by Option choice: two thinkers (M `gpt-5.6-luna`, L `glm-5p3`), both high effort.

## Settled design (prior round, both thinkers converged)
- One SKILL.md: `agent-skills/orchestration/orchestrate/SKILL.md` keeps the attended loop verbatim; auto-only sections marked "(auto only)" (Idea phase, Option choice, Checkpoints table moved in and re-keyed from step numbers to section heading names).
- Mode read from the invoke message content (`/orchestrate auto` or the words "auto mode" in the user's own message); never `$ARGUMENTS` (opencode has no skill-args mechanism, verified in opencode docs).
- Mode latches at the initial invocation, runs to final report or user stop (thinker M, question 5).
- Flexibility: step 1 gains "no blocking ambiguity + checkable finish line → state the split, skip questions"; Idea phase step 4 routes through 2b Find plan first (existing `Plan:` → 2f resume, no proposal, no rewrite); simple tier keeps skipping proposal/planner.
- Guard `auto-mode-override` mechanically untouched (matches exact Bash `echo auto-mode-on` / `auto-mode-off`).

## Decision (this round, both thinkers agree on 1-3; L wins Q4 by the smallest-change tiebreak)
1. `/auto-mode` becomes a 3-line command-only stub ("run orchestrate with Mode: auto"); deleted after a green two-harness live smoke of `/orchestrate auto`. Usage census of `/auto-mode` citations (rules/, protocol/, agent-skills/, hooks/, bank skills) before deletion; live callers migrate first or the stub stays.
2. Losing `disable-model-invocation: true` is accepted: description never-clause + Entry gate + auto requiring the model to actively run `echo auto-mode-on` is enough. Reversal: a live test shows the model entering auto from an ordinary attended invoke.
3. GUARD.md wording ("/auto-mode" → "/orchestrate auto") is a follow-up for an explicit user order; not edited in this PR (bank guards change only on explicit user order).
4. Description: orchestrate line 3 verbatim + "With `auto` in the invoke or the words 'auto mode' in the user's own message, the same loop runs unattended to PR; never enter auto mode unless the user's own message says it."
5. (Thinker L, question 5) Confirm `bank setup` relinks when the auto-mode directory changes; consumers README:49 and CHANGELOG update in the same PR; proposal doc 2026-11-08 and CHANGELOG history stay as history.

## Rejected approaches
- Permanent `/auto-mode` alias: keeps a second trigger surface alive against the one-skill goal.
- `$ARGUMENTS` mechanism: opencode does not support it for skills.
- Revert to two skills on losing frontmatter guarantee: frontmatter only blocks model self-invocation; behavioural guards cover it, reversal condition recorded.

## Reversal conditions
- Live smoke shows the model self-entering auto without the user's message saying auto → revert to two skills.
- `/orchestrate auto` argument text does not reach the model on Claude Code → the stub becomes permanent.
