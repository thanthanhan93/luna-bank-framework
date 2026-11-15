# Orca dispatch realign: research report

Date: 2026-11-08
Goal (user): "repo vừa trùng tu lại ý tưởng + concept kiểm tra lại orca dùng đc ko, còn hoạt động tốt vs bộ skill, agent, hook, guard của repo ko, đưa cho tôi bản proposal dựa trên các thay đổi, mục tiêu của dùng orca ko thay đổi nhưng cần align vs current state"
Under check: PR 302, branch `orca-skill-smoke-1106`: `docs/proposals/2026-11-06-orca-dispatch.md`, `agent-skills/orca-dispatch/SKILL.md`.
Item: `work/luna-bank-framework/backlog/feat-orca-dispatch-skill-smoke.md`.

## Report 1: repo drift vs the proposal and skill

ANSWER: The Orca design still works in principle. The role-file and skill paths are stale, but those are cosmetic. Three missing pieces break behavioural parity with the subagent each launch replaces.

**Breaks dispatch**
1. **Orchestrate skill and curate skill paths** - SKILL.md:50 and the proposal at :27, :55, :57, :95 cite `agent-skills/orchestrate/`, `agent-skills/curate/SKILL.md` and `.../agent-skills/curate/agents/curate-<stage>.md`. origin/main moved them to `agent-skills/orchestration/orchestrate/SKILL.md` and `agent-skills/user-invoked/curate/{SKILL.md,agents/curate-*.md}` (ls-tree). The curate role-file path in SKILL.md:50 is the one that fails at runtime: the brief points the agent at a file that does not exist. Fix: use the new paths.
2. **Missing `implementer-brief` step** - SKILL.md:49-54 has no pointer to it. origin/main orchestrate SKILL.md:45 runs `Skill(implementer-brief)` before every implement or fix brief. That skill requires file and line pointers, a checklist, earlier attempts for a fix, and proof of the full-suite exit code in the report. SKILL.md:53 asks only for "red evidence | pass or fail". Fix: add "run `implementer-brief` before writing the brief" and say that `REPORT:` carries the full-suite exit code.
3. **Missing plan-task and Ruling content** - SKILL.md:49 says "point at files". origin/main orchestrate SKILL.md:44 requires each brief to paste its plan task verbatim plus every `Ruling:` line touching it. SKILL.md:59 mentions only `Task <N>: done <sha>`. Fix: the brief pastes the task and its `Ruling:` lines. Add that a plan-wrong result is recorded as `Ruling: Task <N>: ...` by the coordinator, per orchestrate SKILL.md:48.
4. **Missing subagent-start inject** - the proposal's context-parity claim (:103) is stale. origin/main has a `subagent-start` guard (docs/map.md:32): Claude Code gets it via the `SubagentStart` hook. opencode gets it from `adapters/opencode/bank.js` on a child session's first context call. Tool-cap guards (`tool-cap-warn`, `tool-cap-block`) are keyed per `agent_id` and `agent_type`. An Orca-launched opencode session is not a child session, so it probably gets no inject and no per-type tool cap (inferred: I did not read `adapters/opencode/bank.js`). Fix: either state this gap in the skill and have the brief carry the budget text, or probe it in the smoke.

**Cosmetic path and wording**
- `pick-model` (SKILL.md:13): the band mapping still holds. Implement is S or M, plan and proposal M, and the opencode refs match. But the curate stages need re-checking. origin/main agents/curate-writer.md has `model: sonnet` (PR 336) where the PR branch says haiku. The writer is therefore M, not S, at SKILL.md:13 and proposal :74. The extractor stays haiku/S, the drafter sonnet/M. Fix: writer M.
- Proposal :72 and :27 cite the orchestrate model table. That table is now `pick-model` (`agent-skills/orchestration/pick-model/SKILL.md`). Fix: cite the skill.
- Orchestrate step numbers: the proposal :27 "steps 2 and 4" still match (split and worktrees at step 2, merge and verify at step 4). SKILL.md:65 "step 4" is correct. The curate "steps 2 and 6" (proposal :55) match. The curate `prep.mjs:38-56` cite (proposal :65) now sits at lines 38-58 and is roughly right. `prep.mjs:90` (:105) is now `:88-92`. `curate/SKILL.md:28` (:57) is now `:28-29`.
- Curate stage list: extract, validate, grep, inputs, write and draft in parallel, verify, apply, commit. This matches SKILL.md:9, which keeps validate, grep, inputs, verify and apply in session. Curate SKILL.md:18 and :39-42 say the cap is 10 and the retry uses `SendMessage` with a fresh-agent fallback. Both are consistent with SKILL.md:62.
- The `handoff` skill and handoff doc are gone (ADR 0039, `## Notes`). The Orca skill never mentions them, so nothing to fix. Orchestrate step 7 asks the user to run `/handoff`, which is outside the Orca skill.
- Kind, `.claim` and link: orchestrate step 2 now runs `bank backlog claim <id>` from the item worktree. The Orca skill creates parallel worktrees by hand (SKILL.md:19). It should state that a task worktree does not claim the item, and that the claim stays on the item worktree. This is inferred from `protocol/backlog.md:25`.
- `planning.md` slice plans: this is coordinator-side. A slice planner is an M call (planning.md step 3), so it fits "plan writing". The Orca skill needs no change beyond item 3.

UNVERIFIED: whether opencode Orca sessions receive the subagent-start inject, and whether `bank context agent` output differs. `bank context agent` still takes extractor, writer or drafter (`context.mjs:146`). The Orca wayfinder tickets (`docs/wayfinder/orca-ops-dispatch/`) were not read.

SOURCES: worktree SKILL.md and proposal; origin/main orchestrate, curate, pick-model, implementer-brief, writing-plans and planning.md; `agents/*.md`; curate agents; `bin/feature/curate/prep.mjs`, `role-prompt.mjs` and `context.mjs`; `protocol/backlog.md`; `docs/map.md`.

## Report 2: Orca CLI 1.4.245 capabilities

ANSWER: Every command and flag the skill uses is still valid in Orca 1.4.245. The `--worktree path:` selector is valid. A structured return path exists (`worker-start` plus `worker_done` plus `check --wait`). It is a supervised-worker mechanism, so it fits the skill only as an opt-in replacement, not a drop-in one.

FINDINGS:

| Command and flags | Status | Evidence (observed) |
|---|---|---|
| `agent launch --agent --worktree --prompt --model --json` | valid | `orca agent launch --help`: Usage line lists all five. The help lists `path:<path>` as a selector. |
| `--agent opencode` | inferred valid | The help says "Launch a known TUI agent" and does not list ids. Orca's orchestration skill says OpenCode `--model` works in an existing worktree. `account select` covers OpenCode. |
| `terminal wait --terminal --for tui-idle` | valid | Usage: `terminal wait [--terminal <handle>] --for exit\|tui-idle [--timeout-ms <ms>]`. Orca's `orca-cli` skill says to always pass `--timeout-ms`. |
| `terminal read --terminal --screen` | valid | Usage includes `[--screen]`. It reads the rendered frame. |
| `terminal send --terminal --text --enter` | valid | The help lists `--text` and `--enter`. It adds `--wait-submit` and `--retry-request`. |
| `worktree rm --worktree path:<p> --force` | valid | Usage: `worktree rm --worktree <selector> [--force]`. |
| Card comment: `worktree set --worktree <sel> --comment <text>` | exists | The help lists `--comment <text>`. `orca-cli` calls it "the short status line on the workspace card". |

- **Worktree rm side effect:** `worktree rm` also tries to delete the checked-out local branch, with or without `--force`. Orca keeps branches it knows predated the worktree and any branch it cannot prove is merged. If the skill runs `git worktree remove` first, then `orca worktree rm`, check what happens to the branch. (observed, help lines 21-23)
- **Return path (new):** Orca ships a structured return path.
  - Launch with `orca orchestration worker-start --spec "<task>" --worktree current|<existing selector> --agent opencode --model <ref> --json`. This creates the Task and the attempt.
  - The worker sends `worker_done --outcome succeeded|failed`, with a three-sentence summary and optional `--files-modified` and `--report-path` (`orchestration` skill, lines 93-97).
  - The coordinator waits with `orca orchestration check --wait --types "worker_done,escalation,question" --timeout-ms N --json`. Each batch needs `--ack <delivery_id>`.
  - A valid `worker_done` settles the Task and Dispatch itself. `worker-read --dispatch <id>` returns archived output. (observed)
  - This replaces the screen read and the REPORT line with a typed success or failure plus a report path. It also gives heartbeats, `ask` and escalation.
- **Fit constraints:**
  - Orca's `orchestration` skill (line 38) says to engage the Coordinator role only when the user explicitly asks to supervise, monitor or track completion. The `orca-cli` skill (line 31) forbids `task-create` and `dispatch --inject` for plain handoffs.
  - The worker must follow the heartbeat and `worker_done` protocol, so the preamble has to load in the opencode session.
  - OpenCode `--model` on a new worktree is unsupported: use `--worktree current` or an existing selector. Our skill uses existing worktrees, so this does not block it.
  - `orca worktree ps` and `worker-list` add observability.
  - The `orchestration coordinator-start` and `coordinator-stop` commands are retired.
- **Worktree placement:** `worktree create --help` does not say where Orca places worktrees. The skill's claim that it places them outside `.worktrees/` is unconfirmed. Our flow uses `git worktree add` plus `path:`, so this does not matter to the skill.

UNVERIFIED:
- Whether the live smoke of `agent launch --agent opencode` still works, since I launched nothing.
- Whether `worker-start --agent opencode` works end to end, and whether an opencode worker reliably sends `worker_done`.
- Whether Orca picks up a worktree made by `git worktree add` when launched by `path:`.
- Whether the `.lumen/contexts.json` plugin behaves the same under `worker-start`.
- I found no bundled changelog in `/Applications/Orca.app/Contents/Resources`, so "gained since 2026-11-06" is not dated.

SOURCES: `orca --help` and `orca <cmd> --help` for agent launch, terminal wait/read/send, worktree rm/set/create. `orca skills get orchestration --full` and `orca skills get orca-cli`. `agent-skills/orca-dispatch/SKILL.md` (PR branch). `~/.agents/skills/orchestration/SKILL.md`.

## Report 3: hooks, guards and session records on an Orca session

ANSWER: Nothing breaks. An Orca-launched opencode session is a top-level session, so it gets the full bank inject, every guard that does not key on `agent_id`, and a log stub. Three things are lost or noisy: the subagent-only guards never fire, each Orca session writes a stub that curate prep cannot exclude, and every dispatched session spawns its own `backlog sync --bg`.

FINDINGS (all observed, read in this run; no hook, session or sync was run):
- **Full bank inject (yes, fine)** - `adapters/opencode/bank.js:63-80` runs glossary, protocol, rules, works, index and skills on the first model request. It is keyed to the session's own directory, from `session.get`. Works and claimed-item context resolve by branch (`bin/feature/context.mjs:60-67`), so an item worktree shows its claimed item and the main checkout shows none.
- **`backlog sync --bg` per session (yes, noise)** - `bank.js:70-74` spawns one detached sync per new session. N Orca agents mean N syncs, each walking items and calling `gh pr list` (`bin/feature/backlog-sync.mjs:20-35`). I found no throttle or lock in the files I read. A race on the move to done/ is handled (`moveToDone` returns false on ENOENT). Fix only if smoke shows `gh` load.
- **Subagent-only guards (no, lost)** - `tool-call-inject`, `tool-cap-warn` and `tool-cap-block` all return `fire:false` without `agent_id`. For example `tool-cap-block/check.mjs` returns `{fire:false}` when `!id`. `bank.js:59` (`who()`) sends `agent_id` only when `res.parentID` is set. An Orca agent therefore gets no tool-call budget text, no 80% warning and no hard cap. This is decision 5's lost behaviour, and it is wider than `disallowedTools`. Fix: the brief states the budget and write boundary, or add a guard keyed on an env marker. That is a design choice, so I propose no code.
- **`subagent-start` (no, lost)** - the opencode path fires it for child sessions only (`bank.js:82-91`, `protocol/guard.md:55`). The Orca agent gets the session-start inject instead, which is bigger but carries no subagent text.
- **Other guards (yes, fine)** - `before-tool` and `after-tool` run on every session (`bank.js:111-143`). `pull-main` (after-tool, `gh pr merge`) can fire on an implementer that merges. The `prompt-submit` context-check fires on turn end for non-child sessions (`bank.js:181-189`). This is the right behaviour for a long-running worker.
- **git-guard (yes, fine)** - it runs only on Bash commands matching `push|checkout|switch|commit|worktree` (`bin/feature/git-guard.mjs:17`).
  - It denies branch switches in the main checkout, which is correct for curate agents there.
  - The "no linked item" reminder fires only on `git worktree add -b` (`git-guard.mjs:67-80`), not on a plain implementer in an existing worktree.
  - It denies a push to a branch whose PR is already merged (`git-guard.mjs:55-61`).
- **Stubs and logs (yes, noise)** - `stub()` at `bank.js:157-168` skips only child sessions, so each top-level Orca session writes a stub on every turn end. `project()` maps worktrees to the repo name (`bin/infra/git.mjs:15-18`). `stubNoise` drops only stubs with no signals and no user turns, tools or bank writes (`bin/entity/stub.mjs:65-71`). A curate agent that reads files counts as tool use, so its stub is kept. Implementer stubs carry `item:` (`stub.mjs:105-106`), which is legitimate curate input.
- **`--skip-session` (partial, risk confirmed)** - it takes one id (`prep.mjs:38-56`) and matches the stub's `session:` line by prefix, plus the filename id from `slice(0, 8)`. opencode filenames use the last 8 characters of the session ID (`bin/source/opencode.mjs:39`), so only the `session:` match works for opencode. It cannot exclude the N curate-agent sessions. Fix options: repeatable `--skip-session`, or skip stubs whose `cwd` or `branch` match a run marker. I found nothing that identifies an Orca agent.
- **Plugin and symlinks (fine)** - `bin/feature/setup.mjs:84-93` links `plugins/memory-bank.js` and `agents/{reviewer,thinker,implementer,researcher}.md` into `~/.config/opencode`. The curate agents come in through `agentDirs` (`setup.mjs:68`). The plugin is loaded per opencode server, not per worktree.

UNVERIFIED: whether an Orca-launched opencode loads the plugin at all, since it depends on `~/.config/opencode` and the server. Also whether `parentID` is unset, and whether opencode `session export` works in Orca's server (stubs need it). Also gh rate limit under N syncs, and whether `.lumen/contexts.json` or Orca worktrees outside `.worktrees/` change `project()`.

Only a live smoke settles these:
- Does the inject appear on turn 1 and on a later turn?
- Is a stub written and does it hold real content?
- Do the N concurrent syncs and log-sweeps finish cleanly?

SOURCES: `docs/map.md`, `hooks/hooks.json`, `adapters/opencode/bank.js`, `bin/feature/{git-guard,log-stub,backlog-sync,context,setup,curate/prep}.mjs`, `bin/entity/{stub,guard}.mjs`, `bin/source/opencode.mjs`, `protocol/guard.md`, `~/bank/guards/global/*`, PR-branch proposal.

## Decision

Thinkers: sonnet (M) and opus (L), given the goal, this report, the proposal and the skill. Both top picks match on every question; taken as is.

- **Q1 return path: keep `agent launch` + `terminal wait --for tui-idle --timeout-ms <ms>` + one `terminal read --screen` for the `REPORT:` line.** Git and exit codes stay the verdict.
  Rejected: `orchestration worker-start` + `worker_done` - unproven for an opencode worker, couples to Orca's supervised coordinator role the user did not ask for. Flip: smoke shows the `REPORT:` line truncated or `tui-idle` firing mid-turn, and a `worker-start --agent opencode` probe delivers `worker_done` reliably.
- **Q2 lost subagent-only behaviour: the brief carries the role's tool budget (`tool-call-inject` body and its cap) and write boundary as text;** the hard cap (`tool-cap-block`) stays lost, bounded by the visible card and `--timeout-ms`.
  Rejected: a session marker read by the adapter and guards - code in two layers, `agent launch` has no env channel, no observed runaway. Accept-and-note only - one brief line closes most of the gap. Flip: a dispatched agent overruns its budget or loops.
- **Q3 curate-agent stubs: curate stages stay subagents; curate drops out of Orca dispatch.** The proposal's own revert rule now triggers: `stub()` skips only child sessions (`adapters/opencode/bank.js:157-168`), `prep.mjs:38-56` excludes one id.
  Rejected: repeatable `--skip-session` - `agent launch --json` returns a terminal handle, opencode session id unverified. Run marker in stubs - new stub-format contract for a short stage that gains little from a card. Ship and smoke - knowingly feeds noise to `/curate`. Flip: user wants curate on cards and a probe shows the launch exposes the opencode session id.
- **Q4 one `backlog sync --bg` per dispatched session: ignore;** with curate out, N is a few parallel implement tasks; the done/ race is handled.
  Rejected: suppress sync for dispatched sessions - no observed load. Flip: smoke shows `gh` rate-limit or overlapping sync failures; then a lock in `backlog-sync.mjs`.
- **Q5 proposal and skill edits:** decision 3 becomes "curate unchanged" (writer band fix moot); context-parity evidence becomes "full session inject, no subagent text, no hard cap"; a task worktree does not claim the item; the smoke first checks that the bank plugin loads in an Orca opencode session and its inject shows on turn 1 and a later turn (fail = whole dispatch reverts to subagents, added to "What would change this"); `orca worktree rm` also tries to delete the branch; "Orca places worktrees outside `.worktrees/`" is unconfirmed and irrelevant, reword; mechanical fixes: new skill paths, `pick-model` cite, `implementer-brief` step, plan task + `Ruling:` lines pasted, `REPORT:` carries the full-suite exit code.
