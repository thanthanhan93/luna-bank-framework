# Grill: ticket 01 reopen (condition 3 widened) and its ripple

The user reopened ticket 01 after the Syzon comparison and approved the widened definition (`../01-guard-conditions.md` Resolution, top).
The definition itself is settled by the user; this round grills its wording for checkability and the ripple into tickets 04, 05, 06 and the summary.
Process: `grilling-process.md` (round mechanics, stop rule, limits); the "not reopened" line there now means: the user's widened definition is not reopened.

User's intent (2026-11-01, translated): a guard is an entity that makes an instruction, an observation or a contract hold, instead of waiting for the LLM to remember it and drift; hook is the mechanism behind it; the original goal stays "a miss that keeps recurring after the agent was told"; observability hooks are not guards.

## Questions

**Q1 - Condition 3 wording.**
Approved text said "acts before harm ... before the guarded action takes effect"; the lead reworded it to "Acts before the next step. On firing, before the agent's next step, its effect either reaches the agent or its user, or itself produces the expected outcome."
Recommendation: keep the reword; "harm" is not checkable, "next step" is the anchor the old condition 3 already used and still separates pre-commit (in) from CI (out); a snapshot before the write and a formatter after the edit both land before the next step.

**Q2 - How the user learns of a silent fire.**
Recommendation: record only; every fire goes to the signal store and `bank guard list`; when fires run above the false-positive estimate the agent proposes review (a high count means the instruction text is not working).
No per-session banner: noise gets muted.

**Q3 - Who performs a self-producing effect (snapshot, silent rewrite, fix after the action).**
Recommendation: `check.mjs` stays pure (reads facts, returns a decision); the engine performs the declared effect (`effect: snapshot` with its paths, rewrite through `updatedInput`, fix as a declared command).
Gain: fixtures run with no real side effect; a guard cannot write arbitrary files. Cost: each new effect kind is framework code.

**Q4 - Message for a silent effect.**
Ticket 05 says "message as body"; tickets 06 and the summary say "every message carries the guard id".
Recommendation: the message body is required for effects that reach the agent or user and optional for silent effects; the guard id is carried by every fire record, so `list` and `show` still name what fired; the review criterion "message states behaviour and reason" applies only where a message exists.

**Q5 - Fail mode for a silent effect.**
Recommendation: decision 7 holds unchanged: a snapshot or rewrite that fails lets the action proceed, the failure is recorded and reported once per guard per session.

**Q6 - Syzon ideas into the proposal.**
Recommendation: (a) the add preview gains one line "competing cause and the fact that tells them apart" (Syzon §1.3); (b) mutation test as a planning item: `bank guard add` mutates `check.mjs` (or the `match` pattern) and requires the failing fixture to catch each mutation (Syzon §7.1).
Both go to ticket 06, not the definition.

**Q7 - Ripple edits already made.**
`../01-guard-conditions.md` (definition, purpose, effects list, neighbours, scenarios, Rejected), `../04-moments-and-effects.md` (superseded note, silent-effects row), `../map.md` line 28, `summary-for-user.md` status row.
Recommendation: these are complete except the edits Q3-Q6 imply in 04, 05, 06 and the summary.

Reply per question: `Qn: agree | disagree | amend`, own answer, reason in at most 3 lines; then `Missing:` big questions not asked (any contradiction the widened definition creates elsewhere in the six tickets, map or summary).

## Round 1

### Reviewer (sonnet)
- Q1 amend: "the expected outcome" -> tie to the behaviour; old "before the action takes effect" contradicted the formatter-after-edit row; user confirms the reword.
- Q2 amend: fire count measures activity, not effectiveness, for silent effects; record effect result; review on failed count, not the false-positive estimate.
- Q3 amend: "cannot write arbitrary files" is false (`check.mjs` and a fix command are trusted code); keep testability; add a live-effect check at add.
- Q4 agree (body optional for silent); add preview line "agent-visible".
- Q5 agree; list the silent rewrite as UNVERIFIED too.
- Q6 (a) agree, "n/a" for user-order witness; (b) disagree: backlog, auto-mutation contradicts Syzon §7.3.
- Q7 amend: stale lines 04:19, 04:42-43, 06:55, summary:33, 42-43, Resolution boilerplate.
- Missing: map.md "never created up front" vs user-order admission; snapshot retention/privacy/orphan; silent effects on opencode/pi unverified; rtk vs silent formatter boundary.

### Red-team (opus)
- Q1 amend: "outcome of that behaviour"; snapshot timing goes to the add test.
- Q2 amend: for silent effects a fire is the miss; expected fire rate stated at add, reported via `bank check` / session start.
- Q3 amend: drop the arbitrary-write claim; fix fixtures run the command in a temp dir.
- Q4 amend: body always required, delivered only by effects that reach the agent; fire record carries outcome evidence by digest.
- Q5 agree; snapshot is the first candidate for `on-error: closed`.
- Q6 (a) agree; (b) planning item, shown not gating; `match` and `check.mjs` only.
- Missing: `log-stub` ambiguous (fires on "no log", writes a substitute; terminal event has no next step); signal now fails 1, not 3; recover vs snapshot term; stale summary/06 lines; map.md "never created up front".

### Lead resolution, round 1
- Q1: "the outcome of that behaviour" (both); reword flagged for user confirmation in 01 and the summary.
- Q2: effect result `changed | unchanged | failed` with digest evidence; expected `changed` rate at add; `bank check` / session start report once over the rate; `failed` reported like an error (reviewer + red-team merged).
- Q3: arbitrary-write claim dropped; self-performed effects tested in a temp dir (both).
- Q4: body always required, delivered only by effects that reach the agent (red-team: keeps `show` readable, 05 unchanged in substance); preview line "agent sees the fire" (reviewer).
- Q5: kept; snapshot named first `on-error: closed` candidate; silent rewrite added to UNVERIFIED.
- Q6: (a) taken with "n/a"; (b) planning item, shown not gating (red-team; reviewer's backlog differs only in where it is written down).
- Missing taken: map.md line amended; snapshot copies outside the bank, bounded retention, outlive `remove`; opencode/pi silent effects UNVERIFIED; rtk row (fails 1: token goal, not an agent behaviour); signal now fails 1; terminal event: next step is the next session's first step; `log-stub` Out on 3 (placeholder is not the log), lead verdict pending user; "snapshot" is the effect name, "recover" Syzon's role; 06 "does not fire"; stale summary/06/04 lines edited; reopen pointers added to 04/05/06 Resolutions.

## Round 2

Both critics re-read the round 1 edits; both returned amends and Missing items (no dissent between them).

### Lead resolution, round 2
- rtk: reason made checkable (`~/.claude/RTK.md` "run commands normally": no instruction asks the agent for the rewrite; fails 1).
- Signal vs `log-stub`: signal fails 1 (recording is no behaviour the agent owes); `log-stub` passes 3 (`context.mjs:47-48` shows the stub count to the next session), so its verdict moved to fails 1 (serves /curate, `log-stub.mjs:28-30`); both pending the user.
- 01 status line names the two pending items.
- `changed` rate: only for fix and silent rewrite, defined as a share of fires; no session banner, review proposed by the agent; a snapshot reviews on `failed` only.
- Escalation: remind to block, or silent to announced or block; a silent guard escalates on its `changed` rate.
- Fixtures: decision fixtures need no side effect; the self-performed effect is tested in a temporary directory at add (contradiction removed).
- Snapshot copies: `show`, or the removal record after removal, names where they are.
- map.md lines 28 and 32 aligned with the new condition 3 and "delivered message and fire record".
- `add --import`: an imported self-effect hook is declared as a check whose declared effect the engine performs.
- Overlap lint and run-time rule extended to two fix guards whose `match` can hit one file.
- Permission decisions: if a Claude Code rewrite needs `allow`, the rewrite effect is not built there until settled.
- 06 `list` gains `changed` and `failed` columns for silent guards; `show` gains "agent sees the fire".
- summary-for-user.md aligned (status line, preview, list columns, signal, waiting items 2 and 3).

## Round 3

### Reviewer (sonnet)
- 5 amends, no Missing: "two items" should be three (01:3, summary:12); 06 `add --import` contradicts 05 "who performs"; `log-stub.mjs:28` blank, cite `:29`; `ledger.mjs:28` should be `:14`; 01 row "placeholder" stale.

### Red-team (opus)
- 9 amends: violation dashboard is an owed behaviour's record, so it fails 3, generic telemetry fails 1 (split the row); conditional sync is a guard only when the agent is expected to sync (protocol "`bank sync` pushes"); `log-stub` also fires on tool-error signals (gate `:159`); 06 `add --import` vs 05; escalation on `changed` rate only for fix and silent rewrite; `failed` belongs with errors in 06 removal proposals, not review prompts; three pending items; silent formatter row needs "enforcing a formatting instruction"; silent-effects line sits under "Neighbours (not guards)", move to Settled.
- No hook found that the conditions misclassify against the user's intent.

### Lead resolution, round 3
- All 14 taken (overlap merged): 01 status and summary say three items; signal row split (telemetry fails 1, violation dashboard fails 3); infra conditional-task line; `log-stub` cites `:29-30` and gate `:159`, fires on no log or tool-error signals, row says "stub"; silent-effects line moved to Settled; formatter row qualified; 04 escalation limited to fix and silent rewrite; 06 `failed` moved to removal proposals beside check errors; 06 `add --import` declares the effect, engine performs and records; 06 ledger cite `:14`.

## Round 4

- Red-team (opus): no amend, no Missing; signal split and conditional-infra line hold on the conditions alone; citations verified.
- Reviewer (sonnet): 1 amend: `failed` still called a review prompt at 04:37 and summary:44, :80 while 06:62 makes it a removal proposal.
- Lead: taken; all three now say a `failed` effect is handled like a check error (fix or remove).

## Round 5

- Reviewer (sonnet) and red-team (opus): no amend, no Missing. Grilling of the reopen ripple ends here; three items wait for the user (summary-for-user.md "After the reopen").
