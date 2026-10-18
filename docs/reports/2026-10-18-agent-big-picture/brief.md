# Brief: agent big picture, verify each direction and decide whether it belongs in the system
Shared by advocates, critics, implementers and reviewers. Session 2026-10-18 (orchestrator in worktree `.worktrees/agent-big-picture`).

## Problem, user's words (Vietnamese, voice-typed)
- 2026-10-18: "các đề xuất agent vẫn chưa tối ưu, at least là chưa nhìn ra toàn cảnh của project, đưa ra giải pháp nhưng sau đó nhận ra chưa nhìn thấy 1 số khía cạnh ... ví dụ code xong nhưng tổng thể thiết kế ko sạch, có thể cần refactor" = agent proposals miss whole-project aspects; the code works but the overall design is not clean and may need a refactor.
- Goal, round 1: "tìm hiểu kĩ, ý kiến từ nhiều hướng và các agent và đề xuất" = study it in depth, get views from many directions and agents, then propose.
- Goal, this round: "với mỗi hướng đi, verify + adr, kĩ càng với các critic để thảo luận sau đó thực hiện ... tới khi tạo PR riêng biệt. đầy đủ critic, review, implement. cần tìm hiểu nhiều solution và critic để chọn và đánh giá có nên đưa vào hệ thống ko" = for each direction: verify, write an ADR, discuss thoroughly with critics, then implement up to a separate PR per direction. Explore many solutions and judge whether each belongs in the system at all.

## Prior analysis (verify it, don't trust it)
- Findings 1-8, options A-D and earlier critic verdicts: `~/bank/work/luna-bank-framework/handoff/main.md`.
- Session log: `~/bank/work/luna-bank-framework/log/2026-10-18-1014-agent-big-picture.md`.
- Raw data in `/tmp/abp-keep/`:
  - `user-msgs.txt`: user messages from 48 sessions.
  - `loghist.txt`.
  - `brief.md`: the previous brief. It carries its author's blind spots.
- Lesson from round 1: the red-team critic read the raw data and found pace, the Claude/opencode split and the unused installed skills. The 6 agents working from the brief missed all three. Read raw data for your direction.
- Miss patterns:
  - P1: something is replaced without listing its outputs and consumers.
  - P2: a region is patched while it is churning or being redesigned, which is also the pace problem.
  - P3: a premise is recorded as fact.
  - Debt: facts restated across docs that drift, and duplicated procedures.

## Directions (one advocate each)
- A, critic + text:
  - `agents/critic.md`: add a consumer/output inventory for anything replaced or deleted (each item marked kept or dropped); tag premises as observed (command + output) or inferred; add the architect red flags from `~/.agents/skills/architect/references/design-red-flags.md`.
  - Add `## Invariants` to the repo CLAUDE.md, each backed by a test or check.
  - Propose (don't make) a change to the user-owned rule `~/bank/rules/global/review-discussion-style.md:10` that allows read-only impact reads.
- B, gate: a check at PR time (e.g. at `gh pr create`) that reaches Claude and opencode. It prints:
  - files changed that also appear in other worktrees or open PRs;
  - open backlog items on those files;
  - fix churn over 48h;
  - results of `node --test` + `bank check` + a doc-link check.
  
  Its output feeds the critic and the user. It overlaps the agent-workflow branch D4 (`git diff main...agent-workflow`).
- C, debt:
  - C1: fix the live doc drifts listed in the handoff, preferring to delete a restatement over updating it.
  - C2: key the session log by session id, so log-stub becomes a file-exists check and the regex at `bin/bank.mjs` ~276-314 goes. Feasibility unverified: how does the agent learn its session id in Claude and in opencode?
  - C3: one owner per fact; merge the curate procedure from `docs/spec/memory/curator.md` and `agent-skills/curate/SKILL.md`.
  - C4: a churn trigger (≥3 fix commits on one area in 48h) that nags `/improve-codebase-architecture <area>`.
- D, pace: a policy of one concept-changing PR per area at a time, rebased and tested on main before merge. This is the user's policy call; the advocate prices it and asks how it could be enforced or surfaced.

## Setting
- Repo: Node ESM `.mjs`, zero deps.
  - `bin/bank.mjs` (444 lines) is the CLI; tests run with `node --test bin/ adapters/`.
  - `hooks/hooks.json` holds the Claude plugin hooks: SessionStart context, SessionEnd/PreCompact log-stub, UserPromptSubmit/Stop context-guard.
  - `adapters/opencode/bank.js` is the opencode plugin.
  - `agents/critic.md` is symlinked to `~/.claude/agents/critic.md`.
  - Also: `agent-skills/`, `docs/spec/memory/`, `docs/adr/0032-0034`, `docs/proposals/`.
- Bank data lives in `~/bank`: `rules/` (user-owned, never edit), `knowledge/`, `work/`.
- Repo setup: no CI and no git hooks. Private repo on free GitHub, so no branch protection. Auto mode blocks `git push` and `gh pr create` (the user approves).
- Open PRs: check `gh pr view <n> --json state`; they may merge mid-session.
  - #21 touches bank.mjs, serve.mjs, serve.test.mjs.
  - #22 touches the handoff SKILL, bank.mjs, bank.test, ADR 0034, spec README.
  - #23 touches the curate SKILL, bank.mjs, bank.test, ADR 0034, backlog.html, spec README, curator.md.
- Both Claude Code and opencode are used. Only bank rules, `agents/critic.md` and `bank.mjs` reach both. `~/.config/opencode/AGENTS.md:10` ("do not give much weight to development cost") conflicts with the Claude lazy-dev style.

## Rules for advocates
- Verify every finding your direction rests on: re-run the command or read the file:line. Report each as verified or refuted, with evidence.
- Build the option space before applying constraints: ≥3 concrete solutions. Include external tools and systems (git hooks, GitHub Actions, existing linters/CLIs, Claude Code features, opencode features) and "do nothing". Repo rules and ADRs are costs to price ("violates X:line, superseding costs Y"), not filters.
- For each solution:
  - which pattern (P1/P2/P3/debt) it would have caught, replaying one real past incident on paper;
  - cost: lines, files, upkeep;
  - whether it reaches opencode;
  - how it fails: silent, noisy, or ignored.
- Verdict: integrate, don't, or defer with a trigger. For integrate, give an implementation spec a sonnet implementer can follow: files, functions, tests, a line budget, and which rule text it retires (net-zero rule lines).
- Read-only on the repo and the bank. Write only your report file.

## Rules for implementers and reviewers
- Use your own worktree `.worktrees/<branch>`, branched from main. Zero deps. Match the surrounding style.
- Tests must pass: `node --test bin/ adapters/` and `node bin/bank.mjs check`.
- Commit with a message ending `Co-Authored-By: Claude Code <noreply@anthropic.com>`. Don't push; the orchestrator does.
