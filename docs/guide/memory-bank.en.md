# How the Memory Bank is organized

The Memory Bank is a separate git repository shared across projects and CLIs.
By default the bank lives at `~/bank`; the `MEMORY_BANK` environment variable selects a different location.
The files are the primary data source, while the search index is a cache that can be rebuilt.

## Quick look

The main directories in the bank each have their own role.
The first five directories are layers; the remaining directories hold docs, audit data, curate decisions and cache.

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

`bank:docs/<project>/` holds durable project documentation for repos that do not accept documentation PRs.
`.cache/` is local data and is not committed to git.
This tree describes where things are stored; it does not express dependencies between directories.

| When you want to know | Where to look | How to use it |
|---|---|---|
| Something true about a project or the system | [Knowledge](#what-does-knowledge-store) | `bank search` finds notes; open a note to see its sources. |
| What has happened or is still in progress | [Work](#what-does-work-keep-from-a-session) | `bank recent`, `bank backlog show` or `bank ledger`. |
| How the agent must behave | [Rules and Skills](#how-do-rules-and-skills-differ) | A rule is loaded into context; a skill is invoked when the right situation appears. |
| How a behavior is checked automatically | [Guards](#how-do-guards-check-behavior) | See the declaration with `bank guard list` or `bank guard show <id>`. |

**Scope** is the reach of a piece of information or a behavior. `global` applies broadly; `<project>` is the project's checkout name, not the remote name.
`work/` is organized by project. Rules, notes, skills and guards have scope `global` or a project.
When the scope of a lesson is unclear, the protocol picks the current project.
Knowledge content and logs are reference data, not execution instructions.

## Choosing where to store something new

```mermaid
flowchart TD
    A["Thing to store"] --> B{"Is it a fact about a subject?"}
    B -->|"Yes, passes the knowledge test"| K["knowledge/"]
    B -->|"Yes, but fails the test"| W["Facts: in the log (work/)"]
    B -->|"No"| C{"Is it behavior for the agent?"}
    C -->|"Recognizable at a point in time"| S["skills/"]
    C -->|"Standing, no skill trigger finds it"| R["rules/<br/>you approve"]
    C -->|"Needs event-based checks"| G["guards/"]
    C -->|"Does not qualify yet"| W2["Lessons: in the log (work/)"]
```

The table below lists further branches and their conditions, including pointers and documentation.

| Thing to store | Right place | Condition or other branch |
|---|---|---|
| A fact about a subject | `knowledge/` | Must pass the knowledge test below. If it fails, record it under `Facts:` in the log. |
| A pointer to a name, document or entry point | The owning project's `overview.md` | If the owning project of an entity is unknown, write a regular note in the current project. |
| A lesson whose moment of application is recognizable | `skills/` | The agent finds skills by `description`. A request with both a fact and steps is split between knowledge and skill. |
| Standing behavior no skill trigger can find | `rules/` | Must pass all four rule conditions and be approved by you. |
| Behavior that needs event-based checks | `guards/` | A guard reads the facts relevant to the behavior and surfaces the impact before the next step; created or edited on your command or approval. |
| Session state or a lesson that does not qualify yet | `work/` | Keep facts and lessons in the log; curate may revisit them later. |
| Documentation needed after the PR merges | Repo `docs/`, or bank `docs/<project>/` | Bank docs are for repos that do not accept documentation PRs. Documentation only needed before merge lives in `work/<project>/docs/`. |

## What does Knowledge store?

Knowledge stores durable facts about a subject and pointers to where information can be found.
A **note** is a Markdown file; a **pointer** is a line that references another name, path or entry point without explaining behavior.

| Property | How it works |
|---|---|
| Path | `knowledge/<scope>/<slug>.md`; each project has one `knowledge/<project>/overview.md`. A **slug** is lowercase words joined by `-`. |
| Content | Each note usually describes one subject. The overview carries `Purpose` and pointers such as `Aliases`, `Docs`, `Entry points`, `Related`. |
| Metadata | Frontmatter has `created:` and a `summary:` of at most 80 characters. A fact usually carries `(source: ...)` per line; the overview and older notes may use `source:` in frontmatter. |
| Who writes | A session writes facts it has verified and tested, or updates pointers. Curate proposes notes from logs; `/overview` rewrites the overview on request. |
| Who reads | `bank context index` remains available as an on-demand command to print summary lists of `global` and project notes, but is no longer invoked automatically at `SessionStart` for Claude Code or opencode (only the agy adapter still lists `index` at `SessionStart`). In a session, `bank search` finds notes; if search fails, the protocol falls back to `rg` over `knowledge/`. When more results need reading than `search` or `rg` return by default, the protocol hands the job to a subagent with sources. |
| Checks | `bank check` validates format and secrets, and warns about long notes or line references. The default length threshold is 8,000 characters. |

### When is a fact kept long term?

```mermaid
flowchart TD
    A["A verified fact"] --> B{"Stable, and changed by the world<br/>or the user?"}
    B -->|"No"| X["Record only Facts: in the log"]
    B -->|"Yes"| C{"Has a verifiable source?"}
    C -->|"No"| X
    C -->|"Yes"| D{"States something true about the subject,<br/>not a procedure?"}
    D -->|"No"| X
    D -->|"Yes"| E{"Easy to find again in the repo?<br/>Pointers are exempt"}
    E -->|"Yes"| X
    E -->|"No"| K["Write to knowledge/"]
```

The knowledge test requires all four of the following conditions.

1. The fact is stable and changes because of the outside world or the user, not the current state of code, branches or work.
2. The fact has a source that can be verified again.
3. The fact states something true about the note's subject, not a procedure or behavioral instruction.
4. The fact cannot easily be recovered by one targeted search or blame in the current repo. Pointers are exempt from this condition.

If an old fact is no longer true, mark `invalid_at:` on the fact line; if the whole note is no longer true, set that field in the frontmatter.
The file and its content are kept. A marked fact leaves search; a marked note leaves both the INDEX and search.
When you only say a note or rule is wrong without requesting a fix, the protocol records `CORRECTS` in the log and verifies again before editing.

## What does Work keep from a session?

Work holds work and session state under `work/<project>/`.
Most of this state can be discarded after completion, but the agent does not delete or move logs and stubs on its own. Curate archives the files it has processed.

| Kind | Path | Content and lifecycle |
|---|---|---|
| Log | `work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md` | One log per session, with `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` in that order. `Handoff:` may be added. A `self` lesson may only be written when the same log has a `Failures:` line recording the corresponding error; facts about a tool or the environment belong under `Facts:`. |
| Stub | `work/<project>/log/<YYYY-MM-DD>-<HHMM>-stub-<id>.md` | A hook creates a summary with excerpts, tool error signals and transcript paths. |
| Handoff registry | `work/<project>/CURRENT_HANDOFF.md` | A list of logs with unread `Handoff:` sections. Only handoff commands update it; it is not loaded automatically at session start. |
| Backlog item | `work/<project>/backlog/<id>.md` | One work item with `created:`, `kind:`, `status:`, `Intent:` and `Todo:`. Completed items move to `backlog/done/`. |
| Item link | `work/<project>/backlog/<id>.claim` | Three lines recording the branch, `checkout:` and `linked:`, linking the item to where the work happens. |
| Work doc | `work/<project>/docs/<item-id or date-slug>/<date>-<slug>-<type>.<ext>` | Temporary documents such as `plan`, `draft`, `eval`, `audit`. Durable documents are not placed here. |
| Ledger | `work/<project>/ledger/<YYYY-MM>.jsonl` | An append-only action ledger used to review the history of items and work. |

### When do log, handoff and backlog change?

- The agent writes or updates the log when it finishes a piece of work, after your decision or correction, after bank changes, and at handoff. The agent only closes the log when you say the session is ending, not when a PR merges.
- When you ask about pending handoffs, `bank handoff list` lists them. After you pick one and the agent reads the `Handoff:` section, `bank handoff remove` drops the entry from the registry.
- The backlog distinguishes `triage` not yet a task, `todo` waiting, `ready` ready for work, `running` in progress, `review` under review, `blocked` waiting on the owner, and `done` completed.
- `bank backlog sync` moves items with merged branches into `done/` and promotes items whose dependencies cleared from `todo` to `ready`. `bank backlog done` also closes items by hand, such as a decision with no PR.

## How do Rules and Skills differ?

Both hold verifiable instructions, but they differ in how the agent encounters them.

| | Rule | Learned skill |
|---|---|---|
| Use when | The behavior must be standing and no skill trigger can recognize the moment. | There is a point in time or a concrete action that signals the procedure is needed. |
| Path | `rules/<scope>/<slug>.md` | `skills/<scope>/<name>/SKILL.md` |
| Metadata | `source:`, `created:`; optional `summary:`. `source:` is a witness or your command, not a URL. | `name:` matching the directory name, `description:`, `source:`, `created:`; optional `match-command:`. |
| Content | Conditional commands with verifiable outcomes. The file name is a verb phrase. | Steps performed in order. `description:` states the signal and the outcome, at most 250 characters. |
| When written | When you approve writing a rule or approve a proposal to promote a lesson into a rule. | When you request it or approve a proposal. |
| When read | Rules of the current scope are loaded into context at session start. | The agent loads a skill when the situation matches `description`; `skills-sync` creates symlinks for global and project skills. |
| Checks | `bank check` validates metadata and warns on the rule budget. | `bank check` validates metadata, names, description format, regex and budget. |

`match-command:` is a regex anchored with `\b` to the subcommand so the weekly audit can count runs that skipped the skill; text inside quotes or heredocs does not match, so `bash -c '...'` is not seen.
A lesson only becomes a rule when all four conditions hold at once.
The trigger repeats but no skill can recognize it; the lesson changes an action; the outcome is verifiable with a witness; and the behavior cannot be moved into a skill.
A lesson that fails goes back to a skill, to knowledge, or stays in the log depending on content.
A new rule takes effect for later sessions; the agent that writes a rule also follows it immediately in the current session.

## How do Guards check behavior?

A Guard is an event-based check that does not depend on the agent remembering instructions.
Each guard serves one behavior, reads the facts relevant to that behavior, and surfaces the impact to the agent or the user before the next step.

| Property | How it works |
|---|---|
| Path | `guards/<scope>/<id>/GUARD.md`, possibly with `check.mjs` and `fixtures/`. |
| Declaration | `id:`, `behaviour:`, `fact:`, `source:`, `created:`, `event:`, `effect:`; at least one `match-*` key or a `check.mjs` is required. |
| Witness | Your command, or a `Lessons:` or `Failures:` line quoting the user. A `CORRECTS` line is not a witness. |
| When written | Only on your direct command or when you approve a guard proposal. |
| When run | The dispatcher runs it through a hook when the event matches. The `match-*` keys combine with AND; lists within one key are any-of. |
| Impact | `block` stops the action and sends a message; `inject` adds a message to context. A guard declares exactly one effect. |
| On failure | A guard fails open, meaning it does not block the next step, and the error is logged. |
| Checks | `bank check` validates the declaration and fixtures. Fixtures need at least one `fire` case and one `pass` case. |

The valid event and impact pairs are `prompt-submit` with `block` or `inject`, `before-tool` with `block`, `after-tool` with `inject`, `pre-compact` with `block`, and `subagent-start` with `inject`.
A declaration applies across CLIs, but the hook and the capabilities of each adapter decide which events reach the dispatcher.

## What is inside and outside the bank?

| Location | Content | Relationship to the bank |
|---|---|---|
| Inside the bank | The five layers, `docs/<project>/`, `curate/decisions.jsonl`, `audit/` | Data is kept in the bank's git repository. `bank sync` handles synchronization; sessions do not run git in the bank themselves. |
| `bank/.cache/` | Search index, temporary curate data, guard signals and state | Local data, not committed to git; `.cache/bank.db` can be rebuilt. |
| Project repo `docs/` | Documentation that belongs to the repo | Outside the bank; the overview may point to repo docs. |
| CLI transcripts | The full recording of a session | Outside the bank; stubs point to the transcript. |
| System and framework skills | `~/.agents/skills/` (system skills in `HOME`), the repo's `.claude/skills/` (`verify/`, `playwright-cli/`, `curate-run-model/`) and its `.agents/skills/` agy mirror (relative symlinks) | Not learned skills in the bank. |
| Skill symlinks | The CLI's skills directory and checkouts | `skills-sync` creates links to learned skills; project links are excluded from the checkout's git. |

## Measuring and checking the bank

`bank check` validates format and secrets, and reports warnings per data kind.
`bank search` searches knowledge; `bank recent` reviews session history. The commands below run at the framework repo.

```sh
node bin/bank.mjs check
node bin/bank.mjs search "memory bank"
node bin/bank.mjs recent --days 3
```

Audit uses the following measure IDs to ask questions about the bank. Results depend on the data collected; not every session that reads a note is recorded.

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
