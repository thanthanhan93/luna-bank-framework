# 0039: Work layer: links mean ownership, item state is derived

- **Status:** accepted (proposal [2026-11-07-work-layer-rework](../proposals/2026-11-07-work-layer-rework.md), merged in PR 317: merged = accepted, proposal Status rule 141-145)
- **Date:** 2026-11-08
- **Source:** proposal 2026-11-07-work-layer-rework; evidence `docs/research/work-layer-rework/findings.md`.
- **Supersedes:** the ADR 0034 sections "Status is derived", "Claim", "Done", "Session start", "Who writes", "Work without an item" (proposal header line 6; `docs/adr/0034-backlog-replaces-state.md:32-38`).

## Context
- No unit of work has one definition and one state machine; status is set by hand in several stores (proposal 8-16).
- An item is created at 6 sites with no shared rule and plays three roles: idea for later, session ticket, PR (proposal 12-13).
- A claim records a branch but reads as "someone is working": of 8 live claims on 2026-11-07, 2 point at merged PRs and 1 at an open PR with no worktree (proposal 14).
- PR merge closes nothing: `backlog done`, `log-close`, worktree removal and handoff removal are four manual steps (proposal 15).
- Wayfinder maps, tickets and proposals each carry a hand-set status that drifts from items (proposal 16).

## Decision
- **Link:** the item's `<id>.claim` means ownership, never liveness (line format: `prompts/protocol/backlog.md`); readers compare line 1 only; closing a session changes no item state (proposal 29-45).
- **Creation rule:** create an item when a goal must outlive the current session; work that lands in its session needs none (proposal 46-55).
- **Kind** is frontmatter metadata with four values; the done rule is the same for all kinds; ids carry no type prefix (proposal 57-72).
- **States:** item state is derived from link, PR and worktree, with flags; definitions and precedence live in `prompts/protocol/glossary.md` `Item status` (proposal 74-92).

  > Update (2026-11-28): Item state now uses explicit `status:` frontmatter lanes (`bin/entity/backlog.mjs:27-28,427`, `prompts/protocol/kanban.md:1-32`).
- **Transitions:** sync on landing removes the link and writes the `Done:` line; Todo lines are steps done before merge; no automatic link removal, an idle link is released by hand; parent nudge `<id>: all children done`, no automatic close (proposal 94-106).
- **Sync read:** `gh pr list --head <branch> --state all --json number,state,baseRefName,mergedAt` in the recorded checkout; state changes only on an answer from this run; concurrent syncs treat an existing `done/` file as done (proposal 100-111).
- **Handoff** folds into item `## Notes`; the item `Parent:` line replaces the slice line (proposal 113-124, 147-150).
- **Wayfinder:** map item and ticket status are read from content; the file-location rule lives in the bank rule edited by slice 5 (proposal 126-139).
- **Proposal status:** merged = accepted; a replacing proposal adds `Superseded by: <path>`; new proposals carry no `Status:` line; existing lines stay as history (proposal 141-145).
- **Session-start context:** linked item in full, other items one line each, worktrees without or of done items, idle links, parents with all children done, open Todo lines of items done in the last 2 days (proposal 164-171).

  > Update (2026-11-28): `bank context` no longer injects backlog state at session start (`bin/feature/context.mjs:158`, `hooks/hooks.json`).

## Consequences
- A failed `gh` read leaves state as last read, flagged with its age (proposal 228).
- Idle links accumulate until released; session start lists them (proposal 229).
- A link to the wrong branch shows a wrong state; each item line prints branch and PR number (proposal 230).
- Merges outside GitHub PRs never reach done by sync; `backlog done --evidence` stays available (proposal 231).
- `bank backlog sync` needs network and `gh` (proposal 100-101).

## Rejected options
- **GitHub Issues as the tracker:** company repos cannot create issues freely; a hybrid restores two trackers (proposal 216).
- **Session lease or heartbeat:** the problem is a claim read as liveness; the link meaning ownership solves it (proposal 217).
- **Automatic worktree removal:** hard to reverse; listing as cleanup is enough (proposal 218).
- **Migrating old proposal `Status:` lines:** history, not state (proposal 219).
- **Todo-gated done:** 162 of 246 done items keep open lines (proposal 220).
- **Automatic removal of links with no PR:** an offline or failed `gh` read looks like "no PR" (proposal 221).
- **Automatic parent close:** needs the full child set known (proposal 222).
- **Kind in the id prefix:** a rename breaks the `(backlog <id>)` log tags; frontmatter keeps kind editable (proposal 223).
- **A two-value kind:** fix, feat and chore read better and share one lifecycle (proposal 224).
