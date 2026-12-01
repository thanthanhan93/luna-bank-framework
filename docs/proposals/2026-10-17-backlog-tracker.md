# Proposal: backlog in an external tracker (GitHub Issues + Projects)

- **Status:** superseded by [ADR 0034](../adr/0034-backlog-replaces-state.md) (results: [../reports/2026-10-17-backlog-spikes.md](../reports/2026-10-17-backlog-spikes.md))
- **Date:** 2026-10-17
- **Source:** design discussion with the user, 2026-10-17 (this session; requirements from session f63f5c85). Supersedes the other session's `2026-10-17-backlog.md` (deleted; history up to 9816344); its useful points are merged below.
- **Report:** [../reports/2026-10-17-backlog-options.html](../reports/2026-10-17-backlog-options.html) (full comparison table, sources)

## Problem
A discovery session produces several topics, but there is no backlog to split them into separate sessions. Open items live in session logs, which `/curate` deletes, or in `state.md` "Brainstorm later". Requirements, in the user's words (2026-10-17):
- Only the user and the user's agents use it.
- Agents and the user both add tasks. The user sees status through comments and wants a board.
- Projects are "mostly repo but could be a workflow, tool, app, internal project". Mix: 70% company repos (github.je-labs.com), 20% personal repos (github.com), 10% non-repo.
- "Ko muốn làm phức tạp."
- Parallel sessions run on one machine only; network at session start (~1-2 s, with timeout) is acceptable. So a local atomic claim is enough; a cross-machine claim is not needed.

## Why a new evaluation
Earlier sessions compared only bank-internal shapes (plain file, Backlog.md, beads), because prompts said "zero-dependency" and ADR lines were used as filters. The user: "sai hướng là do bị ràng buộc bởi các ADR và handoff cũ ko đưa ra các option khác như git-issues jira obsidian". Here ADR 0032 is priced, not used as a filter. Lesson: `~/bank/knowledge/global/redesign-option-space-bias.md`.

## Options (fact-checked; details in report)
| Option | Verdict |
|---|---|
| A GitHub Issues + Projects | kept: `gh` + official MCP, board, comments, mobile, `gh` already authed with `project` scope |
| B Jira Cloud Free | kept: best board/mobile; site + auth + CLI/MCP setup |
| D Backlog.md | out: board on 127.0.0.1 only, no remote add/view |
| beads | out: no UI; Dolt is source of truth (ADR 0032:25) |
| F plain file in bank | kept: no UI or comments, but only option with an atomic claim (`linkSync`), offline, zero setup |
| E Claude Code Tasks | out: opencode cannot read it |
| C Obsidian | out: user does not use it |

No option has an atomic claim between two sessions of the same user; claim is a separate decision.

## Tool choice
| | A1 `tasks` repo on github.com | A2 `tasks` repo on github.je-labs.com | B Jira Free |
|---|---|---|---|
| Company PRs (70%) | URL only | cross-ref, `Fixes org/repo#N` | URL only |
| Personal PRs (20%) | cross-ref | URL only | URL only |
| Non-repo (10%) | yes | yes | yes |
| Setup | none | add `project` scope; Projects v2 on GHE unverified | site, auth, CLI/MCP |
| Risk | company task text on private github.com (user: "private là đc") | personal backlog on company infra | one more system and credential |

**Recommendation: A1.** One private `tasks` repo on github.com, one issue per task, label `project:<name>`, one user-level Project as board. Company tasks link je-labs PRs by URL. Cross-ref mainly buys auto-close on merge; agents close issues themselves. Move to A2 or B if missing cross-refs turn out to hurt.

## User weights (2026-10-17, report section 2b)
Weights 0-5: agent ops 5, mobile add 2, comments 1, board 4, any project kind 5, company PR link 1, personal PR link 1, claim 5, offline 3, setup cost 3, simplicity 2, data ownership 5, ADR fit 1.
Result: A1 77%, F 75%, B 72%, Backlog.md 68%, beads 59%, A2 56%.
- Changes after merging the other session's facts: offline weight 1 → 3, UI add 1 → 2, F claim score 2 → 3 (`linkSync` is atomic, and one machine is enough). Before: A1 79%, B 73%, F 71%.
- Board (weight 4) is what keeps A1 level with F (board weight 0: F 84%, A1 78%). User: mobile/comments are "tiện thì ok", not required.

## Decision rule (from the other session, agreed there)
Soft, not a count. For each weakness of an option: is it acceptable, and what does mitigating it cost (setup, `bank.mjs` lines, upkeep)? Weights rank; this rule breaks ties. Mark evidence H (hands-on) or D (docs only).

## Spike plan (user: "cả 3")
Each spike runs the same script on 6 real items (log 0753 + `state.md` "Brainstorm later") and reports: session-start line latency, two-worktree claim race outcome, lines added to `bank.mjs`, manual steps for the user.
1. Seed 6 items. 2. Session-start line "backlog: N open, M taken". 3. Two worktrees claim the same item. 4. Comment, close, view on board. 5. `/curate` moves one open item from a log into the backlog.

| Branch | Option | Setup |
|---|---|---|
| `spike-backlog-github` | A1 | create private repo `tasks` + user-level Project on github.com account thanthanhan93 (user approved 2026-10-17) |
| `spike-backlog-file` | F | none; claim via `linkSync` (~/bank/docs/luna-bank-framework/reports/2026-10-17-backlog/design-file.md) |
| `spike-backlog-jira` | B | user creates Jira site + token first (see handoff) |

Integration: `.worktrees/backlog-spike-integration` for results; spike branches are parked like `spike-fts5`, not merged to main.

Every spike also checks:
- No unexpected events: no writes into project repos, no auto-commit/push, git hooks or daemons, no item lost through `/curate`.
- Cost of owning: install per machine, upgrades changing format or commands, exit cost.
- Offline: create falls back to the session log; `/curate` promotes it later. Session start prints "backlog: unavailable" and `context` exits 0.

Per spike:
- A1 claim: each session comments `claim <session-id>`; the earliest server `created_at` wins (deterministic, unverified).
- B: `acli` is logged in to the personal site `thanthanhan9101.atlassian.net` (oauth, project `KAN`, verified 2026-10-17); REST fallback with `~/workspace/luna-bank-framework/.env`. `acli` was earlier on the company site: check `acli jira auth status` before writing. Count with `resolution = Unresolved` (no dependence on status names). The other session timed an `acli` count query at 1.9 s.

## Open decisions (one at a time)
1. Tool: A1 / F / B, after spikes.
2. Claim between parallel sessions: label `taken:<branch>`, Project field, or comment; mark then re-read.
3. What the bank keeps: logs, and `state/<branch>.md` pointing to issue #N; drop "Brainstorm later".
4. Session start: one line "backlog: N open, M taken" for the current project; skip when offline (`context` still exits 0).
5. `/curate`: turn open items in logs into issues before deleting logs.
6. ADR: 0032:12 already says "the bank is an interface; v1 storage git + markdown; adopting a tool is an ADR" (715d48b). A small ADR for the chosen tool; fix 0032:18 ("rewrite state.md") vs bank-protocol.md:14.

## Unverified
- Comments on Projects v2 draft items (avoided by using real issues).
- Editing a Projects v2 board on GitHub Mobile.
- Real latency of `gh issue list` at session start.
