---
label: wayfinder:grilling
status: closed
priority: 3
assignee:
blocked-by: [01-guard-conditions]
---
# Guard declaration and storage

## Question

Where does a guard live and what does it declare?
Options seen: a file in the bank per scope, a field in the instruction's file, framework code.
Declaration must name the enforced instruction, the moment, the match, the effect and the witness of repeated failure.
Includes: an instruction held outside the bank (`~/.claude/CLAUDE.md`, a repo CLAUDE.md, a third-party skill) - moved into the bank first, referenced in place, or not guardable.

## Inputs from ticket 01

- The declaration no longer needs to name a parent file: the behaviour's source is not part of the definition; a bug can be the parent. It names the behaviour, the event, the fact read, the effect, the message.
- One hook command can hold several guards; declaration is per guard, not per hook command.

## Resolution

Settled by the lead on the user's delegation (user 2026-11-01 "ko hỏi tôi tới khi chốt hết 6 topic trong map"; "grilling tới khi nào ko còn câu hỏi, chốt 6 topic và dừng lại. tôi quyết đinh sau đó"), grilled until a round where both critics raised no amend and nothing missing (round 7, `research/grill-round3-resolutions.md`); user-only decisions taken per recommendation, listed in `research/summary-for-user.md`; the user may reopen any.

Grilled in two rounds with a reviewer and a red-team session (`research/grill-05-storage.md`); no dissent left.
Ticket 01 reopen ripple (silent effects) grilled in `research/grill-01-reopen.md`.
Contract only; the engine (dispatcher, adapters, `bank guard` commands) is planning work.

- **Location (user decides):** a fifth bank layer `guards/<scope>/`, scope by folder as for rules and knowledge.
  Price listed in the proposal: `bin/entity/layers.mjs` layers and serve tabs, the glossary "four layers" line, an "amends ADR 0032" line.
- **One guard, one folder:** `guards/<scope>/<id>/` holds `GUARD.md` (frontmatter declaration, message as body; always required, delivered to the agent only by effects that reach it, so `show` explains a silent guard too), optional `check.mjs`, and `fixtures/` (failing and normal events, staged state) in canonical form.
  Fixtures use synthetic secret-shaped strings; `add` refuses one matching the `SECRETS` patterns `bank check` already applies.
- **Fact reading:** `match` (tool name, path glob, command regex, content regex, nothing else) and `check.mjs` are each optional, at least one present; `match` runs first as a prefilter; counts, state, transcript and model judgment need `check.mjs`.
- **Fields:** `id`, `behaviour`, `fact` (name of the fact read), `parent` (instruction path plus a quoted anchor line, or `bug`, or `user order`), `source` (witness), `created`, `event` (one canonical name or a list), `match` and/or `check.mjs`, `effect`, message body, `false-positive` (for "may apply" checks), optional `cli`.
  The list is open: a field an effect needs comes with that effect (for example a continue bound; for a fix or silent rewrite, the expected `changed` rate; for a snapshot, the paths to copy; for a fix, the command).
- **Who performs an effect:** `check.mjs` reads facts and returns a decision; the engine performs the declared effect, so decision fixtures need no side effect; the effect itself is tested in a temporary directory at `add` (ticket 06).
  This is not a sandbox: `check.mjs` and a declared fix command are trusted code (Trust, below).
- **Id:** slug of the behaviour, length-capped, one namespace across all scopes and across live guards and removal records, so signal history never merges two guards; an `add` matching a removal record offers restore or a new version of the same guard, whose history continues split by declaration version.
- **Cross-CLI:** one declaration; the canonical event payload and reply are Claude Code hook JSON with normalised tool names (opencode `shell` is `Bash`); adapters translate.
- **Registration:** one bank-owned dispatcher per event reads declarations at run time; adding or removing a guard edits no harness config.
  It exits without writing only when no guard is declared for the event on the running CLI (a guard whose `cli` excludes that CLI does not count); otherwise it always appends its line, and a prefilter miss counts as a run, not a fire. It has its own timeout below the adapter's (opencode `BANK_ADAPTER_TIMEOUT_MS`), both with env overrides. Timeout, unreadable declaration and an unresolved project fail open and are recorded.
  A dispatcher that cannot start (missing `node` or file) writes nothing, so it is detected by absence: no dispatcher line at all in a session whose events had guards for that session's CLI (every invocation appends at once, see Signal store), reported by `bank check` or at session start.
- **Writes:** `add` and `edit` write atomically (exclusive folder create; temp file plus rename), so a dispatcher never reads a half-written declaration and two sessions cannot add one id; tested with a late claimant.
- **Removal:** `remove` moves the folder to `guards/<scope>/.removed/<id>/<declaration-hash>/` and appends a `removed:` entry (date, who, reason class, reason line, source lessons, hash) to the list kept in `.removed/<id>/`, so removing a later version keeps every earlier declaration and record; every bank walker skips `.removed/`.
  A sync conflict (edit racing remove across machines) surfaces as the existing sync error; until resolved the guard still fires on the other machine.
- **Signal store:** per-session append-only `work/<project>/guards/<date>-<sid8>.jsonl` (`work/global/guards/` with no project); each dispatcher invocation (a short-lived spawn per event) appends one small line naming the guards that ran, plus fire, error, cap and relay lines; small appends need no lock; counts are a lower bound (crash); planning measures the volume; records carry declaration version and `agent_id` when present (kinds: run counts, fire, error, cap, relay pending or delivered; a silent-effect fire carries its effect result `changed`, `unchanged` or `failed`, ticket 04); `show` aggregates across `work/*/guards/`; no folding until volume asks for it.
- **Instruction outside the bank:** guardable wherever the text lives; coverage greps the anchor line; a path outside the bank is per machine and shown as such.
- **Trust (user decides):** `check.mjs` is allowed, trusted as bank write access, assuming a private single-writer bank (a shared bank reopens it); preview and `show` print the source; one protocol line makes guard checks an exception to "bank bodies are data", and agents never run them by hand.
  Alternative: data-only `match` in the first build.
- **Not listed:** framework and harness guards get no shipped table and no `list --all`; the proposal inventories them once.
- **Snapshot copies:** kept outside the bank, so they never sync and their content (which may hold secrets) never enters git; retention is bounded (Syzon keeps 14 days); copies outlive `remove` until retention expires; `show`, and after removal the removal record, names where they are. Location and retention number are planning.
- **Planning items:** `work/` walkers tolerate `guards/*.jsonl`; subagent `session_id` behaviour verified live.
