# Grill: ticket 06 lifecycle, round 2

Process: `grilling-process.md`.
Settled, do not reopen: Guard definition (`../01-guard-conditions.md` Resolution); lifecycle Round 1 (`../06-guard-lifecycle.md`): scope is untagged guards, the user decides to add, witness in `source:` (two recorded misses or a user order), review criteria shown not gating, test fires on the failing case and stays silent on a normal one, managed presentation and safe removal, a signal per guard.
Background and a first sonnet critique: `remaining-questions.md` sections A and E.
Storage location and file format belong to topic 05; here only the contract.

## L1. Interface
Recommendation: guards change only through commands, never by hand-editing: `bank guard list`, `show <id>`, `add`, `remove <id>`; `bank check` lints every declaration.
Why: one checked path is what makes removal safe for both user and agent; the backlog already works this way (`protocol/backlog.md`).

## L2. Add path
Recommendation: after the user approves a proposed guard, the agent writes the declaration with its test cases; `add` refuses unless the tests pass (fires on the failing case, silent on the normal one) and the witness is present.
Why: the test-before-enable rule from Round 1 needs a gate, and the agent writes so the user only decides.

## L3. Disable versus remove
Recommendation: no disabled state; `remove` is the only off switch, it records the declaration and the reason, and `add` can restore from that record.
Why: a disabled state is one more thing to list and lint; a fast recorded remove covers the crash case (a fail-closed check that blocks the user).

## L4. Who executes a removal
Recommendation: the agent removes only on the user's order; otherwise it proposes.
Why: symmetric with adding, and matches "delete on user order" for rules and notes in the protocol.

## L5. Review triggers (agent proposes review or removal)
Recommendation: two removal proposals - the behaviour is no longer expected (its instruction dropped), and a high override rate (the agent or user went against the guard after it fired). "No fire for a long period" is a review prompt only, since a guard may work by its presence.
Why: both removal triggers are checkable facts; "stopped recurring before the guard fired" is not measurable and is dropped.

## L6. Presentation for a removal decision
Recommendation: `show` prints one block per guard: behaviour, witness, event and fact read, effect, message, scope, created, runs, fires, overrides, errors, last fire, and coverage after removal (text instruction still present, or nothing left).
Why: these are the facts the user weighs; "follow-through after fires" is dropped unless it can be measured without reading transcripts.

## L7. What safe removal guarantees
Recommendation: each guard is one self-contained declaration that shares no check code and no state with another guard; `remove` warns when an instruction or another declaration names the guard, prints the coverage line, and runs the remaining guards' tests.
Why: "without breaking other guards" holds by construction if nothing is shared; the warnings cover the references that remain.

## L8. Removal record
Recommendation: each removal adds a line to the decision ledger (`curate/decisions.jsonl`) with the guard id, reason and date, so /curate does not propose it again from the same lessons.
Why: Syzon keeps a catalog row per removed hook (§9); the ledger is the bank's existing place for declined proposals.

## L9. Signal contract
Recommendation: per guard, counts of runs and fires, plus a record per fire and per check error (time, session, event, fact seen, effect); where it is stored is topic 05.
Why: counts tell "never ran" from "nothing to block"; fire and error records are the evidence of effectiveness and bugs the user asked for.

## L10. Agent proposes from observation
Recommendation: a session proposes a guard when it sees a second recorded miss of one behaviour; /curate gains a fourth outcome "guard" beside rule, skill and skip; the witness is log lessons with user quotes and `CORRECTS` lines (stub `signals:` are free text and cannot count misses).
Why: the user wants the agent to propose from observation or its own analysis of sessions.

## L11. Instruction text once a guard exists
Recommendation: the text stays unchanged; the user may later shrink or drop it once signals show the guard works.
Why: removing the guard later must leave the behaviour covered by its text (L6 coverage line).

## Round 2 verdicts

### Reviewer (luna-bank-framework-e4)
- L1 amend: commands only, and `add` is the writer: it takes the declaration from the agent (file or stdin); the agent never edits the stored file. Fixes a contradiction with L2.
- L2 agree, plus: the proposal shown to the user contains the failing and the normal test case; the user approves the tests too.
- L3 agree, plus: a check error fails open and is recorded in the signal; every firing guard's message carries its guard id (else the user cannot name what to remove).
- L4 agree: the user's order can go through the agent, so "user or agent may remove" holds.
- L5 amend: drop "override rate" (not observable for most effects; L9 records no outcome); removal triggers are instruction dropped, and fire rate (fires/runs) or error count high; "no fire for long" stays a review prompt.
- L6 amend: drop `overrides`, add fire rate; coverage needs an optional `instruction:` pointer; no pointer means "nothing left".
- L7 amend: drop "runs the remaining guards' tests" (nothing shared cannot change outcome; a runner is engine work, out of scope per map); keep two warnings (another declaration names this id; coverage line); drop "an instruction names the guard" (no convention).
- L8 amend: the decision ledger schema (`bin/entity/ledger.mjs:12-13,28-41`) allows only layers rule|note|skill, kinds new|edit|skip, and requires `claims`, `src`, `run`; a manual removal has no run. Routes: (a) add layer `guard`, skip reason `removed`, `claims` = triggering lessons; (b) no ledger line, the removal record is the record and /curate reads it. Real need: do not re-propose from the same lessons.
- L9 amend: counts agree; never store the fact's value (a secret-blocking guard would write the secret), only its name or a pointer; no shared mutable counter (parallel sessions, git-synced bank): append-only records or per-session counts in the stub.
- L10 amend: /curate "guard" outcome agree; a session proposes in-session only (user corrects the same behaviour twice, or log lessons show a prior miss); grouping lessons into one behaviour is the drafter's judgement, not a count; drop `CORRECTS` lines as a witness source (they correct notes and rules, `protocol/log.md:28`).
- L11 agree.
- Missing: fail-open and guard id in message; guard-to-instruction pointer; add-time presentation (behaviour, witness, event and fact, effect, message, tests, false-positive estimate); lint of a guard on a CLI that cannot do its effect (topic 04); guard id rules (unique slug).

### Red-team (luna-bank-framework-70)
- L1 amend: add `edit <id>`, keeping id and signal history (remove+add resets the evidence); define how `list` sees untagged guards made by hand (bare `settings.json` deny, repo pre-commit: In per 01 scenarios), or "one checked path" fails.
- L2 amend: the failing case is built from a witness miss (its quoted event), not invented by the agent (self-consistency only; bank rule "fixtures stage their evidence"); checks reading state or network need staged fixtures.
- L3 amend: a fail-closed guard on Bash also blocks `bank guard remove` run through Bash; needs an exit outside the guarded event; "add restores from the record" contradicts L8 (line holds no declaration).
- L4 agree; with the user away, an erroring guard is reported at once.
- L5 amend: removal triggers are "user says the behaviour is no longer expected" and check error rate; override is unmeasured and argues for escalating remind to block, not removal; "instruction dropped" is undefined for bug or user-order parents and conflicts with L11 shrink.
- L6 amend: `list` one row per guard (table), `show` the full block; coverage needs a `parent:` field (instruction path, or bug, or user order).
- L7 amend: "by construction" is false: guards share the registration file and maybe an engine; removing a deny can expose another guard on the same event; validate the registration rewrite with `bank check` and run remaining tests after the rewrite.
- L8 disagree: ledger is /curate's per-layer slices (glossary:43, `agent-skills/curate/SKILL.md:47`), no reader for a guard line; keep the removal record (declaration, tests, reason class, date) in the guard store; "check was wrong" must allow re-proposal.
- L9 amend: add per fire check duration and CLI (git-guard waits up to 5s); redact the fact; the engine, not the check, writes records (a crashing check cannot record its error).
- L10 amend: factual error, `CORRECTS` is not a witness (`protocol/log.md:28`); witness = `Lessons:`/`Failures:` with a user quote; a miss counts only if the instruction was loaded (rules can be shed by budget, `context.test.mjs:263`).
- L11 agree; conflicts with L5 "instruction dropped" (fixed by L5 amendment).
- Missing: inventory of hand-made untagged guards; scope per project/global and per CLI; escape hatch when a guard blocks management commands; effect change as a lifecycle step keeping history; signal retention and size.

## Lead resolution, round 2 (sent back for round 3)

Agreed by both, stands:
- **L4:** agent removes only on the user's order; an erroring guard is reported to the user at once.
- **L9 core:** counts of runs and fires; a record per fire and per error; the fact is recorded by name or pointer, never its value; append-only, no shared mutable counter.
- **L10 core:** /curate gains outcome "guard"; witness = `Lessons:`/`Failures:` lines with a user quote, `CORRECTS` dropped; grouping lessons into one behaviour is the drafter's judgement.
- **L11:** text stays; the user may shrink it later.
- **Override rate dropped** as a removal trigger and from `show` (not observable for most effects).

Resolved by lead (merging both amendments):
- **L1:** commands `list`, `show`, `add`, `edit`, `remove`; `add` and `edit` are the writers (declaration from the agent by file or stdin); `edit` keeps id and signal history and covers an effect change (remind to block). Hand-made untagged guards (open question R3-1 below).
- **L2:** the failing case is the witness miss's quoted event where one exists; for a user-order witness the agent writes it; both cases are shown to the user and approved with the guard; checks reading state or network take staged fixtures. `add` refuses without a witness or with a failing test.
- **L3:** no disabled state; a check error fails open and is recorded; every message carries the guard id; escape hatch: guards fire only on agent-work events, so the user's own terminal is never guarded and `bank guard remove` there always works (whether the user's `!` commands inside Claude Code fire PreToolUse is UNVERIFIED in the docs, hooks and interactive-mode pages; test when built).
- **L5:** removal proposals: the user says the behaviour is no longer expected; check errors (a bug: fix or remove). Review prompts only: no fire for a long period; parent instruction dropped (where `parent:` names one); fire rate unusual.
- **L6:** `list` one table row per guard (id, behaviour, effect, runs, fires, errors, last fire, coverage); `show` the full block (plus witness, event and fact, message, scope, parent, created, tests); a fixed add-time preview with the same fields plus the two test cases and the false-positive estimate (e4 Missing 3).
- **L8:** no decision-ledger line; the removal record stays in the guard store: full declaration, tests, reason class (`not-expected`, `check-wrong`, `noisy`), date, and the lessons it was proposed from; /curate reads it before proposing; `check-wrong` allows a re-proposal with a fixed check; `add` restores from it (fixes L3/L8 contradiction).
- **L9 additions:** per fire also CLI and check duration; the engine writes records, so a crash is recorded.
- **L10 additions:** a session proposes in-session when the user corrects the same behaviour twice in it, or log lessons show a prior miss; a miss counts only if the instruction was loaded (not shed by budget).
- **Routed:** guard id rules, scope per project/global and per CLI, signal retention: topic 05; per-CLI effect lint: topic 04.

Open for round 3:
- **R3-1 (L1):** hand-made untagged guards. Lead: they are guards by definition but outside lifecycle management until imported; `bank check` reports hook registrations no declaration owns as "unmanaged"; the user may import one (`add --import`) or leave it.
- **R3-2 (L7):** guarantee. Lead: declarations share no check code and no state; the registration file is generated from declarations, so `remove` rewrites it and `bank check` validates it and runs every remaining guard's tests after the rewrite; `remove` warns when another declaration names this id, lists other guards on the same event (their effect may now show), and prints the coverage line. e4 objected that a test runner is engine work; lead: the proposal states the contract, not a build, and the tests exist anyway from L2.

## Round 3 verdicts

### Reviewer (e4)
- Agree: L1, L3, L5, L6, L8, L9, R3-1 (limited, see below).
- L2 amend: the witness is a `Lessons:` line (quote plus lesson), not a payload: "the failing case reproduces the event the miss describes, staged as a fixture; the quote is the evidence".
- L3: the plain user terminal is the exit either way; `!` behaviour UNVERIFIED.
- L8: state /curate reading the removal record as a contract line (new consumer).
- L10 amend: "instruction was loaded" is not verifiable for past sessions (budget shedding computed at session start, `bin/feature/context.mjs:62`, logged nowhere; `bin/feature/check.mjs:121` warns on current state only); a drafter check against the current state, not a gate.
- R3-1: "unmanaged" limited to registrations `bank check` can read (bank-known files such as `settings.json` hooks); no promise of a full pre-commit inventory; `add --import` is contract only; depends on topic 05 registration design.
- R3-2 amend: model-judged checks have no deterministic test: rerun only machine checks at `bank check`/`remove`; a model-judged guard's test runs at `add` and `edit` only, flagged "not rerun".
- Missing: none.

### Red-team (70)
- Agree: L2, L6; L3 escape hatch.
- L1 amend: each signal record carries the declaration version (hash); `show` splits counts by version, so the user sees whether an edit fixed the noise.
- L3 amend: fail-open is the default only; per guard or per effect is topic 04 C2 (a secret-blocking guard must not let the key through on error).
- L5 amend: "fire rate unusual" needs a baseline: fires/runs above the add-time false-positive estimate prompts a review.
- L8 amend: re-proposal block by reason class: `not-expected` blocks by behaviour; `noisy` and `check-wrong` block only the same lessons and allow a fixed check.
- L9 amend: signal holds only for engine-run guards; tie to R3-1.
- L10 amend: "instruction was loaded" is not in any log; the drafter judges and says so, or the stub records shed rules.
- R3-1 amend: report "unowned hook registrations", not "unmanaged guards" (guard or infra hook is a judgement); exclude framework `hooks/hooks.json`; permission rules as a count only; `add --import` wraps the guard so the engine runs it.
- R3-2 amend: generating the user's `settings.json` clobbers hand-made entries and goes stale across machines; one bank-owned dispatcher per event reads declarations at run time; remaining tests run on add, edit, remove only, not every `bank check`.
- Missing: none.

## Lead resolution, round 3 (final)
No disagreement held by either critic; all amendments are compatible and are taken.
The result is written as `## Resolution (proposed, pending user)` in `../06-guard-lifecycle.md`.
The dispatcher (R3-2) matches `grill-05-storage.md` S7, drafted before this reply.
