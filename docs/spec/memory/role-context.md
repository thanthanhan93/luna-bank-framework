# Memory: role session context

## Purpose

The role context matrix: what a session running each role receives from the bank on each CLI, as observed by live probes on 2026-11-24, and the target per the owner decision of 2026-11-24.
The fix items `work/luna-bank-framework/backlog/done/worker-sessions-get-subagent-context-2026-11-25.md` and `work/luna-bank-framework/backlog/done/onboard-agy-onto-the-bank-2026-11-24.md` (both done) took their cell values from this file; the open agy gaps are in [adapters](adapters.md) "agy".

## Terms

Session kinds and roles (terms owned by `prompts/protocol/glossary.md`: Dispatcher, Item lead, Worker, Role):

- **dispatcher** (glossary Dispatcher): a main session the user opens and runs `/dispatcher` in (`prompts/commands/dispatcher/SKILL.md`); takes tasks, dispatches leads, never works task code.
- **brainstormer**: a main session the user opens and runs `/brainstormer` in (`prompts/commands/brainstormer/SKILL.md`).
- **lead** (glossary Item lead): a session Orca dispatches to own one backlog item to a merge-ready PR (`prompts/commands/lead/SKILL.md`).
- **worker roles**: the roles (glossary Role: reviewer, implementer, researcher, ... each one `prompts/agents/*.md` file) a Worker acts as.
  A worker role runs in one of two channels: an **in-session subagent** (Claude Code Task spawn, opencode subagent spawn) or an **Orca-dispatched top-level session** (`orca orchestration worker-start`, which passes no role flag; the role travels in the spec text, so the session is role-blind to the host).

Channels and markers:

- **Claude Code main session**: `SessionStart` hooks inject the main set; when `ORCA_TERMINAL_HANDLE` is set, `SessionStart` checks `bank:.cache/role-map/<handle>.json` (written by `bank ledger-hook` on `PostToolUse` of `orca orchestration worker-start` from the spec role line, with optional `item` attribution and `orca orchestration worker-show` fallback when the output omits the terminal; `bank role-register` stays as the manual command), polling up to `BANK_ROLE_MAP_WAIT_MS` (default 5 s) only when `ORCA_AGENT_LAUNCH` is set and `bank:.cache/role-map-spawning` (written by `bank ledger-hook` on `PreToolUse` of `orca orchestration worker-start`) is fresh within `BANK_ROLE_MAP_SPAWNING_MS` (default 15 s), and returning main immediately with no miss log otherwise: `lead` or unregistered handles keep the full main set (`lead` still records its session role in `.cache/role-map-worker-sessions` for audit counts without skipping stubs), while worker roles (`reviewer`, `implementer`, `researcher`, `thinker`, `dumbee`) omit `glossary`, `protocol`, stubs, `curate-bg`, `audit snapshot`, and `context-check` nudges, inject `subagent-start` at `SessionStart`, mark `session_id` as a worker session for `log-sweep`, and carry `top_level_worker: true` in guard events.
- **Claude Code subagent**: `SubagentStart` runs `context subagent --cli claude` and `guard run subagent-start`; the harness also loads `~/.claude/rules/bank` (symlink to `bank:rules/global/`) and the skills dir for subagents.
- **opencode main session**: the plugin context hook joins glossary, protocol, rules `--global` and skills (`adapters/opencode/bank.js`); it never joins INDEX.
- **opencode child session**: `parentID` set, `ORCA_TERMINAL_HANDLE` mapped to a worker role via `context role` (overrides `BANK_DISPATCH=1`; `lead` keeps main context), or the process marked `BANK_DISPATCH=1` without `ORCA_TERMINAL_HANDLE` (`adapters/opencode/bank.js`); it gets `context subagent --cli opencode` and `subagent-start` only.
  Under `opencode serve`, the `bank-session-handle` TUI plugin (`adapters/opencode/session-handle/tui.js`) binds only the non-child session shown by its tab (`ctx.ui.router.current().sessionID`, checked on events and a short interval tick) to `ORCA_TERMINAL_HANDLE` in `bank:.cache/opencode-session-handles/<sid>.json`, creating the file once and never overwriting an existing one; both `adapters/opencode/bank.js` and `bank context role --session <sid>` read that map instead of the server process env.
  Other env markers (`BANK_DISPATCH=1`) reach the plugin only when opencode runs in-process (`--standalone`); a plain `opencode run` attaches to the shared background service without inheriting the caller's env (probes P4, P5).
- **agy**: adapter `adapters/agy/bank.mjs` is installed by `bank setup` as the `luna-bank` entry in `~/.gemini/config/hooks.json`; the probes P11 (before the adapter) and P12, P13 (with it) below show what reaches a session.
- **bot session**: a session whose `ORCA_TERMINAL_HANDLE` is empty and whose `cwd` is `~/.orca/bots/<Name>` takes its role from the bot home (`Reviewer` → `reviewer`, `Dispatcher` → `dispatcher`, `Brainstormer` → `brainstormer`) at `SessionStart` with no pre-launch registration or role-map polling; when `ORCA_TERMINAL_HANDLE` is set, its role-map entry still takes precedence.

Context parts: glossary, protocol, rules project, rules global, skills project, skills global, guards; loaded by the commands owned by [adapters](adapters.md) steps 2 and 4. INDEX is no part of any session start (ADR 0032 update 2026-11-28): `bank context index` is a manual command, gated by the context switch. The `works` part was removed; probes below that list it are dated evidence.

Cell marks:

- **OK**: observed equals target.
- **gap**: a target part is missing.
- **over**: an owner-only part is present in a worker session.
- **trial**: INDEX not injected, under the owner's INDEX trial (backlog `index-off-trial`), not a role-axis gap.

## Owners

| Behaviour | Owner |
|---|---|
| The role x CLI x part matrix, observed and target | this file |
| Which CLI event runs which bank command | [adapters](adapters.md) |
| The bank-wide context switch, main and subagent off lists | [README](README.md) step 2 |
| Worker marker mechanics and their fixes | `bank:work/luna-bank-framework/backlog/done/worker-sessions-get-subagent-context-2026-11-25.md` (claude, opencode; done), the agy adapter gaps item named in [adapters](adapters.md) "agy" (agy) |

## Target (owner decision, 2026-11-24)

- A session the user opens (dispatcher, brainstormer) and a dispatched lead keep the **full main set**: glossary, protocol, rules and skills, as switched.
  No CLI adapter injects INDEX (Claude Code hooks, opencode and agy omit it); the keep-or-delete decision is the `index-off-trial` item's, not this file's.
- A Dispatcher or Brainstormer bot receives only the bank parts named in its behaviour file's `context:` frontmatter (`rules, skills, protocol` for Dispatcher; `rules, skills, protocol, glossary` for Brainstormer), and receives project rules and skills when it runs `bank project add <name>`.
- Worker roles (`ROLE_MODES` in `bin/entity/role-map.mjs`) and a Reviewer bot get the **subagent group only**: rules and skills plus the subagent-start guard; no glossary or protocol.
- A bot session resolves its role from its bot home (`~/.orca/bots/<Name>`) at `SessionStart` across Claude Code, opencode and agy when `ORCA_TERMINAL_HANDLE` is empty, without waiting on the role-map poll.
- Worker roles write no session log or stub; results travel via `worker_done` and `backlog comment`.
  Worker roles may spawn subagents (`no-nested-subagent` exempts `top_level_worker: true`).
- On agy the `SessionStart` hook injects the main set, narrowed by `context role --session` as on the other CLIs: an Orca worker or Reviewer bot gets rules and skills, a Dispatcher or Brainstormer bot its `context:` list (`adapters/agy/bank.test.mjs`); P13 recorded the injection lost to a timeout under an Orca launch before that.

## Probes (2026-11-24, this run)

Run from `.worktrees/role-session-context-spec` unless named.
Claude probes used the 9router alias per the `run-claude-headless-on-tier-alias` skill; opencode probes followed the `run-opencode-headless` skill (stdin closed, alarm-bounded, `--auto`, `--format json`).
Claude hook sizes are the `stdout` captured in the stream-json `hook_response` events; the hooks run the main checkout through `BANK_FRAMEWORK`, so checkout-file parts differ a little from a worktree run.
Persistent evidence: the Claude transcripts and subagent transcripts under `~/.claude/projects/`, the opencode session records in `~/.local/share/opencode/opencode.db`, and the guard signals in `bank:.cache/guards/luna-bank-framework/`.

| id | Command (bounded with `perl -e 'alarm N; exec @ARGV'`) | What loaded |
|---|---|---|
| P1 | `claude -p --model role-fast --output-format stream-json --verbose '<prompt spawning one general-purpose subagent>'` | 14 `SessionStart:startup` hook responses: glossary 6179 B, rules 2257 B, protocol 8530 B, skills 6277 B, works 941 B; the index hook printed 0 B. Main session instructions: 21 files, of which 18 `bank:rules/global/*.md` via the `~/.claude/rules/bank` symlink. |
| P2 | subagent transcript of P1: `~/.claude/projects/-…-role-session-context-spec/cea45edc-…/subagents/agent-a9c71da26c1efa648.jsonl` | `context subagent --cli claude` stdout `{}` (3 B; subagent switch off); `guard run subagent-start` injected "tool-call-inject … Budget: 80 tool calls for subagent type general-purpose"; instructions list the same 18 global rules; skill listing: 176 names, including bank global learned skills; no glossary, protocol, INDEX or works. |
| P3 | `opencode run -m jet-playground/glm-5p3-flash --format json --auto '<quote-probe>'` (main session) | Model quoted the true first line of glossary, protocol, rules, skills, works; INDEX = ABSENT. Session `ses_df0d9d6acffeK3SpOCmSk611PS`. |
| P4 | `BANK_DISPATCH=1 opencode run …` (no `--standalone`) | Full main set, same as P3: the marker does not reach the shared service's plugin process. Session `ses_df0d9d6acffd7ArA5CzlLLV5EA`. |
| P5 | `BANK_DISPATCH=1 opencode run --standalone …` | All five headings ABSENT: marked worker, subagent group, which prints 0 B today (switch off). |
| P6 | transcript `~/.claude/projects/-…-narrow-secret-scan-false-positives/0563da23-….jsonl` (Orca-dispatched claude lead, 2026-11-24 20:04) | All five bank blocks present as `SessionStart` hook attachments; the Orca TASK block is the first user message. |
| P7 | transcript `~/.claude/projects/-…-probe-opencode-agy-sheets-roles/92fa7da3-….jsonl` (Orca-dispatched claude worker told to act as reviewer, 2026-11-22) | Same full main set; role-blind. |
| P8 | this session, `ses_df0e02eafffesnwAxqb1ypaPHh` (Orca-dispatched opencode lead) | Process env has no `BANK_DISPATCH`; own system context holds glossary, protocol, rules, skills, works, no INDEX; bank global learned skills appear in the invocable skill list. |
| P9 | `opencode run … '<spawn one explore subagent>'` twice | Child `ses_df0d9c4daffefoiJaxIlqTmADL` (parent `ses_df0d9d6acffc0Gp9Li6ba7iK4O`): all five headings ABSENT; it quoted the repo `CLAUDE.md` "Reader is an agent" line, so the repo file loads for children. Guard signal `bank:.cache/guards/luna-bank-framework/2026-11-24-ses_df0d.jsonl`: `tool-call-inject` run + fire (effect inject) with the child's `agent_id`. A second child reported GUARD-ABSENT for the inject line; per the `run-opencode-headless` skill a self-report can miss an inject, the signal is the evidence. |
| P10 | `node bin/bank.mjs context status` and `context <part> \| wc -c` | main off: `index`; subagent off: `rules`, `skills`. Sizes from this worktree: glossary 6179, protocol 9029, rules 2257, rules `--global` 13371, skills 6277, index 0, works 943, `subagent --cli claude` 0, `subagent --cli opencode` 0. Works (and any part backed by bank state) drifts: works re-read 996 B the same evening. |
| P11 | `agy --dangerously-skip-permissions --output-format json -p='<quote-probe>'` | All five headings ABSENT; loaded rules: the repo `AGENTS.md` only. `grep -c SessionStart ~/.gemini/config/hooks.json` = 0. |
| P12 | 2026-11-25, `env -u ORCA_TERMINAL_HANDLE agy --dangerously-skip-permissions --output-format json -p='<list bank headings>'` from `/tmp/agy-probe`, `BANK_FRAMEWORK` = this worktree | The model listed `# Bank glossary` with its sections, `# Memory bank protocol` with its sections, and `# Bank rules` plus a global rule (`# Humanize replies to the user`). Works and skills headings were not in the answer, so those two parts are unconfirmed. |
| P13 | same run with `ORCA_TERMINAL_HANDLE` set (Orca shell); replay `BANK_ADAPTER_TIMEOUT_MS=5000 node adapters/agy/bank.mjs < <recorded SessionStart payload>` vs `=15000` | Live run: the model reported no bank headings ("None."). Replay: 0 injected steps at 5000 ms, 3 at 15000 ms. `bank context glossary` prints `role-map: miss for term_… after 5000ms; failing open to main` first; `timeouts.adapter_ms` and `timeouts.role_map_wait_ms` are both 5000 (`config/defaults.json`), so the adapter kills each `context` call before it fails open. |

## Observed vs target

The `works` part was removed after these probes, so its rows are gone from the tables; P1, P3, P8 and P10 still name its sizes as dated evidence.

A `[P#]` tag names the probe that observed the cell; an untagged cell inherits the probe of its column, named in the section's channel line.

### Claude Code — top-level sessions

The dispatcher and brainstormer columns hold the user-session channel (P1); the lead and worker columns hold the Orca-dispatched channel (P6, P7), which the hooks cannot tell apart.

| Part | dispatcher | brainstormer | lead | worker roles via Orca |
|---|---|---|---|---|
| glossary | in, 6179 B [P1] OK | in [P1] OK | in [P6] OK | in [P7] over |
| protocol | in, 8530 B [P1] OK | in [P1] OK | in [P6] OK | in [P7] over |
| INDEX | off, trial [P1] | off, trial [P1] | off, trial [P6] | off, trial [P7] |
| rules project | in, 2257 B [P1] OK | in [P1] OK | in [P6] OK | in [P7] OK |
| rules global | in via symlink, 18 files [P1] OK | in [P1] OK | in [P6] OK | in [P7] OK |
| skills project | in, 6277 B [P1] OK | in [P1] OK | in [P6] OK | in [P7] OK |
| skills global | in, 176 names via skills dir [P1, P2] OK | in [P1] OK | in [P6] OK | in [P7] OK |
| guards | moments per `hooks/hooks.json` [P1] OK | OK | OK | main moments, not subagent-start only [P7] over |

### Claude Code — in-session subagents (worker roles)

| Part | reviewer / implementer / researcher |
|---|---|
| glossary | none [P2] OK |
| protocol | none [P2] OK |
| INDEX | none [P2] OK |
| rules project | none today: subagent switch off, hook prints `{}` [P2, P10] gap |
| rules global | in via symlink, 18 files [P2] OK |
| skills project | none today: subagent switch off [P2, P10] gap |
| skills global | in, 176 names incl. bank global learned skills [P2] OK |
| guards | subagent-start fires: tool-call-inject budget line injected [P2] OK |

With the subagent switch on, `context subagent --cli claude` delivers project rules and project skills ([adapters](adapters.md) step 4); today it prints 0 B (P10), so both project cells are gaps against the target, not missing design.

### opencode — top-level sessions

The dispatcher and brainstormer columns hold the user-session channel (P3); the lead column holds the Orca-dispatched channel with no marker (P8); the worker columns hold both dispatch shapes.

| Part | dispatcher | brainstormer | lead | worker via Orca (no marker) | worker marked `BANK_DISPATCH=1 --standalone` |
|---|---|---|---|---|---|
| glossary | in, 6179 B [P3, P10] OK | in [P3] OK | in [P8] OK | in [P8 channel] over | none [P5] OK |
| protocol | in [P3] OK | in [P3] OK | in [P8] OK | in over | none OK |
| INDEX | off, trial [P3] | off, trial [P3] | off, trial [P8] | off, trial | none OK |
| rules (global + project) | in, 13371 B [P3, P10] OK | in [P3] OK | in [P8] OK | in OK | none today (switch off) [P5, P10] gap |
| skills project | in, 6277 B [P3, P10] OK | in [P3] OK | in [P8] OK | in OK | none today gap |
| skills global | in, invocable skill list; the channel is install-level (skills dir linked once per machine, `bin/feature/skills-sync.mjs:73-77`), observed in an Orca-dispatched opencode session [P8] OK | in OK | in OK | in OK | unprobed (listing not asked) |
| guards | moments routed [P9 signals] OK | OK | OK | main moments, not subagent-start only (`bank.js:147` fires it for children only) [P8 channel] over | subagent-start guard runs (`bank.js:145-155`, test-proven); live fire unprobed |

A lead launched the old way (marker set, `--standalone`) would land in the marked-worker column and lose the main set; `worker-sessions-get-subagent-context` owns splitting lead from worker there.
Under `opencode serve`, each session resolves its terminal handle from `bank:.cache/opencode-session-handles/<sid>.json` written by `bank-session-handle`, overriding any server env handle; sessions without a map file keep the main set.

### opencode — child sessions (worker roles as in-session subagents)

| Part | reviewer / implementer / researcher |
|---|---|
| glossary | none [P9] OK |
| protocol | none [P9] OK |
| INDEX | none (never to children) [P9] OK |
| rules (global + project) | none today: subagent switch off, `context subagent --cli opencode` prints 0 B [P9, P10] gap |
| skills | none today: switch off [P9] gap |
| skills global | unprobed: the invocable skill list was not asked of the child [P9] |
| guards | subagent-start fires: tool-call-inject run + fire on the child's `agent_id` [P9 signal] OK |

Repo files (`AGENTS.md` / `CLAUDE.md` of the checkout) load for children through the host, not the bank [P9].

### agy — all roles

Observed role-blind on 2026-11-25: no part differed by role (the adapter has narrowed by role since; see Target).

| Part | Outside an Orca launch [P12] | Under an Orca launch [P13] |
|---|---|---|
| glossary | in OK | none (timeout) gap |
| protocol | in OK | none gap |
| INDEX | none, as on other CLIs | none |
| rules global | in OK | none gap |
| skills project | unconfirmed | none gap |
| guards | before-tool, prompt-submit (invocation 0), after-tool run; no inject channel after tools | same hooks fire; the timeout also hits guard calls that wait on the role map (unprobed) |

The cells above are the 2026-11-25 observations (P12, P13); the adapter has since added role narrowing for Orca workers and bots, so the role-blind claim and the Orca timeout gap are historical until re-probed.

## Open

### Code versus intent

- `BANK_DISPATCH=1` on a plain non-standalone `opencode run` does not reach the plugin: the shared background service runs the adapter, not the launched process (P4 vs P5). Under `opencode serve`, the TUI plugin `bank-session-handle` binds each session id to its tab's `ORCA_TERMINAL_HANDLE` in `bank:.cache/opencode-session-handles/<sid>.json`, while `opencode --standalone` still carries `ORCA_TERMINAL_HANDLE` directly.

### Undecided

- INDEX in the main set: keep or delete, owned by `index-off-trial` after its off week.
- Whether an opencode child sees the invocable skill list (its `# SKILLS` context block is absent; the listing itself was not probed).
- Guard signal files land in `bank:.cache/guards/<project>/` today; `docs/spec/memory/guards.md` still names `work/<project|global>/guards/`.

## Reference

- Decision: `bank:work/luna-bank-framework/backlog/role-session-context-spec.md` ## Notes (owner decisions 2026-11-24); `worker-sessions-get-subagent-context.md` ## Notes.
- Delivery channels: [adapters](adapters.md) steps 2 and 4; `hooks/hooks.json`; `adapters/opencode/bank.js:25,72,129-155`.
- Context load paths (Claude Code, opencode, agy): `docs/overview/12-retrieval-context.html`; `bank:knowledge/luna-bank-framework/sessionstart-context-not-in-subagents.md`.
- Prior research: `~/bank/docs/luna-bank-framework/reports/2026-11-08-subagent-bank-context-policy-report.md`; `~/bank/docs/luna-bank-framework/reports/2026-11-22-pstack-opencode-agy-sheets-roles` probe in `~/bank/docs/luna-bank-framework/reports/2026-11-22-pstack-opencode-agy-probe-report.md`.
