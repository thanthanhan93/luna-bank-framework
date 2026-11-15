# Knowledge READ and WRITE instruction proposal

## Problem

A session researched 9router web fetch but saved a knowledge note only after the user requested it.
`protocol/protocol.md` already says to write verified facts that pass the knowledge test, but does not make the handoff from research or other fact discovery explicit.

## Proposed changes

In `protocol/protocol.md` under Knowledge Read, add:

> Before researching, debugging, designing, or evaluating an entity or tool, search the knowledge bank for relevant notes and read the hits needed for the task.
> Treat notes as leads and re-check claims when freshness or correctness matters.

Replace the verified-fact instruction under Knowledge Write with:

> Whenever work reveals a verified fact, including through research, documentation, user input, debugging, tests or benchmarks, assess it against the knowledge test in `knowledge.md`.
> If it passes, write it now: update the relevant existing note or create an atomic note, cite its source, and tell the user the path.
> If it does not pass, record it in the session log's `Facts:` when useful.
> When a read-only subagent reports a fact, the main session assesses and records it.

In `protocol/knowledge.md` under The knowledge test, clarify the dated-event example:

> A dated result is a fixed historical claim, but its date alone does not make it worth a knowledge note.
> Apply all four conditions and consider whether it will help a future task.
> A test or benchmark result can qualify when its scoped result or conclusion remains useful and its evidence is re-checkable; routine pass/fail, short-lived measurements and task-specific snapshots belong in the log or a report.
> State the tested version, conditions and limitations needed to interpret a retained result.

## Rationale and limits

The knowledge test remains the sole owner of eligibility; the protocol triggers assessment rather than restating the test.
The source of a fact does not decide its value: a benchmark can produce a useful durable result, but a timestamp does not turn every measurement into knowledge.
The proposal does not require every result to become a note, nor does it require every note to be trusted without rechecking.

## Evidence

- `protocol/protocol.md`, Knowledge Read and Write.
- `protocol/knowledge.md`, The knowledge test and Where behaviour facts live.
- Session transcript `~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/e59b8f4d-dea2-4456-b924-80ee33417b20.jsonl`: user asks to save a note at line 509 and the note is written at line 571.
- `knowledge/luna-bank-framework/eval-live-2026-10-25-sonnet-x3.md`: an example of a dated eval result later invalidated.
