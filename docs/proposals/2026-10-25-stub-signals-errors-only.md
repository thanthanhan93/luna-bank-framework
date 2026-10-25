# Stub signals: tool error text only

Status: accepted; implemented (code, labels.md, spec).
Amends [ADR 0033](../adr/0033-curate-trace-and-signals.md) decision 4 and [ADR 0035](../adr/0035-session-error-signals.md) classes 1 to 4.

## Evidence

- E1: only curate reads `signals:` (`bin/logs.mjs:25-43` `extractSignals`, `bin/logs.mjs:68-74` `stubNoise`); `tools/session-audit.mjs` computes its own waste signals from transcripts.
- E2: about 20 `curate:` commits in the bank drop signals stubs as `routine-rechecks`, `no pattern`, `weak-signal`, `noise` or `covered-by-log`; one (`aa36a55`) yielded knowledge (`backlog-tool-facts`).
- E3: ADR 0035:15 measured the same: 8 of 10 stub candidates dropped, the 2 kept carried concrete text.
- E4: audit of the 22 stubs with `signals:` (20 with a log, 2 without), 2026-10-25: no count line (repeat, interrupt, wait, outage, denial) carries information absent from the log or the stub's other sections; `denied:` already lists blocked commands, `user:` holds the post-interrupt message.
- E5: 3 stubs carry tool error text found in no `knowledge/` or `rules/` file, all in sessions that wrote a log:
  - `2026-10-23-0838-stub-yE0tyd7W.md:30` "Manual mode: compress blocked. Do not retry until ..."
  - `2026-10-24-0724-stub-604b07fe.md:55-56` "Blocked: sleep 60 ... use Monitor"; "No such tool available: ExitPlanMode. ExitPlanMode is disabled for this sessi" (cut at 100 chars)
  - `2026-10-24-1825-stub-fcbdf53a.md:46` "Exit code 127 | .../agents/critic" (weak)
- E6: "ExitPlanMode disabled" was dropped `covered-by-log` twice (`f5995f5`, `2ba6cd5`, 2026-10-21, before `labels.md` existed) and is in no note.

## Goal

Mechanical friction detection stays: some sessions write no log, and the agent misses its own errors (ADR 0033).
Keep only the signal class that passes the bar: it yielded a kept candidate, or it carries information found nowhere else (E4, E5).

## Decisions

1. Drop the count signals: `repeated`, `classifier outage`, `denials`, `interrupts`, `longest tool wait`; remove `REPEAT_AT`, `INTERRUPT_AT`, `WAIT_AT` and the `runs`, `wait`, `outage`, `deny`, `intr` counters from the output path. (E2, E4)
2. Keep tool error text for every session, with or without a log. (E5: all 3 finds come from sessions with a log)
3. `ERROR_AT = 1`: one tool error writes `signals:`; a single error such as "ExitPlanMode disabled" is worth keeping, trivial ones curate drops.
4. Keep the `- tool errors: <n>` count line: it shows how many errors the 3-line cap hid.
5. Error line length 100 -> 160 chars, same as `assistant final:`. (E5: the ExitPlanMode reason was cut)
6. Keep the section name `signals:` and the stub header `transcript for signals only`: `extractSignals`, `stubNoise` and the `curated:` comparison work unchanged on old and new stubs; no migration of the 22 old stubs.
7. Keep the error classification at `bin/stub.mjs:106-112`, so outage, denial, interrupt and Bash `Exit code 1` are not counted as tool errors; `denied:` and the post-interrupt `user:` capture stay.
8. `agent-skills/curate/labels.md`, three edits (E6):
   - Special cases: a tool error line under a stub's `signals:` that shows harness or tool behaviour (a block, a disabled tool, a missing path or binary, a required alternative) is a `fact`; `line` = the stub line. A transient or one-off error is `drop` with a specific reason.
   - `infra-noise` narrows to a classifier outage or a transient tool error (timeout, network, retried and passed); not for a tool error showing harness or tool behaviour.
   - New drop reason `covered-by-log: <log file>:<line>`, valid only when that log line states the same error; a log line that only mentions the topic is a candidate source, not a drop.

## Stub schema

Before (`signals:` at SessionEnd or opencode turn end, when repeat >= 3, interrupts >= 3, wait >= 120s or outage + denials + errors >= 3):
```
signals:
- repeated <n>x: `<cmd, 100 chars>`     # up to 5
- classifier outage: <n>
- denials: <n>
- tool errors: <n>
  - <error line, 100 chars>              # up to 3, distinct
- interrupts: <n>
- longest tool wait: <n>s
```

After (`signals:` at SessionEnd or opencode turn end, when tool errors >= 1):
```
signals:
- tool errors: <n>
  - <error line, 160 chars>              # up to 3, distinct
```

Header, `session:` to `tool uses:`, `user:`, `denied:`, `bank writes:`, `assistant final:` and the `Curator:` line are unchanged.

## Scope

- Code: `bin/stub.mjs`; signal tests in `bin/stub.test.mjs`, `bin/stub-quality.test.mjs`, `bin/curate-pure.test.mjs`.
- Skill: `agent-skills/curate/labels.md` (decision 8).
- Spec and docs: `docs/spec/memory/curator.md`, `docs/spec/memory/adapters.md`, `docs/spec/memory/README.md`, `docs/map.md`.
- ADRs: 0033 and 0035 Status gets "amended by docs/proposals/2026-10-25-stub-signals-errors-only.md".
- Out of scope: `docs/overview/*.html` mention signals and will drift; separate change.

## Rejected

- Keep error text only for stubs without a log: loses all 3 finds (E5).
- Remove `signals:` entirely: loses E5 and the friction goal.
- Rename `signals:` to `tool errors:`: migration of 22 stubs and the `curated:` comparison for a naming gain.
- New label for tool errors: the existing `fact` label fits; the gap is mapping and drop rules (decision 8).
- Re-run curate on the 3 stubs before editing `labels.md`: a `fact` result shows the current pipeline can keep them, not that it always does.
