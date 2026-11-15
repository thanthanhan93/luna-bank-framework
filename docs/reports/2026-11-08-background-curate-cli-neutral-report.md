# Background curate realign: CLI-neutral, cost vs value

Goal (user, 2026-11-08): "Background curate là 1 điểm đáng giá, proposal hiện tại ko giải quyết đc cho opencode hay pi, repo vừa trùng tu lại ý tưởng + concept nên cần align lại xem có phương án mới hay sửa chữa gì ko; quan trọng là balance cost + hiệu quả; rules + skills vẫn do người dùng duyệt, nhưng nếu chạy được background, một thời điểm người dùng duyệt 1 lần + phải đợi cũng là 1 option tốt."

Item: background-curate-outside-the-main-session.
Prior design: PR 195 (`origin/background-curate-1031`), proposal `docs/proposals/2026-10-31-background-curate.md` on that branch.

## R1. Repo state vs PR 195

ANSWER: Main restructured the whole tree after PR 195 branched. `bin/*.mjs` is now `bin/{feature,entity,infra,source,cmd}/`, and `agent-skills/curate/` is now `agent-skills/user-invoked/curate/`. The writer now runs on sonnet and writes once, and the work layer, ledger and `item:` stub line are new. PR 195's runner is hard-wired to `claude -p`. opencode has a per-turn event but no session-end event. pi has a real session-end event (`session_shutdown`).

1. Main commits since 10-31 touching /curate:
- `e201c6d`, `a3e8bce` (PR #336): writer judges first and writes once, and moves to sonnet. `agent-skills/user-invoked/curate/agents/curate-writer.md:5` has `model: sonnet`. Proposal: `docs/proposals/2026-11-08-curate-writer-writes-once.md`. Cause: a haiku writer run took 19.5 min and $1.69 (proposal lines 10-12).
- `24661a3`, `e8258e9` regrouped skills into `orchestration/` and `user-invoked/`. `agent-skills/curate/` no longer exists on main.
- `docs/map.md:38-47` places curate code under `bin/feature/curate/{prep,validate,verify,apply,commit,repo-grep,inputs}.mjs`.
- `docs/map.md:67,117` show the ledger `curate/decisions.jsonl` owned by `bin/entity/ledger.mjs`. Skill-layer decisions are in the ledger, and the drafter takes `decisions-skill.txt`.
- ADR 0039 (`dd00edf`, work layer) added backlog `kind`/`link`/derived state. Stubs carry `item:` (`docs/spec/memory/adapters.md:19`).
- Skill route: the drafter picks rule, learned skill or skip per lesson (`docs/map.md:42-43`).
- `docs/spec/memory/curator.md:33-35` and `adapters.md:44` still say "ADR 0032 keeps curation manual". `curator.md:34` still says writer "haiku", which is stale.

2. PR 195 Claude-specific sites (merge state dirty, 54 files):
- Runner: `bin/curate-bg-agent.mjs:55` does `spawn('claude', agentArgs(...))`, with the argv at `:39-43` and `BG_MODEL='haiku'` hard-coded at `:8`.
- Gate: `bin/curate-runs.mjs:102-106` returns `no-claude` unless `claude` is on PATH.
- Claude hook: `hooks/hooks.json` runs a third SessionEnd command, `bank.mjs curate --bg --quiet || true`.
- pi: `adapters/pi/bank.ts` runs `detached(['curate','--bg','--quiet'])` in `session_shutdown`. The trigger is neutral, but the runner still needs `claude`.
- opencode: the PR has no opencode trigger.

3. End events on main:
- opencode has no session-end event (`adapters/opencode/bank.js:156-157`). It spawns a detached `log-stub` at turn end (`session.execution.succeeded`), main sessions only (`:161`). `setup` spawns `log-sweep --bg` once per plugin start (`:38-44`).
- pi has `session_shutdown` (`adapters/pi/bank.ts:178`), which already spawns `log-stub` and `sync --bg`. It also has `session_start`, which spawns `log-sweep --bg` and `backlog sync --bg` (`:132-135`).

4. PR 195 parts vs the redesign:
- Concept unchanged, path changes only: the gate (settled uncurated logs, lock, no open run, 6 h failed cooldown), `status.json`, staging under `.cache/curate/<run>`, `BANK_BG` isolation, and `/curate review` with staged-note promotion.
- Needs rework:
  - Every `bin/curate-*.mjs` module path.
  - ADR 0032, `curator.md` and `map.md` edits.
  - The `curate-writer.md` edits.
  - The ROLES budgets, which were sized for a haiku writer.
  - The SessionStart notice in `bin/context.mjs`, which `f998883` changed.
  - The drafter skill route and ledger inputs in the bg driver.
- Smoke: 526 s wall, 13 units, 0 drafts, 3 updates, 14 new. 10 near-duplicate notes were left staged outside the manifest.

UNVERIFIED: whether PR 195 tests pass on main.

## R2. Headless runner per CLI

ANSWER: All three CLIs can run one headless call through 9router with a cheap model. Claude Code and pi did so on this machine, and opencode ran too. opencode has no budget cap and no flag to skip plugins. Only Claude Code returns a cost figure and has a budget cap.

- Claude Code:
  - `claude -p "say ok" --bare --output-format json --max-budget-usd 0.05 --model role-fast --tools ""` returned success with `total_cost_usd 0.000138`.
  - It has `--agent`, `--agents <json|file>`, `--system-prompt[-file]`, `--json-schema`, `--tools`, `--allowedTools`, `--permission-mode` and `--settings`. It has no `--max-turns`.
  - `--bare` skips hooks, plugins and CLAUDE.md, and reads only `ANTHROPIC_API_KEY` or `apiKeyHelper`. The model must be a 9router alias: `haiku` gave `unrecognized_model`, `role-fast` worked.
- opencode:
  - `opencode run --format json --model 9router/role-fast "say ok"` worked.
  - It has `--agent` and `--auto`. The v2 permission rules use globs per action, so a staging path can be the only edit target (from docs, not run).
  - Cost is reported as 0 through 9router. "say ok" took 38563 input tokens, mostly plugin and system overhead.
  - It has `steps` (max steps) but no dollar cap.
  - No flag disables plugins, so `memory-bank.js` loads in the child and recursion risk is real.
- pi:
  - `pi -p --mode json --no-session --no-tools -ne -ns -nc --model 9router/cc/claude-haiku-5-5 "say ok"` worked with 3333 input tokens.
  - It has `--tools` (allowlist), `--append-system-prompt` (text or file) and no agent-file flag.
  - Cost is reported as 0 through 9router. It has no budget or turn cap.
  - `-ne` (no extensions), `-ns` and `-nc` isolate the child.
- One model for all three: each reached 9router, under a different name per CLI (`role-fast`, `9router/role-fast`, `9router/cc/claude-haiku-5-5`).

UNVERIFIED:
- Write limited to one directory in any CLI.
- Plugin hooks staying off under `claude --bare`.
- opencode and pi permissions in a real run.
- A timeout flag in any CLI.

## R3. Cost and time today

ANSWER: In-session /curate cost 1.0-8.0 USD per run over 8 runs. The orchestrating main session was the largest share, about 40%. Wall time was 3-34 min, including user review waits. No real run has a writer or drafter cost recorded in `status.json`.

| Item | Number | Source |
|---|---|---|
| In-session cost per run, 8 runs | 1.01-8.04 USD, sum 27.34 | `.cache/cost/ledger.jsonl`, usage rows joined on committed curate runs |
| Cost by role, sum of 8 runs | orchestrator 10.97, writer 5.64, extractor 4.36, drafter 3.68, dedup 1.78, general-purpose 0.93 | same |
| Per run, units → USD | 10→8.04, 3→3.80, 5→1.01, 10→1.23, 15→2.92, 10→2.42, 28→5.46, 22→2.46 | same |
| Wall time, `units.json` → `committed.txt` | 2.8-34.2 min | `.cache/curate/<run>/` mtimes |
| Extract wall time | 0.4-4.6 min | same |
| `apply.json` → `committed.txt` | 0.1-0.2 min | same |
| Uncurated now | 16 (10 stubs, 6 logs) | `bin/entity/` helpers over `work/*/log` |
| Log files per day, all projects | 23-117, typically 25-65 | same |

- The mechanical stages (extractor plus dedup) cost 6.14 of 27.34 USD. The orchestrator's 10.97 USD includes the review turns, so its mechanical share cannot be separated.
- Only step 8 (y/n/e review of rule and skill drafts, note veto, then `apply --yes`) and step 9 (`commit`) need the user. The evidence gate (`curate grep`, `curate verify`) runs unattended (`agent-skills/user-invoked/curate/SKILL.md` steps 4, 7, 8).
- `curated:` is written by `bank curate commit` (`bin/entity/log.mjs:26`).

UNVERIFIED:
- ADR 0037 was not read.
- The ledger dedupe key is inferred.
- Some runs from 10-26 to 10-29 have no usage rows.

## R4. Triggers (verified 2026-11-08)

ANSWER: Session start is the only trigger verified on all three CLIs, and it costs about 40 ms per gated spawn. Session end covers Claude and pi only. Turn end works on all three. launchd would work but needs setup; `bank setup` has no launchd or cron code.

| Trigger | Claude | opencode | pi | Latency to run start | Failure modes | Setup cost |
|---|---|---|---|---|---|---|
| Session start | VERIFIED (`hooks.json` SessionStart, matcher startup\|resume\|clear\|compact) | VERIFIED: `setup` runs once per server; per session start only the `context` hook miss branch (`bank.js:~71`) | VERIFIED (`bank.ts:132-135`) | next session start, can be days | needs a new session; fires on resume, clear and compact | none, wiring exists |
| Session end | VERIFIED (10 s timeout) | none (`adapters.md:59`) | VERIFIED (`bank.ts:178`) | the closing session's logs are not settled yet (45 min `LOG_FRESH`) | misses a killed process | none |
| Turn end | VERIFIED (`Stop`, `hooks.json:120`) | VERIFIED (`bank.js:183`) | VERIFIED (`agent_settled`, `bank.ts:161`) | next turn | each turn pays the ~40 ms gate | small |
| launchd | CLI independent | | | at the schedule, or next wake (`StartCalendarInterval` coalesces missed runs) | shell env not inherited; 9router is not a service | plist plus env file, none in repo |
| cron | CLI independent | | | skipped during sleep (`man launchd.plist`) | same env issues | crontab plus env |

- 9router runs as a manual process (`node /opt/homebrew/bin/9router`, pid 52395). It has no launchd entry and `~/Library/LaunchAgents` is empty, so after a reboot nothing listens on 20128.
- `ANTHROPIC_AUTH_TOKEN` is defined only inside the `claude-9r()` function in `~/.zshrc:204-212`. `NINEROUTER_URL` and `NINEROUTER_KEY` are exported there. Neither `~/.claude/settings.json` nor `~/.zprofile` sets the token or `MEMORY_BANK`.
- PR 195 gate: `settledLogCount(project) < CURATE_AT` (5), where settled means non-stub, uncurated and not fresh (not closed and mtime under 45 min). Other checks: `RUN_STALE_MS` 2 h, `FAILED_COOLDOWN_MS` 6 h, `bg.lock`, and `claude` on PATH.
- Non-stub logs per day, all projects, 11-02 to 11-08: 16, 9, 10, 10, 31, 12, 9.
- Gate cost: `node bin/bank.mjs curate --help` took 0.04 s real on each of 3 runs.

UNVERIFIED:
- Whether a detached child survives the CLI exiting.
- Per-project settled counts.
- Gate cost with real log reads.

## Decision

Two thinkers, sonnet and opus, worked independently from R1-R4. Neither saw the main session's draft.

Winner: a fresh design on origin/main that carries over PR 195's ideas but not its code.
- **Trigger:** a detached `bank curate --bg` at session start in all three CLIs, plus the same command run by hand.
- **Runner:** a Node `fetch` to 9router. No agent CLI.
- **Unattended:** prep through verify, staged under `.cache/curate/<run>/`.
- **The one wait:** `/curate review`.
- Both thinkers picked this on every dimension.

Disagreement, writer and drafter inputs:
- Sonnet: no tools; prep inlines the source lines, rule and skill text, and grep hits.
- Opus: two read-only tools that Node implements (`read` scoped to bank and repo, `search` running `bank search`).
- Pick: inline first, because it is the smaller change when the two tie on the goal. The tool loop is added only if a replay of a committed run shows an inline writer or drafter losing quality.

Rejected:
- **Rebase PR 195 (Claude-only):** it leaves opencode and pi unsolved, which is the stated goal, and every module path has moved (R1).
- **Runner per CLI (claude / pi / opencode):** three sandbox stories; opencode cannot disable plugins, costs 38.5k tokens of overhead per call and has no caps (R2).
- **`claude -p --bare` runner for all:** it needs Claude Code plus auth in children spawned by pi and opencode, and hooks staying off under `--bare` is unverified (R2). It becomes the winner if the user confirms Claude Code is always installed: the agent files and `--max-budget-usd` are reused (opus reversal condition a).
- **Session end:** opencode has none, and the closing session's logs are not settled for 45 min (R4).
- **Turn end:** redundant with session start and pays the gate every turn. It is a fallback only for opencode, if its per-session hook does not fire (R4).
- **launchd/cron:** 9router is a manual process that is likely down at the scheduled time, the token is not in the launchd env, cron skips runs during sleep, failures are silent, and no install code exists (R4).
- **Do nothing:** 1-8 USD per run in the main session, a 3-34 min wait, and it relies on remembering (R3).

Open research that can flip the runner:
- Can a replay with inlined inputs match a committed run?
- Can a child spawned by pi or opencode read the 9router key?
- Is 9router billed metered or flat?
- Does a detached child survive the CLI exiting?

## Decision update (round 2, after new facts)

New facts, observed 2026-11-08:
- `claude`, `pi` and `opencode` are all installed at `/opt/homebrew/bin`.
- `claude-9r()` sets `ANTHROPIC_AUTH_TOKEN=$NINEROUTER_KEY`, and `NINEROUTER_KEY` is exported in `~/.zshrc`.
- Together these meet reversal condition (a) of the runner decision.

Both thinkers, sonnet and opus, now pick the same answer on every question:

| Q | Pick |
|---|---|
| Runner | `claude -p --bare` on 9router, behind a one-function runner seam. Node direct comes later, and only if one of its reversal conditions holds. |
| Trigger | Session start in all three CLIs, plus manual. No cron: the next SessionStart reports the run either way. |
| Ready-run wait | No time expiry. The gate already refuses a new run while one is ready, so runs never pile up. At review, units whose targets changed since the run started are dropped and released. |
| Lock | Global: one run at a time across projects. Knowledge and INDEX are shared. In-session `/curate` takes the same lock. |
| Review | Notes promoted unless vetoed; rules and skills y/n/e; one commit. The verify orphan check must ship. |
| PR 195 | Close it when the new PR opens. Port its ideas and tests, do not rebase. |
| Pipeline | One Node driver for both modes. The agent files keep their tools and stay the only role contract. The writer needs a staged mode (write limited to `<run>/`). |

This supersedes the runner pick and the "inline first" sub-pick in `## Decision`.
The biggest saving comes from replacing the orchestrator with the driver (10.97 of 27.34 USD), and either runner gets it.

Open:
- Write confined to `<run>/` under `--allowedTools`.
- Hooks staying off under `--bare` in children of pi and opencode (wayfinder ticket 01, running).
- Whether 9router is billed metered or flat.
