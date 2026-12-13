# Proposal: work layer rework

- Date: 2026-11-07
- Item: discuss-rework-work-layer-entities
- Evidence: `docs/research/work-layer-rework/findings.md` (entities, counts, code lines, 11 verified problems, external systems).
- Supersedes on acceptance: ADR 0034 sections "Status is derived", "Claim", "Done", "Session start", "Who writes", "Work without an item" (`docs/adr/0034-backlog-replaces-state.md:32-38`), through a new ADR.

## Problem

The user, 2026-11-07: "backlog lifecycle - create, close, done, close log - is extremely tangled"; "the session can close but the backlog stays claimed"; "with /wayfinder I don't know how many backlog items to create, items get claimed all over, I can't tell which are really open or closed"; "rework all entities in work, simplify or rebuild, I need it consistent".

Root cause: no unit of work has one definition and one state machine, and status is set by hand in several stores.
- An item is created at 6 sites with no shared rule, and plays three roles: idea for later, session ticket, PR (findings problems 1, 2).
- A claim records a branch but reads as "someone is working". Of the 8 live claims on 2026-11-07, 2 point at merged PRs (morpheus-jobs PR 3777, yenpham-store-management PR 9) and 1 at an open PR with no worktree (luna-bank-framework PR 301).
- PR merge closes nothing; `backlog done`, `log-close`, worktree removal and handoff removal are four manual steps.
- Wayfinder maps, wayfinder tickets and proposals each carry their own hand-set status, which drifts from items (findings problems 5, 8).

## Decision

### Entities

Two entities carry work state; every other work artifact is a document whose state, if any, is read from its content or from an item.

| Entity | Definition | Owner |
|---|---|---|
| Item | A goal that outlives the session that found it, with a finish line checkable true or false; optionally linked to one branch | `protocol/backlog.md` (format), `bin/entity/backlog.mjs` (states) |
| Session log | What one session did and learned | `protocol/log.md` (unchanged) |

- **Link:** the item's `<id>.claim` file: same atomic `linkSync`.
  Line 1 is the owning branch; line 2 is `checkout: <absolute git common dir>`; line 3 is `linked: <ISO time>`.
  It is part of the item, not a separate entity.
  `backlog claim` refuses an item in `done/` (already true).
  `backlog claim` will refuse a detached HEAD (new; today `claimKey` falls back to `dir:`, `bin/entity/backlog.mjs:9`).
  The `dir:<path>` key form (`bin/entity/backlog.mjs:9`) is dropped: no live claim uses it (`grep -l dir: */backlog/*.claim` → 0), and the main checkout is already refused.
  Readers compare only line 1 with the branch (`claimedBy`, `bin/entity/backlog.mjs:36-40`, compares the whole file today).
  Every existing link (10 on 2026-11-07) gets the `checkout:` and `linked:` lines by a one-time backfill; it writes `linked:` from the file's current mtime before rewriting it.
- **Documents:** plan, proposal, wayfinder map and tickets, work docs, handoff content (now inside the item).

### The link means ownership, never liveness

- A link says which branch owns the item; it never says a session is running.
- A link never blocks a session on its own branch: a new session resumes by entering that worktree (`git worktree add` already refuses a second checkout of the same branch: `fatal: '<branch>' is already used by worktree`).
- Closing a session changes no item state, and no item transition closes a log.
  So "session closed but item claimed" is the normal resumable state, shown as such, not a stuck one.

### When an item is created

One rule: create an item when a goal must outlive the current session.
- Work that lands within its session (PR merged, or decision recorded with no PR) needs no item: its log's Intent and the PR carry it.
- The item is added and linked to the current branch (`backlog add`, then `backlog claim`) when the session opens a PR it will not see merged, or stops with the finish line unmet; `/handoff` does both if still missing.
- An idea or follow-up found mid-session is an item once its finish line can be stated (`backlog add` already requires `--intent`).
- A wayfinder map is one item of kind `decision`; its tickets are not items unless worked in a parallel session or still open when the map PR opens (see Wayfinder).
- A level-1 plan delivered as one PR per slice: one item per slice with `Parent: <item id>`.

Evidence: 35 of 47 items done 2026-11-04..07 were created and done the same day (opus reviewer recount; findings problem 1 had 29 of 41 earlier the same day).

### Kind is metadata

Frontmatter `kind: fix|feat|chore|decision` replaces the id type token `fix|feat|discuss|spec|chore`.
- `fix`: restores intended behaviour.
- `feat`: adds behaviour.
- `chore`: changes no behaviour (docs, refactor, data).
- `decision`: the finish line is a recorded decision.
- Every kind ends when its link lands (a merged PR: code, proposal or map), or by `backlog done --evidence`.
- `backlog done <id> --evidence <path>` is available for any kind: a decision without PR, a merge outside GitHub, a parent, a stacked PR merged into another base.
  It writes the same `Done:` line as sync, with the branch when the item has a link.
- The done rule is the same for all kinds.
- `spec` is dropped: editing a spec file is `fix`, `feat` or `chore`; settling spec content is `decision`.
- `discuss` is renamed `decision`: the finish line is a recorded decision.
- Ids are the title slug, with no type prefix; the kind is read from frontmatter only; existing ids keep their prefix, which carries no meaning.
- `backlog add` takes `--kind <kind>` (required) instead of the positional type; item list lines show the kind beside the id.
- orchestrate's entry gate refuses `kind: decision` instead of the `discuss` type.

### States: one lifecycle, derived, with precedence

Definitions:
- **Landing PR:** a PR whose head is the linked branch and whose base is the repo's default branch.
- **The link has landed:** a landing PR merged after the link time, and no landing PR is open.

The lifecycle state is the first row that matches:

| Order | State | Derived from |
|---|---|---|
| 1 | done | item file in `done/` |
| 2 | in review | link; a landing PR is open |
| 3 | in worktree | link; the recorded checkout has a worktree on the branch; shown with the age of its last commit |
| 4 | idle | link; none of the above; shown with its reason (closed PR, PR merged into a non-default base, a landing PR merged before the link time, checkout or worktree missing) |
| 5 | open | no link |

Flags beside the state: `blocked` (first open Todo has `(blocked:`), `parked` (every open Todo has ` when `) as today, and `gh as of <age>` when this link's last `gh` read failed.
Until sync runs, a landed link shows its last state.
"Checkout missing" is an idle reason only.

Transitions:
- **Link landed:** sync removes the link and moves the item to `done/`, writing `Done: PR <n> merged <date>, branch <branch>` into it, so session start can list worktrees of done items.
  Open Todo lines block it (LBF-315: sync prints `not moved` with their count; `backlog done` by hand still closes), and session-start context lists open Todo lines left in items done in the last 2 days.
- **Todo lines** are steps done on the branch before merge; never write merge or `backlog done` steps; a step that must run after merge becomes its own item before the PR opens.
  Evidence: 162 of 246 done items keep open `- [ ]` lines, mostly merge or `backlog done` steps (`grep -l '^- \[ \]' */backlog/done/*.md`, 2026-11-07).
- **Idle link:** nothing removes a link automatically except landing; an idle link is released by hand (`backlog release`); session-start context lists idle links as cleanup.
- **Sync** changes state only on a PR answer `gh` returned in this run; a `gh` error or timeout changes nothing and sets the `gh as of <age>` flag; a missing checkout changes nothing and shows as an idle reason.
  The idle reason shows only when no cached open PR exists; a cached in-review state stays.
- **Concurrent syncs:** a missing source file or an existing `done/` file counts as already done.
- **By hand:** `backlog add`, `backlog claim`, `backlog done --evidence`, `backlog release`, `backlog drop`, Todo edits.
- **Parent:** a parent item (one named by another item's `Parent:`) follows the same rules.
  When every child is done, session-start context prints `<id>: all children done`; the parent closes by its own landing PR or by `backlog done --evidence`.
  No automatic close.

How sync reads PR state:
- `gh pr list --head <branch> --state all --json number,state,baseRefName,mergedAt`, run in the link's recorded checkout, by PR, not by git ancestry, so squash and rebase merges count.
  `gh` uses the repo's remote and is logged in to `github.com` and `github.je-labs.com`.
- Session start syncs only the current project's links, in the background; the cached result shows with its age.

### Handoff folds into the item

- `/handoff` writes the next-session state into the item body under `## Notes`; `work/<project>/handoff/` and the `Handoff:` line are dropped.
- Migration of the 5 existing docs:

| Doc | Item | Action |
|---|---|---|
| `cds-morpheus/handoff/master.md` | `spec-cds-3730-v2-reps-estimate`, open | fold into Notes |
| `morpheus-jobs/handoff/curate-missed-log-scope-recheck.md` | `curate-missed-log-scope-recheck-morpheus-jobs-log-a-b-gate-s`, open | fold into Notes |
| `luna-bank-framework/handoff/main.md` | `feat-guard-engine-v2`, in `done/` | drop |
| `luna-bank-framework/handoff/fix-paths-inject-routes-1106.md` | `fix-fix-paths-inject-routes`, in `done/` | drop |
| `hermes-agent/handoff/main.md` | none: project orientation | move to a work doc `work/hermes-agent/docs/<date>-project-orientation-design.md` |

### Wayfinder

Wayfinder files stay in the repo under `docs/wayfinder/<topic>/` (rule unchanged).
- **Map:** names its item in Notes (`Item: <id>`) and has no status of its own; the map item is done when its link lands, like any item.
  Open tickets are read from the ticket files.
- **Open tickets at map PR:** when the map PR opens, each ticket still open becomes either a child item (`Parent: <map item>`, kind `fix`, `feat` or `chore` if the ticket ends in a PR, else `decision`) or a link from the map's Out of scope section.
  So no open ticket is left untracked after the map item is done.
  Same rule as "a step that must run after merge becomes its own item before the PR opens".
- **Ticket status is read from content:** resolved when it has a `## Resolution` section; out of scope when the map's Out of scope section links it; otherwise open.
  Frontmatter `status:`, `assignee:` and body `Claimed:` lines are dropped.
- **Ticket claims:** a ticket file sits on the map item's branch, so another worktree cannot see a claim written there.
  Tickets worked in the map item's session need no claim.
  A ticket worked in a parallel session gets a child item, kind by the rule above, with `Parent: <map item>` and its own link; that link is the claim.
- The wayfinder skill (`~/.agents/skills/wayfinder/SKILL.md:67`, assignee = "the dev") is a system skill the bank does not edit; the project rule on where wayfinder files live gains these lines.

### Proposal status

A proposal merged to main is accepted; a later proposal that replaces it adds `Superseded by: <path>` to it.
New proposals carry no `Status:` line.
Existing `Status:` lines stay as history, unmigrated: 54 of the other 57 proposals have one, with 13 distinct first words (accepted, approved, implemented, superseded, draft, decided, applied, adopt and others), and 3 have none (`grep -i -E '^(- )?\**status\**:' docs/proposals/*.md`, 2026-11-07).

### Plan and slice

- `Slice:` is dropped (0 uses in bank items; prompt uses in `orchestrate/SKILL.md:34`, `references/planning.md:3,10` change to `Parent:`); a slice item carries `Parent:` and its own `Plan:`.
- "Task" means only a plan task; the parallel worktree in orchestrate step 2 is a "task worktree".

### Logs and other work files

| Today | After |
|---|---|
| Log, stub, `closed:`, `curated:`, `log-close` | Unchanged; independent of item state |
| Log `(backlog <id>)` tag | Kept: the log-to-item link read by `logBacklogId` (`bin/entity/log.mjs:13`) and the ledger (`bin/entity/ledger.mjs:17`) |
| Stub `backlog:` line (title and intent snapshot) | `item: <id>`: an id does not go stale |
| `guards/<date>.jsonl` | Unchanged: guard event records, not work state |
| `RENAMES.md` | Unchanged |
| Work doc types | Unchanged |
| Worktree removal | Stays manual; session-start context lists worktrees of done items as cleanup |

### Session-start context

- The item linked to this branch, in full (Notes included); length warns only, as today (`bin/feature/context.mjs:15`, `ITEM_WARN` at :17).
- Other items one line each: state, flags, branch, PR number; in review and in worktree first; cap 30 as today.
- Worktrees with no linked item, and worktrees of done items, one line each.
- Idle links, as cleanup.
- Parents whose children are all done.
- Open Todo lines of items done in the last 2 days.

### What changes, summary

| Today | After |
|---|---|
| `<id>.claim` "taken" | Link; shown as in review, in worktree or idle |
| `backlog done` after merge | Sync, on landing; by hand with `--evidence` for any kind: decision without PR, merge outside GitHub, parent, stacked PR merged into another base |
| `backlog release` | Kept; used for idle links |
| Item type token in the id | `kind:` frontmatter, values fix, feat, chore, decision; id is the title slug |
| `Handoff:` + `handoff/<doc>.md` | Item `## Notes` |
| `Slice:` | `Parent:` |
| Wayfinder map `status:` | From its item |
| Wayfinder ticket `status:`, `assignee:`, `Claimed:` | From content; parallel work via child item |
| Proposal `Status:` | Merged = accepted; `Superseded by:` |
| git-guard "worktree has no claimed item" reminder | Kept, reworded: "this worktree has no linked item: add and link one if its PR will not merge in this session" |
| protocol "backlog add before a worktree" | Replaced by the creation rule |

## Options considered

Two thinkers (opus, sonnet) chose independently from the same findings file; both picked bank item files with status derived from git and PR.

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| GitHub Issues for all | Issues, sub-issues, `Closes #N` | Native close, board, wayfinder fits | Fails company repos; two trackers again |
| Tear down to minimum | Ideas list; worktrees are in-flight | Fewest entities | No atomic take; decisions invisible |
| Event ledger + leases | Append-only events, session heartbeat | Exact liveness | New store, hooks on 3 CLIs |
| One bank tree | Tickets and slices as child items | One ready queue | More items; claims still stale |
| **Derived states (chosen)** | Items in bank, state from branch and PR | Auto close, no drift | PR read needs network; cache |

Where the thinkers split, the smaller change was taken:
- Link: opus kept the atomic claim file; sonnet made the branch name equal the item id. Kept the file: JET repos reject a push whose branch lacks a Jira key (`knowledge/global/jet-github-branch-ticket.md` in the bank).
- Wayfinder tickets: sonnet made every ticket a child item; opus kept tickets in the repo. Kept them in the repo, with a child item only for parallel work or a ticket still open when the map PR opens.
- Creation rule: sonnet created an item per PR or decision; opus only for goals that outlive a session. Took opus's rule: it answers "how many items to create" and matches the same-day data.

Round 3: a red-team review (opus, sonnet) found the Todo-gated done rule, the one-merged-PR premise, link removal on `gh` failure, the missing checkout lookup and parent closure; two thinkers (opus, sonnet) settled them.
Splits, smaller change taken:
- Done rule same for all kinds (sonnet) over Todo-gated for `decision` (opus).
- Parent nudge (sonnet) over auto-close with a waiting state (opus).
- No automatic link removal (opus) over removal when the branch ref is gone (sonnet).

Shared by both: link records the checkout, landing PR into the default branch only, no state change on `gh` failure, item added when a session ends with its PR open.

## Rejected

- GitHub Issues as the tracker: most bank projects are company repos where issues cannot be created freely; a hybrid restores two trackers. ADR 0034 keeps it as an upgrade path.
- Session lease or heartbeat: the problem is a claim read as liveness, solved by the link meaning ownership only; one weak external example (Kubernetes Lease).
- Automatic worktree removal: removing a checkout is hard to reverse; listing it as cleanup is enough.
- Migrating old proposal `Status:` lines: history, not state.
- Todo-gated done: 162 of 246 done items keep open lines.
- Automatic removal of links with no PR: an offline or failed `gh` read looks like "no PR".
- Automatic parent close: needs the full child set known.
- Kind in the id prefix: `backlog rename` exists, but a rename breaks the `(backlog <id>)` tags already in logs, so a wrong or changed kind could not be fixed cleanly; frontmatter keeps the kind editable and readable in list lines.
- A two-value kind (change, decision): fix, feat and chore read better and keep today's vocabulary; all three share one lifecycle.

## Risks

- A failed `gh` read leaves state as last read, flagged with its age.
- Idle links accumulate until released; listed at session start.
- A link to the wrong branch shows a wrong state; each item line prints its branch and PR number, so the error is visible.
- Company flows that merge outside GitHub PRs never reach done by sync; `done` by hand stays available.

## Out of scope

- The glossary duplicate-definition cleanup (`docs/spec/memory/README.md` restating glossary terms): separate item.
- Code, spec and skill edits: a plan follows acceptance.

## Migration (for the plan)

- Every open item gains `kind:` from its prefix (fix, feat, chore as is; discuss to decision); the migration script lists items with a `spec-` prefix or no prefix (10 on 2026-11-07) for the user to pick a kind; links keep their file; done items and all logs untouched.
- 5 handoff docs per the table above; the `Handoff:` line is stripped from every item, and the script lists items whose `Handoff:` target is not in the table (`chore-derive-entities-section-in-html` points at `luna-bank-framework/handoff/main.md`).
- Wayfinder maps: add `Item:`, drop `status:`; a map whose named item exists in neither the open nor the `done/` backlog (`guard-self-producing-effects` names `feat-extract-graph-on-worktree-create`) is listed for the user: add a `decision` item for it, or rule its open tickets out of scope.
- Tickets: drop `status:`, `assignee:`, `Claimed:`; a ticket with a closed, resolved or superseded `status:` and no `## Resolution` section (`subagent-management` 01-03) first gains one pointing to the map's Decisions so far; `## Resolution` matches as a heading prefix (`## Resolution (closed <date>)`).
- Code consumers of `bin/entity/backlog.mjs`: `bin/feature/{context,log-stub,git-guard,serve,backlog}.mjs`, `bin/feature/curate/commit.mjs`, `bin/entity/{log,ledger,log-list}.mjs`.
- Prompt sites: `protocol/protocol.md:63-65`, `protocol/backlog.md`, `protocol/handoff.md`, `protocol/glossary.md` Work section, `orchestrate/SKILL.md` steps 2 and 7 and lines 9, 18, 20, 40, `orchestrate/references/planning.md:3,10`, `handoff/SKILL.md`, `auto-mode/SKILL.md` step 7 row, `docs/spec/memory/README.md` backlog section, the bank rule on wayfinder file location.
- Also: `bin/entity/handoff.mjs` (module removed), `bin/feature/serve.html` (handoff chip; kind chip read from the id prefix at :1622, :1644), `adapters/opencode/bank.js:2,164`, `agent-skills/user-invoked/log/SKILL.md:13`, `docs/map.md`, `docs/spec/memory/adapters.md`, `docs/overview/11-backlog-orchestrate.html`, `README.md`, `bin/registry.mjs` help text.
- `eval/questions.mjs:299-301` asserts `[taken: feat-foreign]`; the plan names its replacement check.
- The `checkout:` and `linked:` backfill of every existing link.
- Code: `backlog claim` refuses a detached HEAD; the link file gains `checkout:` and `linked:` lines, readers compare line 1 only; `backlog done` gains `--evidence <path>` and writes the `Done:` line.
- Code: `ID_TYPES` (`bin/entity/backlog.mjs:68`) becomes the kind list; `backlog add` takes `--kind`; `backlog rename` drops its type-prefix check (`bin/feature/backlog.mjs:74`); the git-guard reminder text (`bin/feature/git-guard.mjs:67`) uses `--kind`.
- A new ADR superseding the ADR 0034 sections listed in the header.
