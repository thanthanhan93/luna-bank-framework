# Log and curate quality

Status: decided; implemented in branch log-curate-quality.

## Evidence

Audit of 21 logs, 18 stubs and 15 transcripts from 2026-10-21/22.
- E1: stubs outnumber logs and carry no content; 6 stub-only sessions held real work, while 2 single-turn sessions with no tool uses, bank writes, or signals were noise (real single-turn sessions like PR merges or research use tools/subagents and are kept).
- E2: stub signals are counts only, without the denied command or the post-interrupt user message.
- E3: a log written after SessionEnd (session /fork or /resume) leaves the stub saying "left no log".
- E4: 1 of 21 logs tags lesson source or scope; user corrections and interrupts go unlogged; all 7 proposals defaulted to global.
- E5: the log trigger misses sessions that change bank state or record a user decision (4 of 12).
- E6: Done bloat (SHAs, ranges, numbers); 3 logs at exactly 30 lines.
- E7: format drift (`## Done:`, extra `Bank:` heading, missing frontmatter).
- E8: one session wrote 3 logs; one log covers 35h.
- E9: no marker of bank writes or backlogged Open items; curator re-proposes them.
- E10: `curate prep --all` printed `skip morpheus-jobs no-repo` because findRepoRoot reads cwd only from stubs.
- E11: a stub was filed under a mktemp project.
- E12: note drift in Open, seen once.

## Decisions

- Q1: lesson tag inline `(user <date> "<quote>"|self, <project>|global)`.
- Q2: stub copies the first prompt and up to 2 user messages after an interrupt, 160 chars each, secrets redacted, with transcript line pointers.
- Q2 dissent (opus): copy no text, because the bank is pushed to GitHub and text survives in git history after stub deletion.
- Q2 risk accepted: without text, stubs cannot be triaged (E1), and logs already carry user quotes.
- Q3: inline markers `(bank: <path>)` and `(backlog <id>)`, no new heading.
- Q4: stamp `session:` and `cwd:` into log frontmatter; findRepoRoot falls back to `cwd:`; relative overview `source:` resolves against known clone roots.
- Q5: new log checks warn, never fail.
- Q6: fold C8 into C1; no second-occurrence rule for self lessons; note drift keeps only the `CORRECTS` form.
- Q7: keep one log per session; no duplicate-session warning.
- E3 fix lives in prep, not in the regex.

## Changes

- K1: stub gains `user turns`, `tool uses:`, `user:`, `denied:`, `bank writes:`.
- K2: existing signal lines unchanged.
- K3: prep re-scans a no-log stub whose transcript is newer than `closed:`.
- K4: no stub for a cwd under the temp dir (realpathSync against tmpdir() and /tmp), with the exception for tests where the bank itself is under tmp.
- K5: SessionEnd stamps `session:` and `cwd:`; findRepoRoot fallbacks.
- K6: prep prints stub sections; noise stubs (turns <= 1, tool uses == 0, no bank writes, no signals) drop.
- K7: `bank check` warns on log length and heading form.
- D1: `docs/spec/memory/protocol.md` log rule.
- D2: `agent-skills/log/SKILL.md`.
- D3: `agent-skills/curate/SKILL.md` steps 1, 4, 5.
