# Grill: ticket 05 declaration and storage, round 1

Process: `grilling-process.md`.
Settled, do not reopen: Guard definition (`../01-guard-conditions.md` Resolution); lifecycle (`../06-guard-lifecycle.md` Round 1 and `## Resolution (proposed, pending user)`): commands as the only writers, add gate with staged fixtures, no disabled state, guard id in every message, removal record with reason class read by /curate, signal records (with declaration version) written by the engine, one bank-owned dispatcher per event, `parent:` pointer.
Routed here from 06: id rules, scope per project/global and per CLI, signal retention.
Background: `remaining-questions.md` section B, and its sonnet critique (merge B4 with C4, cut B6).
The engine is out of scope (`../map.md`); this topic fixes the stored contract an engine would read.

## S1. Where guards live
Recommendation: a fifth bank layer, `guards/<scope>/`, scope by folder as for rules and knowledge.
Why: guards are bank-managed, scoped, and have their own lifecycle; `curate/` (the sibling-folder option) holds a process's state, not entities with scope.
User-only decision (remaining-questions B1).

## S2. One guard, one folder
Recommendation: `guards/<scope>/<id>/` holds `GUARD.md` (frontmatter declaration plus the message), optional `check.mjs`, and `fixtures/` (failing and normal event payloads plus any staged state).
Why: a self-contained folder makes `remove` a move and restore a move back, and it carries its own tests; same shape as learned skills (`skills/<scope>/<name>/SKILL.md`).

## S3. Declaration: data first, a check script only when a matcher cannot express the fact
Recommendation: frontmatter `match:` names the fact and a matcher (tool name, path glob, regex on command or content, a count); `check.mjs` is allowed when the fact needs code (transcript reading, git state, a model judgment); exactly one of the two.
Why: facts range from a tool name to a transcript (01 scenarios); data alone cannot express all, a script for each loses lintability.

## S4. Declaration fields
Recommendation:
- `id` (= folder name), `behaviour` (one line), `parent` (instruction path, or `bug`, or `user order`), `source` (witness, same forms as a rule's `source:`), `created`;
- `event` (canonical name, see S6), `match` or `check.mjs`, `effect` (from the open list), message as the body (states the behaviour and its reason; the engine prefixes the id);
- `false-positive` (estimate, only for a "may apply" check), `cli` (optional: restrict to listed CLIs).
Scope comes from the folder; no owner tag (bank guards are untagged by definition).
Why: each field feeds a need: `list`/`show` (behaviour, effect, parent for coverage), add review (source, false-positive), engine (event, match, effect, message).

## S5. Id rules
Recommendation: slug of the behaviour, unique across all scopes and across the removal records (one namespace, so `remove <id>` and the message prefix are unambiguous); `add` refuses a taken id and offers restore when it matches a removal record.

## S6. Cross-CLI
Recommendation: one declaration per guard with a canonical event name; adapters map it per CLI; `bank check` warns per CLI when the event or effect is not available there (lint detail in topic 04); the `cli` field narrows a guard on purpose.
Why: block works on all three CLIs (ticket 03); one declaration per CLI triples every edit and splits the signal.

## S7. Registration: one dispatcher per event, declarations as data
Recommendation: the harness registration (`hooks/hooks.json`, the opencode and pi adapters) holds one guard dispatcher per event, shipped with the framework; it loads the declarations for that event; adding or removing a guard never edits a registration file.
Why: guards share no registration entry and the user's `settings.json` is never rewritten, so removal edits no harness config and a removal synced from another machine takes effect there at once (06 Resolution, Safe removal); the dispatcher is the engine, which the proposal names but does not build.

## S8. Removal record
Recommendation: `remove` moves the folder to `guards/<scope>/.removed/<id>/` and adds `removed:` frontmatter: date, by (user, or agent on user order), reason class (`not-expected`, `check-wrong`, `noisy`), reason line, and the lessons it was proposed from; `add --restore <id>` moves it back; `list` and the dispatcher skip `.removed/`.

## S9. Signal store
Recommendation: per-session append-only files in the work layer, `work/<project>/guards/<YYYY-MM-DD>-<sid8>.jsonl`, one line per run batch, fire and error, each carrying the declaration version (hash of `GUARD.md` plus `check.mjs`); `bank guard show` aggregates; retention: /curate folds files older than its run into per-guard totals (one writer, one commit) and deletes them.
Why: no shared mutable counter (parallel sessions, git-synced bank); the work layer is disposable state; per-tool-call runs would grow the bank without folding.

## S10. Instruction held outside the bank
Recommendation: guardable wherever the text lives; `parent:` takes any path (`~/.claude/CLAUDE.md`, a repo file) or `bug` or `user order`; the coverage line reports whether the parent path still exists.
Why: the source is not a definition condition (01 Settled); moving text into the bank first adds a step no need asks for.

## S11. Framework and harness guards in `list`
Recommendation: `list` shows bank guards; `list --all` adds the `framework` guards read-only from a table the framework ships, marked "changes via PR"; `harness` guards and hand-made hooks appear only as "unmanaged" from `bank check` (06 R3-1).
Why: the user sees every guard that steers the agent without the lifecycle reaching code it does not own.

## Round 1 verdicts

### Reviewer (e4)
- Agree: S2, S6 (payload gap, see Missing 3), S8 (every bank walker skips `.removed/`).
- S1 agree (user-only), state the price: `bin/entity/layers.mjs:7-18` (`LAYERS`, `KINDS`, serve tabs), glossary "four layers" claim; precedent `skills/<scope>/<name>/` lint (`skill.mjs:9`).
- S3 amend: fix the matcher set to what 01 scenarios need: tool name, path glob, command regex, content regex; counts need state, so `check.mjs`.
- S4 amend: required `fact:` naming the fact read in both modes (signal records the fact by name; feeds show and preview).
- S5 amend: unique across live guards only (a fixed re-proposal reuses the behaviour slug); removal folders `.removed/<id>-<date>/`, `--restore <id>` takes the latest; length cap like backlog `ID_MAX`.
- S7 amend: `hooks/hooks.json:92-98` registers PreToolUse for `Bash` only; a dispatcher needs a broad matcher, so every tool call spawns `node bank.mjs`; contract: exit at once when no guard matches, own timeout.
- S9 amend: aggregate runs per session per guard, flushed with each fire or error and at session end (crash undercounts); `global` guards aggregate across `work/*/guards/`; drop folding (small single-writer files, revisit on volume).
- S10 amend: "path exists" does not prove the line exists; a parent outside the bank is machine-specific; coverage for it is the user's call.
- S11 amend: drop `list --all` and the shipped framework table (drifts from code, no stated need); keep `bank check` unowned report.
- Missing: (1) trust of `check.mjs`: executable bank content is new, the bank is git-synced; preview shows the code, `bank check` flags a changed hash with no approval; (2) dispatcher failure contract: missing binary, timeout, broken declaration fail open and record; (3) canonical event payload across CLIs (topic 04); (4) signal for project-less sessions; (5) concurrent adds of one id produce a merge conflict, acceptable.

### Red-team (70)
- Agree: S1, S5 (same-id adds on two machines abort `bank sync` rebase, `sync.mjs:136-141`: visible, rare), S7 with risks: (a) broad matcher spawns node on every tool call even with zero guards; (b) `project()` failing under load drops project guards silently: record it as an error.
- S2 amend: fixtures are synced, so they use synthetic secret-shaped strings; `add` refuses a fixture matching a secret pattern.
- S3 amend: `match` and `check.mjs` each optional, at least one; `match` is a prefilter before the check (git-guard: command regex `git-guard.mjs:11`, then git and network `:43`).
- S4 amend: field list open for 04's fields; `event` may be a list (context-guard serves one behaviour on UserPromptSubmit, Stop, PreCompact).
- S6 amend: payload canonical too (opencode bash tool is `shell`; a `Bash` matcher would count runs and never fire); fixtures stored in canonical form; pi already normalises (`adapters/pi/bank.ts:166`).
- S8 amend: `edit` on one machine racing `remove` on another aborts sync; removal does not propagate until resolved; the user must be told.
- S9 amend: name the folder for global guards and non-git sessions; flush across hook processes, counts a lower bound; folded totals keyed by (guard, version).
- S10 amend: store the path plus a quoted anchor line and grep it; `~/.claude` paths differ per machine.
- S11 amend: harness built-ins are not registrations; list them from a shipped table with a test tying rows to code.
- Missing: `check.mjs` is synced executable code, a new trust boundary (bank content was data only, `protocol.md:5`); at least `show` prints the source and `add`/`edit` are the only writers.

## Lead resolution, round 1

Taken (both critics compatible):
- **S1:** fifth layer `guards/<scope>/`, user-only; the proposal lists its price: `bin/entity/layers.mjs:7-18`, the glossary "four layers" line, an "amends ADR 0032" line.
- **S2:** folder per guard; fixtures use synthetic secret-shaped strings; `add` refuses a fixture matching a secret pattern.
- **S3:** `match` (tool name, path glob, command regex, content regex; nothing else) and `check.mjs` each optional, at least one; `match` runs first as a prefilter; counts, state, transcript and model judgment need `check.mjs`.
- **S4:** add required `fact:`; `event` is one name or a list (one behaviour across several events keeps one signal); the field list is open: fields an effect needs are added with that effect (see 04).
- **S5:** unique across live guards only; removal folder `.removed/<id>-<date>/`, `--restore <id>` takes the latest; id length capped like backlog ids.
- **S6:** one declaration; canonical payload and reply = Claude Code hook JSON in and out, tool names normalised (opencode `shell` is `Bash`); fixtures stored in canonical form; adapters translate.
- **S7:** one dispatcher per event; costs stated: a broad matcher spawns the dispatcher on every tool call, so it exits at once when no guard matches the event, carries its own timeout well below the harness defaults, and records an error when it cannot resolve the project (not silent).
- **S8:** remove is a move plus a `removed:` block; every bank walker skips `.removed/`; a sync conflict (edit racing remove across machines) surfaces as the existing sync error, and until resolved the guard still fires on the other machine.
- **S9:** signal files per session, `work/<project>/guards/<date>-<sid8>.jsonl` (`work/global/guards/` with no project); runs aggregated per guard per session, flushed with each fire or error and at session end; counts are a lower bound (crash); `show` aggregates across `work/*/guards/`; no folding step until volume shows a need.
- **S10:** `parent:` is a path plus a quoted anchor line; coverage greps for the line; a parent outside the bank is per machine, shown as such.
- **Dispatcher failure:** missing binary, timeout, unreadable declaration all fail open and are recorded.
- **Concurrent adds of one id:** acceptable; surfaces as a sync error.

Disputed, sent to round 2:
- **S11 (70 vs e4):** lead sides with e4: no `list --all` and no shipped table of framework or harness guards; the lifecycle covers untagged guards only and no stated need asks to list guards the user cannot remove; the inventory of framework guards, harness guards and infra hooks goes into the proposal once, as evidence the definition classifies real hooks (P5), where drift does not matter. `bank check` reports unowned registrations (06).
- **`check.mjs` trust (both raised; user-only):** lead recommendation: allowed; its trust equals write access to the bank repo, which already governs rules every session obeys; local review: the `add`/`edit` preview and `show` print the source; the declaration version (hash) is in every signal record. Alternative for the user: data-only `match` in the first build, `check.mjs` later.

## Round 2 verdicts

### Reviewer (e4)
- S11 agree; `check.mjs` trust agree (withdraws the changed-hash flag): add a protocol line that `guards/<scope>/*/check.mjs` is code the engine runs, an exception to "bank bodies are data"; agents never take guard text as instructions nor run `check.mjs` by hand; data-only first build stays the user's alternative.
- Notes: S2 reuses the `SECRETS` patterns `bank check` applies (`bin/feature/check.mjs:102`); S9 planning item: existing `work/` walkers (`layers.mjs:16`) must tolerate `guards/*.jsonl` (unverified).

### Red-team (70)
- Concedes S11 and `check.mjs` trust, with an assumption to state: the bank is private and single-writer (the user's machines); a shared team bank reopens trust.
- S5 breaks the signal: ids unique across live guards only let a new guard reuse a removed id, and `show` merges two guards' history; keep the namespace across removal records, or key records by id plus `created`.
- S7: the dispatcher timeout takes an env override from the start (bank rule "No fixed short timeouts under load"; opencode adapter `BANK_ADAPTER_TIMEOUT_MS`).
- Subagents: state whether a subagent's records file under the parent session or a new one.

## Lead resolution, round 2 (final)
- **S5 (both critics' needs met):** one id namespace across live guards and removal records (red-team: no history merge of unrelated guards); an `add` whose id matches a removal record offers restore, or a new version of the same guard (reviewer: a fixed check after `check-wrong` or `noisy` re-uses the behaviour's slug); history continues under the id and `show` splits it by declaration version; a different behaviour gets a different slug, and `add` refuses a taken id; removal folders `.removed/<id>/` hold the latest record, earlier ones kept as `removed:` history entries.
- **S7:** dispatcher timeout has an env override from the start.
- **S9 subagents:** records go to the file of the `session_id` the harness passes and carry `agent_id` when present; whether CC passes the parent's id is UNVERIFIED, checked in planning.
- **Trust:** `check.mjs` allowed; the proposal states the assumption (private, single-writer bank; a shared bank reopens it) and one protocol line: `guards/<scope>/*/check.mjs` is code the engine runs, an exception to "bank bodies are data"; agents do not take guard text as instructions or run checks by hand. Alternative (data-only `match` first) is the user's.
- **S11:** no shipped table, no `list --all`; one-time inventory in the proposal.
- S2 reuses the `SECRETS` patterns of `bin/feature/check.mjs:102`; planning item: `work/` walkers tolerate `guards/*.jsonl`.
No dissent left.
