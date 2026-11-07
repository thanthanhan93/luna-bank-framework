# Proposal: work layer rework

- Date: 2026-11-07
- Status: proposed
- Item: discuss-rework-work-layer-entities
- Evidence: `docs/research/work-layer-rework/findings.md` (entities, counts, code lines, 11 verified problems, external systems).
- Supersedes on acceptance: ADR 0034 sections "Status is derived", "Claim", "Done", "Who writes".

## Problem

The user, 2026-11-07: "backlog lifecycle - create, close, done, close log - is extremely tangled"; "the session can close but the backlog stays claimed"; "with /wayfinder I don't know how many backlog items to create, items get claimed all over, I can't tell which are really open or closed"; "rework all entities in work, simplify or rebuild, I need it consistent".

Root cause: no unit of work has one definition and one state machine, and status is set by hand in several stores.
- An item is created at 6 sites with no shared rule, and plays three roles: idea for later, session ticket, PR (findings problems 1, 2).
- A claim records a branch but reads as "someone is working": of the 7 live claims, 2 point at merged PRs (morpheus-jobs PR 3777, yenpham-store-management PR 9), 1 at an open PR with no worktree (luna-bank-framework PR 301), 1 at a worktree that no longer exists (cds-morpheus `cds-3730-v2-reps-estimate-1104`).
- PR merge closes nothing; `backlog done`, `log-close`, worktree removal and handoff removal are four manual steps.
- Wayfinder maps and tickets carry a second status and claim vocabulary that drifts from items (findings problem 5).

## Decision

### Entities

Three entities carry work state; everything else is a document they point to.

| Entity | Definition | Owner |
|---|---|---|
| Item | A goal that outlives the session that found it, with a finish line checkable true or false | `protocol/backlog.md` (format), `bin/entity/backlog.mjs` (states) |
| Link | The branch that owns an item: today's `<id>.claim` file, same atomic `linkSync`, same content | `bin/entity/backlog.mjs` |
| Session log | What one session did and learned; unchanged | `protocol/log.md` |

Documents an item points to: plan (`Plan:`), proposal, wayfinder map, parent item (`Parent:`).
They hold no work state of their own.

### When an item is created

One rule: create an item when a goal must outlive the current session.
- Work a session starts and finishes (PR opened, decision recorded) needs no item: its log's Intent and the PR carry it.
- A session that stops before its finish line creates the item then (`/handoff` already does this).
- An idea or follow-up found mid-session is an item.
- A wayfinder map is one item of kind `decision`; its tickets are not items.
- A level-1 plan delivered as one PR per slice: one item per slice with `Parent: <item id>`.

Evidence: 29 of 41 items done 2026-11-04..07 were created and done the same day (findings problem 1).

### Kind replaces type

Frontmatter `kind: change|decision` replaces the id type token `fix|feat|discuss|spec|chore`.
- `change` ends in a merged PR.
- `decision` ends in a recorded decision: a merged proposal PR, or `backlog done <id> --evidence <path>` when no PR exists.
- New ids are the title slug; existing ids keep their prefix.
- orchestrate's entry gate refuses `kind: decision` instead of the `discuss` type.

### States, all derived

| State | Derived from | Set by hand |
|---|---|---|
| open | item file, no link | `backlog add` |
| active | link exists and its branch has a worktree; shown with age of the branch's last commit | `backlog claim` |
| review | the linked branch has an open PR | no |
| done | the linked branch's PR is merged (change), or `done --evidence` (decision) | decision without PR only |
| orphan | link exists, no worktree, no open or merged PR | no |
| blocked, parked | Todo lines, as today | Todo edit |

- PR state is read with `gh pr list --head <branch> --state all` on the item's repo host; `gh` is logged in to both `github.com` and `github.je-labs.com`.
  It is read by PR, not by git ancestry, so squash and rebase merges count.
- `bank backlog sync` applies the derived transitions: a merged item moves to `done/` with its link removed; an orphan link is removed and the item returns to open.
  It runs in the background at session start and on demand; it reads only items that have a link (7 today), and session-start context shows the cached state with its age when offline.
- A session ending changes no item state: "active" means a worktree exists, not that a session is alive.
  No liveness signal or lease is added.

### Handoff folds into the item

- The handoff doc's content moves into the item body under `## Notes`, rewritten by `/handoff`.
- `work/<project>/handoff/` and the `Handoff:` line are dropped; the 5 existing handoff docs migrate into their open items' Notes; a doc whose item is done is dropped (`handoff/main.md`: `feat-guard-engine-v2` is in `done/`).

### Wayfinder

- The map's Notes names its item: `Item: <id>`.
  The map loses its own `status:`; it is done when its item is done.
- Ticket files keep their status and claim, in one format: frontmatter `status: open|resolved|out-of-scope` and `assignee: <branch>`.
  `superseded` and `closed` map to `resolved`; a body `Claimed:` line moves to `assignee:`.
- `bank check` warns on a ticket with `assignee:` whose map's item is done.
- Wayfinder files stay in the repo under `docs/wayfinder/<topic>/` (rule unchanged).

### Plan and slice

- `Slice:` is dropped (0 uses in the bank today); a slice item carries `Parent:` and its own `Plan:`.
- "Task" means only a plan task; the parallel worktree in orchestrate step 2 is a "task worktree".

### Proposal status

Proposal `Status:` takes one of `proposed|accepted|superseded`; "implemented" is read from the item, not written in the proposal.
Today's values (accepted 33, approved 5, implemented 4, superseded 2, proposed 2, new 2) map: approved and implemented to accepted, new to proposed.

### Session-start context

- The item linked to this branch, in full.
- Other items one line each with their derived state, active and review first, cap 30 as today.
- Worktrees with no linked item, one line each: in-flight work without an item is visible.

### What changes for each entity today

| Today | After |
|---|---|
| `<id>.claim` "taken" | Link; displayed as active, review or orphan |
| `backlog done` after merge | Automatic via sync; by hand only for a decision without PR |
| `backlog release` | Kept; sync also removes orphan links |
| Item type token | `kind:` |
| `Handoff:` + `handoff/<branch>.md` | Item `## Notes` |
| `Slice:` | `Parent:` |
| Wayfinder map `status:` | Derived from its item |
| Wayfinder ticket `Claimed:` / `assignee:` | `assignee: <branch>` frontmatter |
| Proposal free-text status | `proposed|accepted|superseded` |
| Log, stub, `closed:`, `curated:` | Unchanged |
| Work doc types | Unchanged |
| git-guard "worktree has no claimed item" reminder | Dropped: a worktree without an item is allowed and shown at session start |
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
- Link: opus kept the atomic claim file as the branch link; sonnet dropped it for a branch name equal to the item id. Kept the file: JET repos reject a push whose branch lacks a Jira key (`knowledge/global/jet-github-branch-ticket.md` in the bank), so the item id cannot be the branch name.
- Wayfinder tickets: sonnet made them child items in the bank; opus kept them in the repo with the map linked to one item. Kept them in the repo: fewer items and the existing wayfinder-in-repo rule.
- Creation rule: sonnet created an item per PR or decision; opus only for goals that outlive a session. Took opus's rule: it answers "how many items to create" and matches the same-day data.

## Rejected

- GitHub Issues as the tracker: most bank projects are company repos where issues cannot be created freely; a hybrid restores two trackers. ADR 0034 keeps it as an upgrade path.
- Session lease or heartbeat: the problem is a claim read as liveness, not missing liveness; one weak external example (Kubernetes Lease).
- Dropping work doc types other than plan and proposal: report and audit are used (12 each); types carry no state.
- Changing the log reopen-on-edit rule: logs feed `/curate`; out of this problem.

## Risks

- Offline session start shows cached PR state; the age is printed beside it.
- A link to the wrong branch shows a wrong state; `bank backlog list` prints the branch and PR number for each linked item.
- Company PR flows that merge outside GitHub PRs would never reach done; then `done` by hand stays available.

## Out of scope

- The glossary duplicate-definition cleanup (`docs/spec/memory/README.md` restating glossary terms): separate item.
- Code, spec and skill edits: a plan follows acceptance.

## Migration (for the plan)

- 23 open items gain `kind:`; 7 links keep their file; 245 done items and all logs untouched.
- 5 handoff docs fold into open items' Notes or are dropped when their item is done.
- Wayfinder maps: add `Item:`, drop `status:`; tickets: normalise `status:` and `assignee:`.
- Code consumers of `bin/entity/backlog.mjs`: `context`, `log-stub`, `git-guard`, `serve`, `backlog`, `curate/commit`.
- Prompt sites: `protocol/protocol.md:63-65`, `protocol/backlog.md`, `protocol/handoff.md`, `protocol/glossary.md` Work section, `orchestrate/SKILL.md` steps 2 and 7, `orchestrate/references/planning.md:10`, `handoff/SKILL.md`, `auto-mode/SKILL.md` step 7 row, `docs/spec/memory/README.md` backlog section, a new ADR superseding ADR 0034's state sections.
