# Proposal: work layer rework

- Date: 2026-11-07
- Status: proposed
- Item: discuss-rework-work-layer-entities
- Evidence: `docs/research/work-layer-rework/findings.md` (entities, counts, code lines, 11 verified problems, external systems).
- Supersedes on acceptance: ADR 0034 sections "Status is derived", "Claim", "Done", "Session start", "Who writes", "Work without an item" (`docs/adr/0034-backlog-replaces-state.md:32-38`), through a new ADR.

## Problem

The user, 2026-11-07: "backlog lifecycle - create, close, done, close log - is extremely tangled"; "the session can close but the backlog stays claimed"; "with /wayfinder I don't know how many backlog items to create, items get claimed all over, I can't tell which are really open or closed"; "rework all entities in work, simplify or rebuild, I need it consistent".

Root cause: no unit of work has one definition and one state machine, and status is set by hand in several stores.
- An item is created at 6 sites with no shared rule, and plays three roles: idea for later, session ticket, PR (findings problems 1, 2).
- A claim records a branch but reads as "someone is working". Of the 7 live claims on 2026-11-07, 2 point at merged PRs (morpheus-jobs PR 3777, yenpham-store-management PR 9), 1 at an open PR with no worktree (luna-bank-framework PR 301), 1 at a worktree that no longer exists (cds-morpheus `cds-3730-v2-reps-estimate-1104`).
- PR merge closes nothing; `backlog done`, `log-close`, worktree removal and handoff removal are four manual steps.
- Wayfinder maps, wayfinder tickets and proposals each carry their own hand-set status, which drifts from items (findings problems 5, 8).

## Decision

### Entities

Two entities carry work state; every other work artifact is a document whose state, if any, is read from its content or from an item.

| Entity | Definition | Owner |
|---|---|---|
| Item | A goal that outlives the session that found it, with a finish line checkable true or false; optionally linked to one branch | `protocol/backlog.md` (format), `bin/entity/backlog.mjs` (states) |
| Session log | What one session did and learned | `protocol/log.md` (unchanged) |

- **Link:** the item's `<id>.claim` file: same atomic `linkSync`, content = the owning branch.
  It is part of the item, not a separate entity.
  The `dir:<path>` key form (`bin/entity/backlog.mjs:9`) is dropped: no live claim uses it (`grep -l dir: */backlog/*.claim` → 0), and the main checkout is already refused.
- **Documents:** plan, proposal, wayfinder map and tickets, work docs, handoff content (now inside the item).

### The link means ownership, never liveness

- A link says which branch owns the item; it never says a session is running.
- A link never blocks a session on its own branch: a new session resumes by entering that worktree (`git worktree add` already refuses a second checkout of the same branch: `fatal: '<branch>' is already used by worktree`).
- Closing a session changes no item state, and no item transition closes a log.
  So "session closed but item claimed" is the normal resumable state, shown as such, not a stuck one.

### When an item is created

One rule: create an item when a goal must outlive the current session.
- Work a session starts and finishes (PR opened, decision recorded) needs no item: its log's Intent and the PR carry it.
- A session that stops before its finish line creates the item then (`/handoff` already does this).
- An idea or follow-up found mid-session is an item once its finish line can be stated (`backlog add` already requires `--intent`).
- A wayfinder map is one item of kind `decision`; its tickets are not items unless worked in a parallel session (see Wayfinder).
- A level-1 plan delivered as one PR per slice: one item per slice with `Parent: <item id>`.

Evidence: 34 of 46 items done 2026-11-04..07 were created and done the same day (opus reviewer recount; findings problem 1 had 29 of 41 earlier the same day).

### Kind replaces type

Frontmatter `kind: change|decision` replaces the id type token `fix|feat|discuss|spec|chore`.
- `change` ends in a merged PR.
- `decision` ends in a recorded decision: a merged PR (proposal or map), or `backlog done <id> --evidence <path>` when no PR exists.
- New ids are the title slug; existing ids keep their prefix.
- orchestrate's entry gate refuses `kind: decision` instead of the `discuss` type.

### States: one lifecycle, derived, with precedence

The lifecycle state is the first row that matches:

| Order | State | Derived from |
|---|---|---|
| 1 | done | item file in `done/` |
| 2 | in review | link; the linked branch's newest PR is open |
| 3 | in worktree | link; the branch has a worktree; shown with the age of its last commit |
| 4 | orphan | link; no worktree and no open PR |
| 5 | open | no link |

Flags beside the state, from the Todo as today: `blocked` (first open Todo has `(blocked:`), `parked` (every open Todo has ` when `).

Transitions, applied by `bank backlog sync`:
- **Linked branch's PR merged:** the link is removed. With no open Todo line left, the item moves to `done/`; with open Todo lines, it returns to open and the next session branches anew.
  A branch has at most one merged PR: git-guard denies a push to a branch whose PR is merged (`bin/feature/git-guard.mjs:50-51`).
- **Orphan:** the link is removed; the item returns to open.
- **By hand:** `backlog add`, `backlog claim` (creates the link), `backlog done --evidence` (decision without PR), `backlog drop`, Todo edits.

How sync reads PR state:
- `gh pr list --head <branch> --state all`, by PR, not by git ancestry, so squash and rebase merges count.
- Per project, from that project's checkout: `gh` uses the repo's remote and is logged in to `github.com` and `github.je-labs.com`.
  A project with no checkout on this machine (e.g. `cds-morpheus`) has no worktree here, so its links are orphans and are removed.
- It runs in the background at session start and on demand, and reads only linked items (7 today); session-start context shows the cached result with its age.

### Handoff folds into the item

- `/handoff` writes the next-session state into the item body under `## Notes`; `work/<project>/handoff/` and the `Handoff:` line are dropped.
- Migration of the 5 existing docs:

| Doc | Item | Action |
|---|---|---|
| `cds-morpheus/handoff/master.md` | `spec-cds-3730-v2-reps-estimate`, open | fold into Notes |
| `morpheus-jobs/handoff/curate-missed-log-scope-recheck.md` | open item of that name | fold into Notes |
| `luna-bank-framework/handoff/main.md` | `feat-guard-engine-v2`, in `done/` | drop |
| `luna-bank-framework/handoff/fix-paths-inject-routes-1106.md` | `fix-fix-paths-inject-routes`, in `done/` | drop |
| `hermes-agent/handoff/main.md` | none: project orientation | move to a work doc `work/hermes-agent/docs/<date>-project-orientation-design.md` |

### Wayfinder

Wayfinder files stay in the repo under `docs/wayfinder/<topic>/` (rule unchanged).
- **Map:** names its item in Notes (`Item: <id>`) and has no status of its own; it is done when its item is done.
  The map item's Todo holds one line per open ticket, marked `[x]` when the ticket resolves; a merged map PR with open ticket lines returns the item to open (rule under States), so the item reaches done only when no ticket is open.
- **Ticket status is read from content:** resolved when it has a `## Resolution` section; out of scope when the map's Out of scope section links it; otherwise open.
  Frontmatter `status:`, `assignee:` and body `Claimed:` lines are dropped.
- **Ticket claims:** a ticket file sits on the map item's branch, so another worktree cannot see a claim written there.
  Tickets worked in the map item's session need no claim.
  A ticket worked in a parallel session gets a child item with `Parent: <map item>` and its own link; that link is the claim.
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

- The item linked to this branch, in full (Notes included).
- Other items one line each: state, flags, branch, PR number; in review and in worktree first; cap 30 as today.
- Worktrees with no linked item, and worktrees of done items, one line each.

### What changes, summary

| Today | After |
|---|---|
| `<id>.claim` "taken" | Link; shown as in review, in worktree or orphan |
| `backlog done` after merge | Sync, on PR merge; by hand only for a decision without PR |
| `backlog release` | Kept; sync also removes orphan links |
| Item type token | `kind:` |
| `Handoff:` + `handoff/<doc>.md` | Item `## Notes` |
| `Slice:` | `Parent:` |
| Wayfinder map `status:` | From its item |
| Wayfinder ticket `status:`, `assignee:`, `Claimed:` | From content; parallel work via child item |
| Proposal `Status:` | Merged = accepted; `Superseded by:` |
| git-guard "worktree has no claimed item" reminder | Kept, reworded to "no linked item" |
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
- Wayfinder tickets: sonnet made every ticket a child item; opus kept tickets in the repo. Kept them in the repo, with a child item only for parallel work.
- Creation rule: sonnet created an item per PR or decision; opus only for goals that outlive a session. Took opus's rule: it answers "how many items to create" and matches the same-day data.

## Rejected

- GitHub Issues as the tracker: most bank projects are company repos where issues cannot be created freely; a hybrid restores two trackers. ADR 0034 keeps it as an upgrade path.
- Session lease or heartbeat: the problem is a claim read as liveness, solved by the link meaning ownership only; one weak external example (Kubernetes Lease).
- Automatic worktree removal: removing a checkout is hard to reverse; listing it as cleanup is enough.
- Migrating old proposal `Status:` lines: history, not state.

## Risks

- Offline session start shows cached PR state; its age is printed beside it.
- A link to the wrong branch shows a wrong state; each item line prints its branch and PR number, so the error is visible.
- Company flows that merge outside GitHub PRs never reach done by sync; `done` by hand stays available.

## Out of scope

- The glossary duplicate-definition cleanup (`docs/spec/memory/README.md` restating glossary terms): separate item.
- Code, spec and skill edits: a plan follows acceptance.

## Migration (for the plan)

- 23 open items gain `kind:`; 7 links keep their file; 245 done items and all logs untouched.
- 5 handoff docs per the table above.
- Wayfinder maps: add `Item:`, drop `status:`; tickets: drop `status:`, `assignee:`, `Claimed:`.
- Code consumers of `bin/entity/backlog.mjs`: `bin/feature/{context,log-stub,git-guard,serve,backlog}.mjs`, `bin/feature/curate/commit.mjs`, `bin/entity/{log,ledger,log-list}.mjs`.
- Prompt sites: `protocol/protocol.md:63-65`, `protocol/backlog.md`, `protocol/handoff.md`, `protocol/glossary.md` Work section, `orchestrate/SKILL.md` steps 2 and 7, `orchestrate/references/planning.md:3,10`, `handoff/SKILL.md`, `auto-mode/SKILL.md` step 7 row, `docs/spec/memory/README.md` backlog section, the bank rule on wayfinder file location.
- A new ADR superseding the ADR 0034 sections listed in the header.
