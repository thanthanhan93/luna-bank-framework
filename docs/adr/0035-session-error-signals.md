# 0035: Stub signals carry tool error text; session log uses a fixed template

- **Status:** accepted 2026-10-19; amended by [proposal 2026-10-22-log-curate-quality](../proposals/2026-10-22-log-curate-quality.md) (stub carries prompt and denied text, user turns, tool uses); amended by [docs/proposals/2026-10-23-protocol-sections.md](../proposals/2026-10-23-protocol-sections.md); classes 1 to 4 in signals amended by [proposal 2026-10-25-stub-signals-errors-only](../proposals/2026-10-25-stub-signals-errors-only.md) (only tool errors, ERROR_AT 1, 160 chars)
- **Date:** 2026-10-19
- **Source:** discussion with the user (2026-10-19), critics sonnet + opus; amends [0033](0033-curate-trace-and-signals.md) decision 4 and revisits its rejected "Friction line in the log template"

## Context
User question (2026-10-19): "thêm thông tin session bị lỗi gì ko? như những lỗi cmd, hay bị chặn làm cho agent lặp lại hay đã đc capture trong stub?"
Measured on the 20 newest transcripts of this repo (2026-10-19):
- 77 tool errors; the stub counts none of them as errors.
- 19 are classifier outages (`... temporarily unavailable`); the denial regex (`bin/bank.mjs:507`) does not match them, and real classifier denials were 0, so every stub reads `auto-mode denials: 0`.
- 52 Bash non-zero exits: about 22 are exit 1 from grep/test/probe commands (noise); about 12 are real failures (exit 2/128/255: unknown revision, missing worktree, dirty worktree).
- 4 `InputValidationError`, plus `File does not exist` errors.
- Session 28189cf9: 28 errors, no log; its stub shows 2 repeats, 3 interrupts, `auto-mode denials: 0`.
- Curate drops count-only signals: 8 of 10 stub candidates in bank history are `dropped:routine-rechecks | weak-signal | no pattern`; the 2 kept carried concrete text.
- 3 of 6 uncurated logs have no failures section; curate cannot tell "no failure" from "not written".
- Headings in 66 past bank logs: Done 31, Lessons 34, Facts 27, Failures 25 (six spellings), Open 11, Research/Findings 6, a long tail of one-off headings.

Error classes in an agent session (used below):
1. infrastructure (classifier outage, API down); 2. policy block (classifier denial, hook block, user reject); 3. wrong state assumption (bad ref, missing path); 4. wrong tool use (input validation, missing file); 5. normal failure (grep/test exit 1); 6. loop (repeated command); 7. test failure; 8. judgement error (user correction, retracted answer).

## Decision
1. **Stub records classes 1 to 4 by code.** `log-stub` at `SessionEnd` adds to `signals:`:
   - `classifier outage: N` (class 1), its own line so curate can drop it at once.
   - `denials: N` replaces `auto-mode denials: N`: classifier denial, hook block, user reject (class 2).
   - `tool errors: N` (classes 3, 4): any `is_error` tool result except Bash exit 1 and the class 1/2 texts, followed by up to 3 distinct first error lines, 100 chars each.
   - New threshold `ERROR_AT = 3` (classes 1 to 4 summed) joins the existing trigger; the section still appears only when some signal is over its threshold.
2. **Not captured by code:** class 5 (noise), class 7 (the log records failing tests as evidence; TDD red runs are normal), class 8 (needs context; the log quotes the user correction). Class 6 stays as today.
3. **Fixed log template.** `/log` and the protocol require five headings in this order, each `none` when empty:
   ```
   Done: ...
   Failures: <what failed> - <evidence: cmd+output | file:line | user "<quote>" YYYY-MM-DD> | none
   Lessons: ... | none
   Facts: <fact> (source: file:line | URL | cmd) | none
   Open: <left undone, waiting on the user, unresolved critic point> | none
   ```
   Free headings (e.g. `Findings:` for a research session, `Rejected fixes:`, `Migration log:`) may follow the five; the template sets a floor, not a ceiling.
   ≤30 lines stays.
   No `bank check` lint for now.
   This ADR is the source of the template: `prompts/commands/log/SKILL.md` holds the full block with placeholders; `prompts/protocol/protocol.md` (loaded every session) only names the headings in its `Content:` sentence, the evidence/source rule and "free headings may follow".

## Consequences
- A small session spends up to 5 lines on headings, most `none`; accepted for the "no failure" vs "not written" signal.
- One spelling per heading: curate no longer guesses that `Failures / corrections` and `Failure (own)` mean the same.
- 7 of 20 measured sessions cross `ERROR_AT`: more stubs carry signals, each about 5 lines longer.
- Error lines come from tool output: they may hold paths or branch names; secrets are not expected (commands already are recorded).
- Dropping Bash exit 1 loses some real failures (`gh pr view` fail, `cd` into a missing worktree); accepted, those sessions usually also show exit 128 or repeats.
- Review after 3 curate runs: if every `tool errors` line is `dropped:`, remove it.
- Spec changes: `docs/spec/memory/adapters.md`, `curator.md`, `README.md`, `protocol.md`; skills `prompts/commands/log/SKILL.md`, `prompts/commands/curate/SKILL.md`; `bin/bank.mjs` (`logStub`, constants at the top); tests in `bin/bank-cli.test.mjs` (`denials: 3` assertions at :528, :586 change); opencode export mapping (`bin/feature/log-stub.mjs`) already sets `is_error`.

## Rejected options
- **Do nothing (both critics' verdict):** counts are dropped today, but error text gives curate a cause to judge; the review step above tests that.
- **Count all Bash non-zero exits:** exit 1 is mostly grep/test noise.
- **Count only errors followed by a retry:** a heuristic matched 0 of 52 errors.
- **Count classifier outage as a denial:** it is an outage, not a policy; it would invite a wrong rule.
- **Friction section in the log only:** the worst session wrote no log; the agent misses its own loops (0033).
- **Curate reads a flattened transcript per session (subagent):** about 10k tokens per session, transcripts expire after 30 days; revisit for class 8 if logs keep missing user corrections.
- **`Findings:` as a required heading:** overlaps `Facts` (durable) and `Done` (what the session produced); stays a free heading for research sessions.
- **`bank check` lint on log headings:** the template may be enough; add the lint if the next curate still finds logs without the five headings.

**Status amendment (2026-11-14, branch curate-drop-stub-signals):** curate no longer reads stub `signals:` lines; across 53 past runs only 13 of 295 notes came only from stub claims, all trivial duplicates of tool behaviour, and 0 rules or skills. The stub still serves curate for liveness, pairing with logs and archive.
