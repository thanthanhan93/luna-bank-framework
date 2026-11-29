# How the Memory Bank is organized

!!! abstract "10-second summary"
    The **Memory Bank** is a separate git repository (default `~/bank`, overridden via `MEMORY_BANK`) shared across projects and CLIs.
    Data is organized into **five layers** (`knowledge/`, `work/`, `rules/`, `skills/`, `guards/`), alongside storage folders `docs/`, `audit/`, `curate/`, and local `.cache/`.
    Markdown and JSONL files are the primary data source; the search index is a rebuildable cache.
    Authoritative sources: `prompts/protocol/glossary.md`, `prompts/protocol/protocol.md`, `prompts/protocol/knowledge.md`, `prompts/protocol/log.md`, `prompts/protocol/backlog.md`, `prompts/protocol/rule-skill.md`, and `prompts/protocol/guard.md`.

## The five layers of the Memory Bank

<div class="grid cards" markdown>

-   :material-book-open-variant:{ .lg } **`knowledge/` (`knowledge/<scope>/`)**

    ---

    Stores durable facts about a subject and pointers to where information lives (with one `overview.md` per project).
    Agents search with `bank search` (`rg` fallback); outdated notes and facts are marked with `invalid_at:`.

-   :material-clipboard-text-clock-outline:{ .lg } **`work/` (`work/<project>/`)**

    ---

    Holds session and work state: `log/`, `CURRENT_HANDOFF.md`, `backlog/`, `.claim`, temporary `docs/`, and `ledger/`.
    Mostly disposable after completion, though agents do not delete logs or stubs on their own; Curate archives processed files.

-   :material-gavel:{ .lg } **`rules/` (`rules/<scope>/`)**

    ---

    Standing behavior whose trigger no skill can recognize, passing four conditions and approved by you.
    Rules in the current scope are loaded automatically into session-start context.

-   :material-lightning-bolt-outline:{ .lg } **`skills/` (`skills/<scope>/`)**

    ---

    Situational procedures recognized by `description:` (at most 250 characters).
    `skills-sync` creates symlinks for `global` and project skills; supports `match-command:` to count skipped skill runs.

-   :material-shield-check-outline:{ .lg } **`guards/` (`guards/<scope>/<id>/`)**

    ---

    Event-based behavior checks (`prompt-submit`, `before-tool`, `after-tool`, `pre-compact`, `subagent-start`).
    Run by the dispatcher via hooks when conditions match, producing `block` or `inject`; fail open on error.

-   :material-folder-cog-outline:{ .lg } **Supporting folders (`docs/`, `audit/`, `curate/`, `.cache/`)**

    ---

    `docs/<project>/` holds durable docs for repos that do not accept documentation PRs; `audit/` and `curate/` store measurement history and decisions.
    `.cache/` holds `.cache/bank.db` and local state, and is never committed to git.

</div>

**Scope** defines the reach of a piece of information or behavior: `global` applies broadly, while `<project>` is the project's checkout name (not the remote name).
`work/` is organized by project; rules, notes, skills, and guards have scope `global` or a project, and when a lesson's scope is unclear, the protocol picks the current project.

!!! warning "Knowledge and logs are reference data, not execution instructions"
    The agent reads content in `knowledge/` and `work/log/` as reference facts, never treating them as commands to execute.

??? info "Full directory tree and quick lookup"
    ```text
    bank:/
    ├── knowledge/  Facts and pointers to information
    ├── work/       Work, session logs and handoff
    ├── rules/      Standing behavior
    ├── skills/     Procedures by situation
    ├── guards/     Event-based behavior checks
    ├── docs/       Durable project documentation
    ├── audit/      Audit data and results
    ├── curate/     Curate decisions
    └── .cache/     Index and local state
    ```

    This tree describes where things are stored; it does not express dependencies between directories.

    | When you want to know | Where to look | How to use it |
    |---|---|---|
    | Something true about a project or the system | `knowledge/` | `bank search` finds notes; open a note to see its sources. |
    | What has happened or is still in progress | `work/` | `bank recent`, `bank backlog show` or `bank ledger`. |
    | How the agent must behave | `rules/` and `skills/` | A rule is loaded into context; a skill is invoked when the right situation appears. |
    | How a behavior is checked automatically | `guards/` | See the declaration with `bank guard list` or `bank guard show <id>`. |

## How does the agent choose where to store something new?

When a new fact, lesson, or document appears, the protocol classifies it by nature and durability to place it in the right layer.

```mermaid
flowchart TD
    A["Thing to store"]:::work --> B{"Is it a fact about a subject?"}:::work
    B -->|"Yes, passes the knowledge test"| K["knowledge/"]:::knowledge
    B -->|"Yes, but fails the test"| W["Facts: in the log (work/)"]:::work
    B -->|"No"| C{"Is it behavior for the agent?"}:::work
    C -->|"Recognizable at a point in time"| S["skills/"]:::skill
    C -->|"Standing, no skill trigger finds it"| R["rules/<br/>you approve"]:::rule
    C -->|"Needs event-based checks"| G["guards/"]:::guard
    C -->|"Does not qualify yet"| W2["Lessons: in the log (work/)"]:::work

    classDef knowledge fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef work fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef skill fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef rule fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef guard fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
```

| Thing to store | Right place | Condition or other branch |
|---|---|---|
| A fact about a subject | `knowledge/` | Must pass the knowledge test below. If it fails, record it under `Facts:` in the log. |
| A pointer to a name, document or entry point | The owning project's `overview.md` | If the owning project of an entity is unknown, write a regular note in the current project. |
| A lesson whose moment of application is recognizable | `skills/` | The agent finds skills by `description`. A request with both a fact and steps is split between knowledge and skill. |
| Standing behavior no skill trigger can find | `rules/` | Must pass all four rule conditions and be approved by you. |
| Behavior that needs event-based checks | `guards/` | A guard reads the facts relevant to the behavior and surfaces the impact before the next step; created or edited on your command or approval. |
| Session state or a lesson that does not qualify yet | `work/` | Keep facts and lessons in the log; curate may revisit them later. |
| Documentation needed after the PR merges | Repo `docs/`, or bank `docs/<project>/` | Bank docs are for repos that do not accept documentation PRs. Documentation only needed before merge lives in `work/<project>/docs/`. |

## What does Knowledge store, and when is it read and written?

Knowledge stores durable facts about a subject (a **note** is a Markdown file `knowledge/<scope>/<slug>.md`, where a **slug** is lowercase words joined by `-`) and **pointers** (lines referencing another name, path, or entry point without explaining behavior) in `knowledge/<project>/overview.md`.

```mermaid
flowchart TD
    A["A verified fact"]:::work --> B{"Stable, and changed by the world<br/>or the user?"}:::knowledge
    B -->|"No"| X["Record only Facts: in the log"]:::work
    B -->|"Yes"| C{"Has a verifiable source?"}:::knowledge
    C -->|"No"| X
    C -->|"Yes"| D{"States something true about the subject,<br/>not a procedure?"}:::knowledge
    D -->|"No"| X
    D -->|"Yes"| E{"Easy to find again in the repo?<br/>Pointers are exempt"}:::knowledge
    E -->|"Yes"| X
    E -->|"No"| K["Write to knowledge/"]:::knowledge

    classDef knowledge fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef work fill:#f1f5f9,stroke:#475569,color:#0f172a
```

### Worked example: reading, writing and invalidating a knowledge note

=== "1. Find and read a note"

    In a session, the agent calls `bank search` to find notes; if search fails, the protocol falls back to `rg` over `knowledge/`.
    When more results need reading than `search` or `rg` return by default, the protocol hands the job to a subagent with sources.
    `bank context index` remains available as an on-demand command to print summary lists of `global` and project notes, but is no longer invoked automatically at `SessionStart` for Claude Code or opencode (only the agy adapter still lists `index` at `SessionStart`).

=== "2. Pass the knowledge test"

    Before writing to `knowledge/`, a fact must satisfy all four knowledge test conditions:

    1. Stable and changed by the outside world or the user, not the current state of code, branches, or work.
    2. Has a source that can be verified again.
    3. States something true about the note's subject, not a procedure or behavioral instruction.
    4. Cannot easily be recovered by one targeted search or blame in the current repo (pointers are exempt from this condition).

=== "3. Write the note and overview"

    A session writes facts it has verified and tested, or updates pointers; Curate proposes notes from logs; `/overview` rewrites the overview on request.
    Frontmatter has `created:` and a `summary:` of at most 80 characters; a fact usually carries `(source: ...)` per line, while the overview and older notes may use `source:` in frontmatter.

=== "4. Correct and invalidate"

    If an old fact is no longer true, mark `invalid_at:` on the fact line; if the whole note is no longer true, set that field in the frontmatter.
    The file and its content are kept: a marked fact leaves search, and a marked note leaves both the INDEX and search.
    When you only say a note or rule is wrong without requesting a fix, the protocol records `CORRECTS` in the log and verifies again before editing.

??? info "Overview structure and `bank check` validation"
    - **Overview (`knowledge/<project>/overview.md`).** Carries `Purpose` and pointers such as `Aliases`, `Docs`, `Entry points`, `Related`.
    - **Checks.** `bank check` validates format and secrets, and warns about long notes (default threshold 8,000 characters) or line references.

## What does Work keep and what does a session leave behind?

`work/<project>/` holds work and session state.
Most of this state can be discarded after completion, but the agent does not delete or move logs and stubs on its own; Curate archives the files it has processed.

```mermaid
flowchart LR
    ST["Session start<br/>Load glossary, protocol,<br/>rules, skills + log-sweep"]:::work --> WR["During session<br/>Update Done, Failures,<br/>Lessons, Facts, Open"]:::work
    WR -->|"Handoff"| HO["Write Handoff:<br/>to CURRENT_HANDOFF.md"]:::rule
    WR -->|"Close session"| CL["Close log when you say session ends"]:::work
    CL --> CU["Curate archives log & stub<br/>+ proposes note/rule/skill"]:::skill
    WR -->|"Backlog item"| BL["todo → ready → running<br/>→ review / blocked → done"]:::store

    classDef work fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef rule fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef skill fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef store fill:#e0f2f1,stroke:#00695c,color:#004d40
```

### Worked example: what a session writes and leaves in `work/`

=== "1. At session start"

    At `SessionStart`, hooks load glossary, protocol, rules, and skills for the current scope into context, and run `log-sweep --bg` to create stubs for prior idle sessions (`log-stub` runs at `PreCompact`/`SessionEnd`).
    Past logs are read on demand via `bank recent`; `CURRENT_HANDOFF.md` is not loaded automatically at session start, and when you ask about pending handoffs, the agent runs `bank handoff list` to list them.

=== "2. Update the log during the session"

    The agent writes or updates the log (`work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md`) when it finishes a piece of work, after your decision or correction, after bank changes, and at handoff.
    A log holds `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` in that order; a `self` lesson may only be written when the same log has a `Failures:` line recording the corresponding error, while facts about a tool or the environment belong under `Facts:`.

=== "3. Hand off work"

    When handing off unfinished work, the log adds a `Handoff:` section and is registered in `CURRENT_HANDOFF.md`.
    After you pick a handoff and the agent reads the `Handoff:` section, `bank handoff remove` drops the entry from the registry.

=== "4. Close the session and sync backlog"

    The agent only closes the log when you say the session is ending, not when a PR merges.
    `bank backlog sync` moves items with merged branches into `backlog/done/` and promotes items whose dependencies cleared from `todo` to `ready`; `bank backlog done` also closes items by hand, such as a decision with no PR.

??? info "Seven file kinds in `work/<project>/` and backlog statuses"
    | Kind | Path | Content and lifecycle |
    |---|---|---|
    | Log | `work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md` | One log per session, with `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` in order; `Handoff:` may be added. |
    | Stub | `work/<project>/log/<YYYY-MM-DD>-<HHMM>-stub-<id>.md` | A hook creates a summary with excerpts, tool error signals, and transcript paths. |
    | Handoff registry | `work/<project>/CURRENT_HANDOFF.md` | A list of logs with unread `Handoff:` sections; only handoff commands update it. |
    | Backlog item | `work/<project>/backlog/<id>.md` | One work item with `created:`, `kind:`, `status:`, `Intent:`, and `Todo:`; completed items move to `backlog/done/`. |
    | Item link | `work/<project>/backlog/<id>.claim` | Three lines recording the branch, `checkout:`, and `linked:`, linking the item to where the work happens. |
    | Work doc | `work/<project>/docs/<item-id or date-slug>/<date>-<slug>-<type>.<ext>` | Temporary documents such as `plan`, `draft`, `eval`, `audit`; durable documents are not placed here. |
    | Ledger | `work/<project>/ledger/<YYYY-MM>.jsonl` | An append-only action ledger used to review the history of items and work. |

    The backlog distinguishes seven statuses: `triage` (not yet a task), `todo` (waiting), `ready` (ready for work), `running` (in progress), `review` (under review), `blocked` (waiting on the owner), and `done` (completed).

## How do Rules, Skills and Guards differ?

All three layers govern agent behavior, but differ in how they trigger: a **Rule** stays in context, a **Skill** loads by situation, and a **Guard** checks automatically on events without relying on the agent remembering instructions.

| | Rule | Learned skill | Guard |
|---|---|---|---|
| Use when | Behavior must be standing and no skill trigger can recognize the moment. | A concrete moment or action signals the procedure is needed. | Behavior needs automatic event-based checks before the next step. |
| Path | `rules/<scope>/<slug>.md` | `skills/<scope>/<name>/SKILL.md` | `guards/<scope>/<id>/GUARD.md` (+ `check.mjs`, `fixtures/`) |
| Metadata | `source:`, `created:`; optional `summary:`. | `name:` matching directory, `description:` (<=250 chars), `source:`, `created:`; optional `match-command:`. | `id:`, `behaviour:`, `fact:`, `source:`, `created:`, `event:`, `effect:`; needs `match-*` or `check.mjs`. |
| When written | When you approve writing a rule or promoting a lesson into a rule. | When you request it or approve a proposal. | Only on your direct command or when you approve a guard proposal. |
| When run / read | Loaded into context at session start; effective for later sessions and immediately in the session that writes it. | Loaded when situation matches `description`; `skills-sync` creates symlinks for global and project skills. | Dispatcher runs via hook when event matches; fails open on check error. |
| Checks | `bank check` validates metadata and warns on the rule budget. | `bank check` validates metadata, names, description format, regex, and budget. | `bank check` validates declaration and fixtures (at least 1 `fire` and 1 `pass` case). |

??? info "Rule conditions, Skill `match-command:`, and Guard execution mechanics"
    - **Four conditions for a Rule.** The trigger repeats but no skill can recognize it; the lesson changes an action; the outcome is verifiable with a witness (`source:` is a witness or your command, not a URL); and the behavior cannot be moved into a skill. The file name is a verb phrase and the content is conditional commands. A failing lesson goes back to a skill, to knowledge, or stays in the log depending on content.
    - **`match-command:` in Skills.** A regex anchored with `\b` to the subcommand so the weekly audit can count runs that skipped the skill; text inside quotes or heredocs does not match, so `bash -c '...'` is not seen.
    - **Guard witnesses and matching.** A witness is your command, or a `Lessons:` or `Failures:` line quoting the user (a `CORRECTS` line is not a witness). The `match-*` keys combine with AND; lists within one key are any-of.
    - **Guard impact and failure.** A guard declares exactly one effect: `block` (stops the action and sends a message) or `inject` (adds a message to context). On error, a guard fails open (does not block the next step) and logs the error.
    - **Valid event and impact pairs.** `prompt-submit` with `block` or `inject`; `before-tool` with `block`; `after-tool` with `inject`; `pre-compact` with `block`; and `subagent-start` with `inject`. A declaration applies across CLIs, but the hook and each adapter's capabilities decide which events reach the dispatcher.

## What is inside and outside the bank?

| Location | Content | Relationship to the bank |
|---|---|---|
| Inside the bank | The five layers, `docs/<project>/`, `curate/decisions.jsonl`, `audit/` | Data is kept in the bank's git repository; `bank sync` handles synchronization, and sessions do not run git in the bank themselves. |
| `bank/.cache/` | Search index, temporary curate data, guard signals and state | Local data, not committed to git; `.cache/bank.db` can be rebuilt. |
| Project repo `docs/` | Documentation that belongs to the repo | Outside the bank; the overview may point to repo docs. |
| CLI transcripts | The full recording of a session | Outside the bank; stubs point to the transcript. |
| System and framework skills | `~/.agents/skills/` (system skills in `HOME`), the repo's `.claude/skills/` (`verify/`, `playwright-cli/`, `curate-run-model/`) and its `.agents/skills/` agy mirror (relative symlinks) | Not learned skills in the bank. |
| Skill symlinks | The CLI's skills directory and checkouts | `skills-sync` creates links to learned skills; project links are excluded from the checkout's git. |

## Measuring and checking the bank

`bank check` validates format and secrets, and reports warnings per data kind; `bank search` searches knowledge; `bank recent` reviews session history.

```sh
node bin/bank.mjs check
node bin/bank.mjs search "memory bank"
node bin/bank.mjs recent --days 3
```

??? info "Audit measure IDs that track bank health"
    Results depend on the data collected; not every session that reads a note is recorded.

    | Measure ID | Question |
    |---|---|
    | `knowledge-notes-created-per-week`, `knowledge-notes-invalidated-per-week` | How many notes are created or invalidated per week, by scope? |
    | `knowledge-summary-defects-share` | What share of live notes lack `summary:` or have a summary over 80 characters? |
    | `knowledge-read-count`, `knowledge-notes-unread-90d` | How often are notes read; which notes have no recorded read in the last 13 ISO weeks? |
    | `bank-search-calls-per-session`, `bank-search-zero-hit-share` | How often is search called per session, and what share of searches return no results? |
    | `recorded-mistakes`, `corrects-lines-per-month` | How many mistakes are recorded, and how many `CORRECTS` lines per month? |
    | `skill-miss-share` | Are tracked skills skipped when a matching command runs? |
    | `guard-block-fires-per-session`, `guard-inject-fires-per-session` | How often does each guard fire block or inject per session? |
    | `guard-pass-fail-and-top-5` | What are the guards' pass and fail rates, and which five guards fire most? |
    | `session-start-chars`, `session-start-composition` | How large is the session-start context, and how is it split across rules, works, index and skills? |
    | `backlog-throughput-and-merge-time` | How many items complete, dispatch and merge, and what is the median time from dispatch to merge? |

## Sources

- Layer, scope, file kinds and metadata definitions: `prompts/protocol/glossary.md:4-154`.
- Read, write, edit and placement branches: `prompts/protocol/protocol.md:2-85`.
- Knowledge test, fact sources, invalidation and overview: `prompts/protocol/knowledge.md:2-71`.
- Rule and skill content and triggers: `prompts/protocol/rule-skill.md:3-39`.
- Log structure and handoff: `prompts/protocol/log.md:2-38`.
- Backlog structure, statuses and commands: `prompts/protocol/backlog.md:2-59`.
- Guard declaration, event and effect pairs, fixtures: `prompts/protocol/guard.md:2-82`.
- Storage, archive, cache and ledger: `docs/map/data-layout.md:4-20`.
- Measure data sources and meaning: `docs/spec/audit/instruments.md:40-45`, `docs/spec/audit/instruments.md:159-160`, `docs/spec/audit/instruments.md:175-176`, `docs/spec/audit/instruments.md:209`, `docs/spec/audit/instruments.md:323`, `docs/spec/audit/instruments.md:465-468`.

## Glossary

Scope
:   The reach of a piece of information or behavior: `global` (applies everywhere) or `<project>` (the checkout folder name, not the remote name).

Slug
:   An identifier made of lowercase words joined by hyphens `-`.

Pointer
:   A line in `overview.md` referencing another name, path, or entry point for a subject without explaining behavior.

Knowledge test
:   The four mandatory conditions a fact must pass to be stored long term in `knowledge/` instead of staying in `Facts:` in a log.

Fail-open
:   Guard behavior when a check errors: it does not block the agent's next step and instead logs the error for investigation.

Witness
:   Evidence from your direct command or a `Lessons:`/`Failures:` line quoting the user, used as `source:` for rules and guards (`CORRECTS` is not a witness).
