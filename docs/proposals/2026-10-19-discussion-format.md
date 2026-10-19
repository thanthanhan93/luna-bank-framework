# Proposal: discussion replies one problem at a time, fixed option table

- **Status:** accepted; rule edited (bank 198713f, `~/bank/rules/global/discussion-mode.md`); 5D applied (`bin/bank.mjs:667`).
- **Date:** 2026-10-19
- **Source:** discussion with the user 2026-10-19; transcript audit of 5 sessions (haiku); critics sonnet+opus on problem 4.

## Problem
User 2026-10-19: "những session thảo luận, khi agent dùng nhiều sub-agent, nhưng đưa thông tin xen kẽ khi mỗi sub-agent xong, rất khó nắm bắt".
User 2026-10-19: "các option A B C, xong chạy sub-agent C+, C'. rất khó để hình dung khác biệt giữa các option".
User 2026-10-19: "các đề xuất của các phương án lồng vào nhau... problem 1 và problem 2 nhưng lúc diễn giải cả 2 lồng vào nhau".

Evidence (transcripts under `~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/`):
- `9be3f06f`: 20 Agent calls, ~17 assistant turns relayed per notification ("Waiting for advocates C and D and the fact-check."); the first side-by-side table came ~2h later.
- `9be3f06f` 2026-10-18 15:xx: one question list mixed spec location, MVP1 scope, Jira key and go/no-go; the user asked "tóm tắt theo từng chủ đề" twice.
- `5ba625bf` 2026-10-19 10:18-10:49: labels A-D set for a critic brief, recommendation flipped to A ("Tôi đổi ý"), then "C nhỏ" and "C'" never defined in one place; user: "C nhỏ sẽ lưu những gì thêm".
- `e3f94753` 2026-10-19 04:xx: Q1 (A/B/C), Q2, Q3 were three different problems; user: "tóm tắt lại problem, solution, đã làm tới đâu, còn gì".
- `dcdc44ff` 2026-10-18: items 1 and 2 in one question block, a quota precondition nested inside option C; user: "giải thích lại problem and solution trực quan".
- Counter-example: replies with one number and one A/B/C set per item got direct answers ("1. hợp lý... 2. C' hợp lý").

Today `discussion-mode.md:10` already says "One item at a time", "reply once after parallel agents return" and "options A/B/C defined in that message".
"Item" is vague, so the agent treats the whole discussion as one item; nothing covers notifications while agents still run, variants, or a changed recommendation.

## Decisions
1. **One problem per reply** (option A).
   Open with a numbered list of problems, one line each; each reply discusses one problem.
   Each option solves only that problem.
   A fact or precondition question is its own question, never inside an option.
   An experiment is its own option, not bundled with a choice ("choose A, try C").
   The user chose one problem per reply over several sections per reply.
2. **Notifications while agents run** (option A).
   While any spawned agent is still running, a notification gets one progress line ("1/2 done"), no findings.
   When all finish, one merged report in the decision 1 format.
   A user question mid-run gets what is known plus what is still pending.
3. **Fixed option table** (option A).
   Each option is a row; columns are the same criteria (what it does, gain, cost, risk).
   A variant is a new row named by its content (e.g. "C + store stub", never "C'"), with a "differs from parent" column.
   A label never changes meaning.
   A name the user coins ("C nhỏ") gets a row before the discussion goes on.
   A changed recommendation reprints the whole table.
4. **Advocate count unchanged** (option C).
   `redesign-option-space-bias.md:10` (one unconstrained advocate per option) stays.
   Decisions 2-3 remove the reading cost; capping advocates would let the main session drop options with its own bias, the failure the rule exists for (`knowledge/global/redesign-option-space-evidence.md`).

## Rejected
- **Skill `discuss`** (all or part of the rule as a skill): model-invoked skills fired 0 times in 50 transcripts and skill text is lost on `/compact` (`knowledge/global/claude-code-skill-loading.md`, `claude-code-instruction-persistence.md`); the format applies to every reply, so it stays in the always-loaded rule.
- **Stop hook detecting mixed problems** (problem 1, option B): heuristic, false positives; revisit if the rule edit fails in 2-3 sessions.
- **Coordinator subagent merging results** (problem 2, option B): nested Agent calls unverified, and a coordinator may average critic disagreements.
- **HTML option table via lavish/archify** (problem 3, option C): slower, extra file to open.
- **Cap 3 advocates / one agent advocating all** (problem 4, options A/B): both critics reject; A drops options before advocacy (`redesign-option-space-bias.md:8`), B anchors on one framing.

## Critic verdicts (problem 4)
Sonnet and opus both: C.
Opus offered D: scope advocates to redesign/option-space questions only; not taken, `discussion-mode.md:8` already says "A direction/yes-no question: no options, no critics".
What would change it: wall-clock or token cost becomes the user's goal (toward A/D); advocates routinely return more than 5-8 options (toward B).

## Critic verdicts (rule draft v1)
Sonnet and opus both: accept with changes; v2 below takes all fixes.
- Kept tail of line 10 contradicted the new bullets ("options A/B/C defined in that message", "reply once (goal, state, ...)"): rewritten.
- Decision 2's mid-run question clause was dropped: restored.
- Numbered problem list forced on single-problem questions: only with 2+ problems.
- Table columns unnamed, cells unbounded: fixed columns, cells ≤8 words.
- Opus only: A/B/C reused per problem breaks "a label never changes meaning" (this proposal did it): labels carry the problem number (1A, 2B).
- Opus only: "no findings" clashed with `discussion-mode.md:11` (scope findings at once): exception added; "item" renamed "problem".
- Both: rules budget already over (`node bin/bank.mjs check`: `102/100 lines`, `10152 chars, limit 10000`); v2 is 2 bullets, still +1 line; trimming is a separate problem.

## Rule edits (approved by the user 2026-10-19, applied in bank 198713f)
Replace `~/bank/rules/global/discussion-mode.md:10` with:
```
- One problem per reply; with 2+ problems, first a numbered list, one line each. Options solve only that problem; a fact/precondition question or an experiment is its own question or option, never nested. Options as one table (option | what it does | gain | cost/risk; cells ≤8 words, details below by row), labelled by problem (1A, 2B) and never reused with a new meaning; a variant or a user-coined name is a new row named by content, with what it changes; a changed recommendation reprints the table.
- While spawned agents run, a notification gets one progress line unless a finding changes scope; a question mid-run gets what is known plus what is pending. When all finish, reply once; never relay results one by one. Before a decision question: one paragraph (how it works today: who, how, where in code/spec, read code only to cite; finding; recommendation), the table, critic verdicts only when the user asks (sonnet + opus, briefed with the user's goal, not the recommendation; disagreements stay visible, never averaged). Then numbered questions for that problem; wait.
```
No change to `redesign-option-space-bias.md`.
