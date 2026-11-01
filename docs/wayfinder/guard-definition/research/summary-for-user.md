# Summary for the user: guard map, proposed answers

Grilled while you were away, with a reviewer session (e4) and a red-team session (70), per `grilling-process.md`.
Every topic ended with no dissent left between the critics; items waiting for you are listed under "After the reopen of ticket 01".
Grilled in 7 rounds until both critics raised no amend and nothing missing on the written Resolutions (`grill-round3-resolutions.md`); tickets 02, 04, 05, 06 are closed. The ten user-only decisions below were settled per recommendation on your delegation (user 2026-11-01 "ko hỏi tôi tới khi chốt hết 6 topic trong map"); reopen any by number.
Nothing is committed; no protocol, glossary or proposal file was touched.

## Status of the six tickets

| Ticket | State | Where |
|---|---|---|
| 01 Guard conditions | reopened by you 2026-11-01 and the widened definition approved (condition 3: a guard may produce the outcome itself, so a snapshot is a guard); ripple grilled in `grill-01-reopen.md`; the three reopen items are confirmed by you, see "After the reopen" | `../01-guard-conditions.md` |
| 03 opencode before-tool block | closed | `../03-opencode-before-tool-block.md` |
| 06 Lifecycle | closed (7 rounds, delegated) | `../06-guard-lifecycle.md` Resolution |
| 05 Declaration and storage | closed (7 rounds, delegated) | `../05-guard-declaration-and-storage.md` Resolution |
| 04 Moments and effects | closed (7 rounds, delegated) | `../04-moments-and-effects.md` Resolution |
| 02 Reminder experiment | closed (delegated) | `../02-reminder-experiment.md` Resolution |
| Proposal shape | closed (delegated) | `../map.md` "Proposal shape" |

## How the management works, in one pass

**Proposing.**
The agent proposes a guard when you correct the same behaviour twice in one session, or when log lessons show an earlier miss; /curate proposes too, as a fourth outcome beside rule, skill and skip.
The witness is a lesson line with your quote, or your order.
The proposal is a fixed preview: behaviour, witness, parent instruction, event and fact read, effect, whether the agent sees the fire, message, a failing test case built from the real miss, a normal case, a false-positive estimate (or for a fix or silent rewrite the expected share of fires that change something), and one competing cause of the miss with the fact that tells them apart.

**Adding.**
You approve the guard and its tests; `bank guard add` refuses without a witness or with a failing test.
Only `add` and `edit` write guards; nobody hand-edits them.

**Presenting.**
`bank guard list` is one table row per guard (behaviour, effect, runs, fires, errors, last fire, what still covers the behaviour if it is removed; for a silent guard also `changed` and `failed`); `show <id>` prints the full block.
Every delivered message and every fire record carries the guard id, so you always know what fired; a silent guard (snapshot, silent rewrite, fix after the action) is found through `list`.

**Removing safely.**
You remove, or the agent removes on your order.
Guards share no code and no state, and one dispatcher per event reads them at run time, so removing one edits no harness config and touches no other guard.
`remove` warns about other guards on the same event, prints the coverage line and reruns the other guards' tests; it keeps a removal record (declaration, reason, lessons) that `add` can restore and /curate reads so it does not re-propose the same thing.
If a guard misbehaves, `bank guard remove` in your own terminal always works, since guards fire only on the agent's work.

**Signal.**
Each guard counts runs and fires and records each fire and each error (time, session, event, fact by name never value, effect, CLI, duration, version); a broken check is recorded and reported at once.
Effectiveness and noise are read from these counts; the agent proposes review when errors appear, when fires run above the estimate, or when misses continue after the guard.
A silent guard's misses leave no lesson, so each of its fires records whether it changed something (`changed`, `unchanged`, `failed`); for a fix or silent rewrite, review is proposed when `changed` runs above the rate stated at add (a snapshot changes on every fire, so it has no rate); for any silent guard, a `failed` is reported like a check error, with a proposal to fix or remove it.

**Storage.**
One folder per guard, `guards/<scope>/<id>/` (declaration, optional check script, fixtures); signal files per session under `work/<project>/guards/`.
One declaration serves Claude Code, opencode and pi; a guard does not run on a CLI that lacks its event or effect, and `show` says so.

## Decisions only you can make (settled per recommendation on delegation)

1. **Who removes:** you, or the agent on your order; otherwise the agent only proposes.
2. **When the agent proposes removal:** when you say the behaviour is no longer expected, or the check errors; "no fire for a long time" is only a review prompt, since a guard may work by being there.
3. **/curate proposes guards:** yes, as a fourth outcome beside rule, skill and skip.
4. **Instruction text after a guard exists:** it stays; you may shrink it later once the signal shows the guard works.
5. **Fifth bank layer `guards/<scope>/`:** yes; the price is a layer-list code change, the glossary "four layers" line and an amendment to ADR 0032.
6. **Check scripts in the bank:** allowed (`check.mjs` beside the declaration), trusted like any bank write, assuming your bank stays private and single-writer; the alternative is data-only matchers (tool, path, regex) in the first build.
7. **When a guard's check or the dispatcher fails:** the action goes ahead (fail open) and the failure is recorded and reported; a fail-closed option waits until a guard needs it. Cost: a secret-blocking guard lets the content through while broken.
8. **CLI lacking the moment or effect:** the guard does not run there, `bank check` warns and `show` marks it uncovered; no automatic substitute effect.
9. **Reminder experiment:** does not gate the proposal; it runs in planning to pick the first guard's effect.
10. **Proposal shape:** one proposal (definition, lifecycle, storage contract, moment table); the engine goes to planning. The agent holds the definition through a short glossary entry and a protocol `## Guards` section; the table lives in a spec file.

## Unverified facts carried into planning

- Whether your `!` commands inside Claude Code fire PreToolUse hooks (the escape hatch does not depend on it).
- Whether a hook's `ask` still prompts under bypass-permissions mode (treated as block until checked).
- Which `session_id` a Claude Code subagent's hook input carries.
- Whether a Claude Code rewrite (`updatedInput`, announced or silent) works without a permission decision.
- Whether opencode and pi support silent effects (rewrite, after-tool fix); only block is verified there.

## Late changes from rounds 3-7

- **Dispatcher always writes a line** on an event that has guards for the running CLI, so a dead dispatcher is detected by a missing line without false alarms.
- **Removed versions are kept** per declaration hash, so restoring after several removals loses nothing.
- **Several guards on one event:** block beats ask beats the rest, messages joined with guard ids; two rewrites of one input never apply together (the action runs unchanged and an error names both guards); the lint only warns "may overlap".
- **Imported hand-made hooks:** `add --import` takes over a hook into the engine and tells you which registration to delete by hand.

## After the reopen of ticket 01

- **Silent guards:** a snapshot, silent rewrite or fix after the action is a guard; it never messages the agent, so each fire records its effect result and `list` shows it; the add preview says whether the agent sees the fire; a fix or silent rewrite states an expected `changed` rate; any `failed` effect is handled like a check error (fix or remove).
- **Effects run by the engine:** the check only decides; the engine performs the declared effect, so decision tests need no side effect; a self-performed effect is tested in a temporary folder at add.
- **Snapshot copies** live outside the bank (never synced, may hold secrets), with bounded retention; a snapshot guard is the first candidate for fail-closed.
- **Syzon ideas taken:** the add preview names one competing cause of the miss and the fact that tells them apart; mutation testing is a planning item, shown but not gating.
- **Confirmed by you 2026-11-01:**
  1. Confirmed ("1 .đồng ý"). Condition 3 wording: you approved "acts before harm, before the guarded action takes effect"; grilling changed it to "before the agent's next step ... or itself produces the outcome of that behaviour", because harm cannot be checked and the old wording ruled out a formatter after the edit.
  2. Confirmed ("2. đồng ý"). `log-stub` is not a guard: it fires when the session wrote no log (or on tool-error signals), but what it writes serves /curate's triage, not the log the protocol asks the session to write (fails condition 1, no behaviour the agent owes).
  3. Confirmed ("đôn gf ý telemoery là observability"). Telemetry hooks: still not guards, but the reason changed from condition 3 (acts too late) to condition 1 (no behaviour the agent owes); a violation dashboard, which counts misses of an owed behaviour, still fails condition 3 (read later, not the behaviour's outcome).

## Working files

Per topic, the questions, every critic verdict and each resolution round: `grill-06-lifecycle.md`, `grill-05-storage.md`, `grill-04-moments.md`, `grill-proposal-shape.md`; rounds 3-7 on the written Resolutions: `grill-round3-resolutions.md`; the ticket 01 reopen: `grill-01-reopen.md`.
