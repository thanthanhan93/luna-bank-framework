---
label: wayfinder:grilling
status: closed
priority: 2
assignee: user + main session
blocked-by: []
---
# Guard lifecycle

## Question

How is a guard managed from birth to removal?
Who proposes it (user, /curate from observed repeated failure) and who approves it.
How guards are listed and linted (`bank check`).
How one is disabled, and when it is removed back to text only (instruction dropped, or no fire for a long time).

## Round 1 (user 2026-11-01)

- **Scope:** lifecycle covers untagged (bank-managed) guards; `framework` guards change through PRs, `harness` guards are only recorded.
- **Proposal and approval:** the user decides to add a guard; the agent proposes from observation in a session or from its own analysis of past sessions. The aim is an agent that holds the Guard definition, so user and agent work from the same idea.
- **Admission:** a witness in `source:` - at least two recorded misses while the instruction was in the prompt, or a user order in its place (behaviour that must hold with no failure yet).
- **Review criteria (shown, not gating):** message states behaviour and reason; machine check preferred, a model-judged check says why; false-positive estimate for "may apply" checks.
- **Test before enabling:** fires on the failing case, does not fire on a normal case.
- **Management:** guards are presented in a fixed format so the user can decide on removal; an interface retrieves a guard's information and removes it safely; user or agent may remove, without breaking other guards.
- **Signal:** each guard leaves a signal, as evidence of effectiveness and of bugs.

Open questions for the rest of the map: `research/remaining-questions.md`.

## Inputs from ticket 01

- Definition: `01-guard-conditions.md` Resolution. Repeated failure while the instruction was in the prompt is an admission criterion here, not a definition condition.
- Admission candidates moved out of the definition: prefer a machine check (deterministic, testable, no token cost per event); the message states the behaviour and why (a bare deny is a low-quality guard, still a guard); false-positive rate of "may apply" checks (`turnNudge()`, diacritic check on short or code-only replies).
- Owner tags: `framework`, `harness`, none; only untagged guards are bank-managed (proposed, approved, removed).
- Syzon (`syzon-system/extracted/hooks-kit/claude-hooks-kit/QUY_TAC_TAO_HOOK.md`): hook directly for a rule that must hold unconditionally, no failure needed (§1.1); text rule drifting with measured evidence (§1.2); name the symptom, one competing cause and the measurement before adding (§1.3); a guard not mutation-tested is not a guard yet (`memory/.../feedback_mutation_test_every_new_guard.md`); log every run including silent ones, so "nothing to block" differs from "never ran" (§4); removal: unhook, keep the file, record the reason in a catalog with one row per hook (§9); moving a rule out of the prompt into a matched hook saves tokens (`Hook_PromptKeywords.ps1`).

## Resolution

Settled by the lead on the user's delegation (user 2026-11-01 "ko hỏi tôi tới khi chốt hết 6 topic trong map"; "grilling tới khi nào ko còn câu hỏi, chốt 6 topic và dừng lại. tôi quyết đinh sau đó"), grilled until a round where both critics raised no amend and nothing missing (round 7, `research/grill-round3-resolutions.md`); user-only decisions taken per recommendation, listed in `research/summary-for-user.md`; the user may reopen any.

Grilled in three rounds with a reviewer and a red-team session (`research/grill-06-lifecycle.md`); no dissent left.
Ticket 01 reopen ripple (silent effects) grilled in `research/grill-01-reopen.md`.
Scope: untagged (bank-managed) guards.

- **Interface:** guards change only through commands: `bank guard list`, `show <id>`, `add`, `edit <id>`, `remove <id>`.
  `add` and `edit` are the only writers; the agent hands them the declaration and never edits stored files.
  `edit` keeps the id and the signal history, and covers an effect change (remind to block).
- **Add path:** the agent proposes with a fixed preview: behaviour, witness, parent, event and fact, effect, whether the agent sees the fire (a silent rewrite or fix leaves the agent with a wrong picture of its input or file), message, the two test cases, false-positive estimate or, for a fix or silent rewrite, the expected `changed` rate (share of fires that change something), and the competing cause: one other explanation of the miss and the fact that tells them apart (Syzon `QUY_TAC_TAO_HOOK.md` §1.3; "n/a" for a user-order witness).
  The user approves the guard and its tests.
  Fixtures assert the decision; for an effect the guard performs itself, the failing case also runs the effect in a temporary directory and asserts its result (a snapshot copy predates the write; the fix command leaves the expected file; a rewrite yields the expected input).
  Mutation testing (Syzon §7.1) is a planning item, shown but not gating: it applies to `match` and `check.mjs` only, and mutations are chosen by meaning, not generated (§7.3).
  The failing case reproduces the event the witness miss describes, staged as a fixture (state or network the check reads is staged too); the quote is the evidence.
  `add` refuses without a witness or with a failing test.
- **Who proposes:** a session, when the user corrects the same behaviour twice in it or log lessons show a prior miss; /curate, with a fourth outcome "guard" beside rule, skill and skip.
  Witness: `Lessons:` or `Failures:` lines with a user quote, or a user order (`CORRECTS` lines are not witnesses).
  Grouping lessons into one behaviour, and whether the instruction was in the prompt, are the drafter's judgement, stated in the proposal; past-session rule loading is not recorded, so it is not a gate.
- **No disabled state:** `remove` is the off switch.
  A failing check or dispatcher fails open (fail-closed deferred, ticket 04) and is recorded.
  Every delivered message and every fire record carries the guard id, so the user knows what to remove; a silent guard is found through `list`.
  Escape hatch: guards fire only on agent-work events, so `bank guard remove` in the user's own terminal always works.
- **Who removes:** the user, or the agent on the user's order; otherwise the agent proposes.
  A guard that errors is reported to the user once per session; every error is recorded.
- **Removal proposals:** the user says the behaviour is no longer expected; check errors or, for a silent guard, a `failed` effect (fix or remove).
  Review prompts only: no fire for a long period; the parent instruction dropped; fires/runs above the add-time false-positive estimate (checks that may misfire); for a fix or silent rewrite, `changed` above its expected rate (ticket 04).
- **Presentation:** `list` prints one table row per guard: id, behaviour, effect, runs, fires, errors, last fire, coverage after removal; for a silent guard, `changed` and `failed` counts too.
  `show` prints the full block: those plus witness, parent, event and fact, whether the agent sees the fire, message, scope, created, tests, counts split by declaration version.
  Coverage after removal: the parent instruction still present, or nothing left (parent is a bug or a user order, or the text is gone).
- **Safe removal:** declarations share no check code and no state, and one bank-owned dispatcher per event reads them at run time, so removing one edits no harness config and no other guard.
  `remove` warns when another declaration names this id, lists other guards on the same event (their effect may now show), prints the coverage line, and reruns the remaining machine-check tests.
  Tests run at add, edit and remove, not on every `bank check`; a model-judged guard's test runs at add and edit only and is flagged "not rerun".
- **Removal record:** kept in the guard store: the full declaration, tests, reason class (`not-expected`, `check-wrong`, `noisy`), reason line, date, who, and the lessons it was proposed from.
  `add` restores from it.
  /curate reads it before proposing: `not-expected` blocks re-proposal of the behaviour; `noisy` and `check-wrong` block only the same lessons and allow a fixed check.
- **Signal:** per guard, record kinds: run counts, fire, error, cap (continue bound hit), relay pending or delivered; the fact is kept by name or pointer, never its value; fields per record are in ticket 05.
  Records are append-only and written by the engine, so a crashing check is recorded; a dead dispatcher is detected by its absence (ticket 05).
  Only engine-run guards leave a signal.
- **Unowned hooks:** hand-made guards (a bare `settings.json` deny, a repo pre-commit) are guards by definition but outside management.
  `bank check` reports unowned hook registrations in bank-known harness configs (framework `hooks/hooks.json` excluded; permission rules as a count only); `add --import` writes a declaration for one, so the engine runs it and it gets a signal (an imported hook that performs its own effect, such as a snapshot script, is declared with the effect it performs, such as `effect: snapshot` and its paths; the engine performs and records it), and tells the user which registration to delete by hand (bank commands never edit harness config); import needs a witness like any add, usually a user order.
- **Instruction text:** stays unchanged once a guard exists; the user may shrink it later.
- **Declined drafts:** a guard draft the user declines or the drafter skips is recorded so /curate does not re-propose it from the same lessons (planning: a `guard` layer in the decision ledger, `bin/entity/ledger.mjs:14`).
- **Routed:** storage, id rules, scope, signal retention to ticket 05; per-CLI effect lint and fail-open per effect to ticket 04.
