# Changelog
<!-- covered through: 4c97b568 -->

User-visible changes to the framework, newest first. Format: [Keep a Changelog](https://keepachangelog.com); one section per merge to `main`, headed by date and a short name. Each line: `area: what the tool now does (commit)`. Update with `/changelog` (`.claude/skills/changelog/SKILL.md`). Current features: [README](README.md#features).

## 2026-11-10 · project skill links
### Added
- skills: SessionStart links project bank skills into each checkout and reloads them in Claude Code (0d597a65, 18f25c73, 3babc23f)

## 2026-11-10 · agent isolation
### Fixed
- hooks: agent-isolation removes isolation from agent calls so work lands in the current worktree (09997ba0)

## 2026-11-10 · UI refresh
### Added
- ui: Refresh button reloads the bank view (335dc2d3)

## 2026-11-09 · screenshot clipboard
### Fixed
- skills: `/shot` clears the clipboard after saving, preventing a later invocation from rereading the image (0b9d9a7f)

## 2026-11-09 · screenshot skill
### Added
- skills: `/shot` saves an image from the clipboard (ac84702e)

## 2026-11-09 · direct changes
### Added
- ui: rendered bank documents link bank-relative paths (10008f58)
### Changed
- curate: one-sitting review reports results before committing (466aaa9e)
- orchestrate: resuming an approved plan skips another plan review (611d8611)
- protocol: test and eval runs of this project's code are logged as snapshots rather than knowledge notes (8ea45678)

## 2026-11-09 · curate runner
### Changed
- curate: drafter inputs include framework and bank skills, not system skills (4cf45503)
### Fixed
- curate: role output files are checked and output failures retried once; 9router aliases resolve in the runner (513b36c4, 896d307d, 1c076345)

## 2026-11-09 · task tiers
### Changed
- orchestrate: simple tasks use a shorter flow and escalate when needed; auto-mode checkpoints follow the tier (6d5d8da2, 90cf982b, ffdaa1cf)

## 2026-11-09 · dependency skills
### Added
- setup: installs dependency skills and exposes them to pi; `9router-web-tool` routes web search and fetch (58341f47, 8b99c697, 236a3c2e)

## 2026-11-08 · role diagnostics
### Added
- curate: `status --why` summarizes failed role calls; raw output, model and effort are recorded (8ee2544e, 25c65f94)
### Changed
- curate: background runs process one batch at a time (e594f051)

## 2026-11-08 · configuration defaults
### Changed
- bank: tunable defaults live in `config/defaults.json`, with environment overrides; invalid configuration reports an error (c4b2eb83, fdca0ba8, 7ef603ca)

## 2026-11-08 · curate multiple runs
### Changed
- curate: background runs can start while another run awaits review; up to five ready runs are allowed (0601681b, c713fd14)
- curate: review displays knowledge changes and asks for draft decisions; `apply --show` starts with the draft count (f058ca57)

## 2026-11-08 · model selection
### Changed
- skills: `pick-model` selects model references by mode and effort by task (be112ac6, 49662695, d0e4c3f0)

## 2026-11-08 · Orca dispatch marker
### Changed
- opencode: sessions launched with the Orca dispatch marker receive child-session context (d4323e06, 790bd1d5)
- skills: `orca-dispatch` loads when the user names Orca (bbfb0321)

## 2026-11-08 · direct changes
### Fixed
- check: environment secret detection matches keywords at the end of variable names and ignores numeric values (e4206f6a)

## 2026-11-08 · Orca dispatch
### Added
- skills: `orca-dispatch` sends orchestration work to Orca and retries with a stronger 9router group when credentials are unavailable (0e1e3191, 6d647bc9)

## 2026-11-08 · UI controls
### Added
- ui: read-only Guards view, subagent context switches, curate notice and unpushed bank count (8921d702, c4559f10, da883f15, ad3dd888)
### Changed
- ui: Bank check and Session context show the same eight context parts (c4d24d05)

## 2026-11-08 · pi child sessions
### Fixed
- pi: pstack child sessions receive subagent context, write no stub and skip background sweep and curate (30729708, ba7bc75d, 2df3f8a1)

## 2026-11-08 · subagent context
### Changed
- context: subagent rules and skills can be switched independently from main-session context (134acf88)
- opencode: child sessions receive subagent context instead of the main-session blocks (3cb95a9d)

## 2026-11-08 · background curate
### Added
- curate: session-start background processing stages notes for review across qualifying projects; `curate drive`, `status` and ready notices expose the run (24cc7116)
- curate: one-sitting review combines ready runs and numbers drafts across them (c36fff13)

## 2026-11-08 · context warning
### Changed
- context-check: warning threshold rises from 150k to 185k tokens (a7dad2d6)

## 2026-11-08 · session context
### Removed
- context: `context works` no longer injects the recent-sessions block (f9988836)

## 2026-11-08 · file recall
### Added
- bank: `recent --file` finds sessions associated with a file (298ee9d1, f24d4241, 8c6d7ebe)
- log-stub: records modified files, including paths in Bash `git add` commands (2dcd2fde, f4b93e7c)

## 2026-11-08 · compact warning
### Fixed
- context-check: compaction instructs the summary to drop stale context-size warnings (bff6f43e)

## 2026-11-08 · backlog parents
### Added
- backlog: `list` displays each item's parent and blocking reason (bf6260b4)

## 2026-11-08 · curate writer
### Changed
- curate: writer judges claims before writing and writes each note once (e201c6d6)

## 2026-11-08 · backlog UI
### Changed
- ui: backlog chips show derived item states instead of discuss and handoff (82345b75)

## 2026-11-08 · work handoff
### Changed
- skills: `/handoff` writes next-session notes in the claimed item rather than a separate handoff document (c4b3ad33)

## 2026-11-08 · backlog startup sync
### Added
- backlog: session start launches background sync on Claude Code, opencode and pi (e8880368)

## 2026-11-08 · work context
### Changed
- context: `works` displays the claimed item, derived item states and worktree cleanup information (fb42f3a8, 46c1d039, c21bafa7)

## 2026-11-08 · backlog sync
### Added
- backlog: `sync` moves landed items to done; list shows kind, derived state, branch and PR (bc425d3e, 4642531c, 8c40a086)

## 2026-11-08 · backlog metadata
### Added
- backlog: `add` accepts `--kind` and `--parent`; `done --evidence` records evidence (5889ad9a, 4cb3bbd2)
- log-stub: records the claimed item ID (cb3d5f18)
### Changed
- backlog: claim files include checkout and link time, and claiming requires a branch (c46bf7bf)

## 2026-11-08 · auto-mode decisions
### Changed
- auto-mode: discuss items continue to a PR when the selected outcome changes files; record-only outcomes stop (a2559445, c56d1186)

## 2026-11-07 · auto-mode ideas
### Changed
- auto-mode: researches before evaluating ideas, records the selected approach in a reviewed proposal and stops on no-change outcomes (a99aa941, 1757bf7c)

## 2026-11-07 · grouped skills
### Changed
- setup: discovers framework skills in nested groups and repairs links after they move (24661a31)

## 2026-11-07 · guard subagent-start
### Added
- guard: sixth cell, subagent-start inject, runs on the SubagentStart hook (7a8690f)
- opencode: subagent-start inject on a child session's first context call (fd04d64)

## 2026-11-07 · tool-cap guards
### Added
- guard: `tool-cap-block` blocks a tool call at the per-type cap, `tool-cap-warn` injects a warning at 80 percent, per agent_id; curate-writer cap 100 (24ce62c, 729ab87, 100f96c)
- opencode: after-tool inject and prompt-submit block/inject now route through `execute.after` and `session.hook('prompt')`; child sessions send `agent_id` and `agent_type` (b620bed, 086e855, 1609cb1)
- check: lints guard witness shape, warns on an unrouted guard cell, reruns guard fixtures, scans guard scripts for secrets (0527dc8, 8f56a27, 6765b7c)
### Changed
- guard: lint errors on an event/effect pair outside the supported cells; bank guard router drops add, edit and remove (f1184b6, fd608d1)
- pi: after-tool guard skips error results; no `ask` verdict (280e1d5, cab9571)
### Fixed
- guard: `dispatcherAbsence` asks every before-tool guard, no cli filter (959f8d9)

## 2026-11-07 · planning review rounds
### Changed
- orchestrate: plans over 8 tasks use a two-level plan; level-1 plan gets one review round; slices share one PR, each ends green (101eac0, b83a117)
- orchestrate: missing facts become slice-0 probes; level-1 Rules section goes to slice planners (ffa9131, 4aa488f)
- auto-mode: one review round per plan; code review at step 5 only, round 2 only after blocking findings (e655948, d2a8573)

## 2026-11-06 · guard engine v2
### Added
- guard: a check may choose its effect; one guard may declare several effects (231687d, 55a57bf)
- guard: `ctx.state` injection and ephemeral state staging for `check.mjs`; fixture env support (427de0e, 8a79e14)
- guard: dispatcher drains the inject queue; the relay effect is removed (9932bdd)
- guard: stderr diagnostics on fail-open paths and inject queue I/O failure (bd2ab2a, f872829)
- check: `hookAllow` suppresses known-foreign settings hooks (a271dc3)
- guard: `pull-main` is now an owned inject guard, no detached children (c696ac0)
- setup: git hooks run graphify extract in new worktrees and after merge (574a154, be1dda5)
### Fixed
- guard: PATHS lists pi inject routes at prompt-submit and after-tool (a8d6875)

## 2026-11-06 · orchestrate auto trigger
### Changed
- skills: `orchestrate` is model-invocable, with an entry gate for clear tasks (0053508)
- skills: `warm-up` and `auto-mode` are command-only (5b23da7)

## 2026-11-06 · pick-model skill
### Changed
- skills: `pick-model` owns the model bands; 9router column follows role ladder fast, standard, strong, specialist (bdd1ed5, 03b5159)

## 2026-11-06 · define-concept taxonomy
### Changed
- skills: `define-concept` names division methods for taxonomy; division criterion must be total (c0beea2, 291210e)

## 2026-11-06 · roles, rules, ui
### Added
- skills: `warm-up` pings each role model (0c33296)
- skills: `clean-rules` sweep covers bank learned skills; new `settle-decision` skill (7e21c54, 0e22eae)
- protocol: file-boundary standard for triggered behaviour, naming standard and lean imperative body for rule and skill files (0e22eae, 478ce1d, 1bf0b0b)
- ui: filename rows with content sublines, backlog type chips, faster `/api/state` (499f9b8)
### Changed
- agents: thinker and reviewer are separate roles; orchestrate and auto-mode use them separately (1ff1075)

## 2026-11-05 · session analysis
### Added
- skills: `session-analysis` computes 9 cost and waste signals per agent by script; report offers directions to pick (8928c66, 012fd50, aa4ef3c)
### Changed
- curate: report lists rule and skill draft groups separately (dedbf15)
- agents: report cap in agent files, nested spawns banned, `permission.task` deny blocks them in opencode (ec061fc, d5b96bc)

## 2026-11-04 · log witness
### Changed
- protocol: log Failures need a source tag; self Lessons need a recorded miss (fd09fd5)

## 2026-11-02 · guard engine
### Added
- guard: declared guards (`guards/<scope>/<id>/GUARD.md`), one dispatcher per hook event, adapters, `guard list|show|run` commands (7ec20e9)
- pull-main: fast-forwards the main checkout after a PR merge command (81c4826, 6ff690f)
- backlog: `rename` moves an item and its claim to a typed id (0f39cec)
- opencode: dumps and records the `execute.after` payload (f615e14)
- orchestrate: two-level plan for plans over 8 tasks (fab4b89)

## 2026-11-02 · curate drafter fixes
### Added
- curate: extractor emits a user quote as evidence; drafter accepts it and untagged Failures evidence (242fd5b, cec105a)
- curate: drafter files already-covered lessons under skip `covered`; ledger accepts it (ca19275, 835234c)
### Changed
- curate: recurring-by-nature situation meets the recurrence condition with one witness (5191693)
### Fixed
- curate: malformed `drafts.json` and `manifest.json` reported to stderr (bbb917b)
- check: malformed skill overrides settings file is reported (51fe452)
- timeouts: bank git, opencode export, pi adapter, search and git-guard read env overrides (7d732f5, 4c87aea)

## 2026-11-01 · episodic capture
### Added
- log-sweep: SessionStart `log-sweep --bg` stubs sessions that never ended; opencode and pi spawn it too (d1ba4b7, d752d16, 522be60, 0bb729c)
- log-stub: stub lists files modified and read (4 KB cap) and the claimed backlog item; always rewritten, reopens a closed stub (6213e1c, 69476cf, f586868)
- log-stub: `started:` and `closed:` from first and last record time; dead-cwd walk-up and branch fallback (7266289, 9e4d9c9)
- recent: orders stubs by closed/started (bd342ac)
- secrets: env-style assignment rule (319983e)
### Changed
- log-stub: assistant final text dropped from the stub (7428c9f)
- logs: noise stubs excluded from counts and nudge (66c70f7)

## 2026-11-01 · context works and switch
### Added
- context: `context works` carries claimed item, backlog list with Intent line, uncurated count and recent logs; `context rules` emits rules only (c217d1f, e8759e3, 9500660)
- context: `bank context off|on|status` switches SessionStart output blocks (a67467a)
- opencode, pi: inject `context works` after rules (6b731a1, a7aa088)
- recent: one line per session log with open/closed state, times and backlog Intent (3954277)
- ui: Check and Session context cards with live on/off switches; skills grouped by scope (dc9f605, 2fe2caa)
- check: readable output with summary, ERROR/WARN sections, SIZE table (180328d)
- check: warns when rules bodies pass 10000 chars, skill descriptions pass 10000, rules + index + skills pass 20000 (19b4255, aebc642, 1c76725)
- backlog: `add` requires `--intent` stating a checkable finish line; typed ids `<type>-<slug>`, title at most 5 words (32960c8, 17d42b5)
- skills: `define-concept` user-invoked skill (62b09cc)
- opencode: git-guard on `tool.execute.before` (57bd374)
- setup: rerun updates the installed Claude plugin (1076925)
- hooks: SessionEnd runs log-stub then `sync --bg` in one hook (8acfc88)
### Changed
- context: rules load in full, no shed pass (1cca575)
- hooks: curate ask nudge dropped from works hook (be16507)
- protocol: log update on PR merged, log-close only when the user ends the session; `backlog done` prints a reminder (0e93eaf, a0cde57)
- orchestrate: brief edge cases, reviewer verify line (9d6230e)
### Fixed
- context-guard: ignores token usage older than the last PreCompact (43a0f94)
- curate: commit prints check output as a note, no budget split (729bbf1)
- check: skill budget honours `skillOverrides`, block-scalar descriptions, skips `disable-model-invocation` skills (7b6f689, 7a7f4e7)
- sync: first sync into an empty remote pushes; unborn branch syncs (511dc03, f464a62)
- git-guard: detects verbs after git global options (0b45a29)
- log-stub: `/clear`-only session writes no stub; `curated:` kept on count-only rewrite (53020f8, 9f87823)
- adapters: no bank injects nothing (11fe448)
- backlog: `--id` over 60 chars rejected (c93900d)
- uninstall: removes the pi extension link (c8df75d)
- curate: skill drafts need summary at most 80 chars; validate before side effects, exit 2 on bad args (1f4d94d, 276980b)

## 2026-10-31 · curate skill route
### Added
- curate: drafter picks rule, learned skill or skip per group; apply, verify and commit handle skill drafts and skips (3c2b5b4, b0c32db, c2964cb, 903cddd)
- hooks: skip glossary, protocol and index on resume (b2fc0c2)
- ui: shows skills layer, parked state, stub chip (b4d5d25)
- opencode, pi: `BANK_DUMP_EVENTS` records real events (0b1e3d0)
### Fixed
- curate: verify rejects control chars, U+2028/U+2029 and quote-mixing in skill descriptions (f4ffec8, c98892e)

## 2026-10-31 · auto mode skill
### Added
- skills: `auto-mode` runs a goal unattended through `orchestrate`; critic rounds replace its user checkpoints, it asks only to merge or for irreversible or outward-facing actions (60f50df); PR review runs once, real defects only (09b13bc)

## 2026-10-31 · skills layer
### Added
- skills: bank `skills/<project>/<name>/SKILL.md` and `skills/global`; `bank skills-sync` links global skills into the harness skills dir, healing moved links (e1b036b, 3845df1, e6f0f19)
- context: `context skills` lists project skills (name, description, path; max 40 lines) at session start (da4b510, 78bc78e)
- opencode: runs skills-sync and loads the skills index at session start (fc0b356)
- pi: gets the skills index and `skillPaths` for bank skills (408049d)
- check: lints skills frontmatter, scans skills for secrets (31f34dc); warns on description budget overflow and name collisions (3edd8ce); counts skills in the opencode context total (ae15a2c)
- setup: new bank skeleton includes `skills/global` (65cd8e1)
### Changed
- uninstall: removes bank skill links (1db57f0)
### Removed
- repo: `auto-learn-skills/` moved to the bank (177f1e7)

## 2026-10-31 · work doc naming
### Changed
- protocol: work docs are named `<date>-<slug>-<type>.md`, type one of plan, proposal, spec, report, design, eval, audit (7823870, d791be8)
- protocol: backlog item takes an optional `Plan:` line with the plan's bank path; writing-plans writes it, orchestrate reads it (7823870, 7bff18c)

## 2026-10-30 · pi toolcall fix
### Fixed
- pi: git-guard reads `event.toolName`, so it fires on pi `tool_call` events (2b35264)

## 2026-10-30 · pi context reinject
### Fixed
- pi: bank context is re-appended to the system prompt on every run; pi reset it after the first run (706bd25)

## 2026-10-30 · log heading lint
### Fixed
- check: `# Done:` style markdown headings in a log are flagged, and plain headings with an inline `Done:` are parsed (ac0a3df)
- protocol: log format names the plain headings `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:`, no `#` (ac0a3df)

## 2026-10-30 · invalid note lint
### Fixed
- check: path lint skips knowledge notes marked `invalid_at` (f412414)

## 2026-10-30 · pi adapter
### Added
- pi: user-level extension `adapters/pi/bank.ts` injects bank context at session start (a31874f)
- pi: blocks bash through git-guard (71df5ac); runs context-guard at `agent_settled` (8958d6e)
- pi: writes log stubs at shutdown and compaction, signals read from the session JSONL (57d0ab1, e7d2f1a); SessionEnd stamps `closed` on stubs (8ad4bb2)
- pi: serves bank skills through `skillPaths`; `/curate` is user-only (1545c6b)
- setup: `bank setup` links the pi extension at user level (b5ca367)
### Fixed
- pi: git-guard matches tool casing; `sync --bg` no longer waits on stdin (a9ef73e)

## 2026-10-30 · pr flow
### Changed
- pr: skill merges `origin/main` before writing the body (69c45ae)
- orchestrate: merge `origin/main` before the PR; implementer runs a live smoke before reporting done (5d4b054)

## 2026-10-30 · curate decision ledger
### Added
- curate: one durable ledger `curate/decisions.jsonl` for writer and drafter skips and user declines; `declined.jsonl` is migrated into it (2f8847d)
- curate: `inputs` writes bounded `decisions-rule.txt` and `decisions-note.txt` slices; drafter and writer read them (2f8847d)
- curate: `apply` records user declines and `commit` records agent skips in the ledger; writer manifest carries `skipped_before`, shown by `apply --show` and the report (2f8847d)
- check: validates `curate/decisions.jsonl` (2f8847d)

## 2026-10-30 · layer definitions
### Changed
- protocol: a rule needs four conditions (self-hidden trigger, determinate behaviour, witnessed source, not demotable); a knowledge note passes a four-clause test (external and stable, re-checkable, atomic, not cheaply recoverable) (ed107f3)
- curate: drafter and writer judge claims by those definitions; verify accepts a log citation only when the cited line carries its own `(source: ...)`; rule files always carry `source:`, never a URL (ed107f3)

## 2026-10-30 · curate funnel
### Added
- curate: `inputs` step writes `index.txt`, `rules.json`, `skills.txt` into the run dir (2e349dc); repo-grep pre-step finds claims the repo already holds (b889a13, 7ac7f30)
- curate: `validate` splits claims into fact and lesson files (96bef43); `apply --veto-notes` and `--decline-reasons` (87c3222); `apply --show` prints the writer manifest and decline hints (89e294f)
- cli: `bank context agent <role>` prints a curate role prompt (c9393cd)
- eval: drafter as third `curate-roles` role (51ddd23)
### Changed
- curate: one writer session and one drafter session replace per-batch agents; the `curate-dedup` agent is gone (829225f, 418b2d0, e4ecc58)
- curate: extractor emits `{line,section,claim,label,scope,keep}`, reads only its sliced sections (84292f8, 904cf24)
- curate: writer returns one manifest, each claim `new|updated|skip` with a reason; verify checks claim ids (1697aa5, f8a18f2)
- curate: drafts need a `decline_hint` and non-log evidence (418b2d0, d0932db)
- curate: extractor, writer, drafter agents pinned to haiku (4a8a69e)
- curate: commit body comes from the writer manifest and `apply.json` (9a58ff3); `/curate` skill rewritten for the pipeline (d3e849b)
- check: validates the heading anchors the role prompts slice (f6a48a9)
- protocol: glossary has one heading per term; protocol and log files grouped under `##` headings (fa28453, df61367)
### Fixed
- curate: run ids unique per second (7060019); prep routes blank-slice units to noise and validate accepts an empty candidate list (220c3ae)
- curate: repo-path stripping handles `)`; `apply.json` records applied notes and the body drops vetoed ones (c1cf4e5)
### Removed
- curate: `todos` command and the todo label (92f5a2a, e745145)

## 2026-10-29 · orchestrate plan bands
### Changed
- orchestrate: a design decision without a proposal gets one written first (M band); proposal and plan run at M, plan review by `critic` at L (9c082e4)

## 2026-10-29 · cleanup fixes
### Fixed
- guards: project resolved through shared `paths.project`, submodule aware (29a2b67)
- backlog, curate: dates written are local calendar dates, not UTC (29a2b67)
- eval: default bank follows `MEMORY_BANK` (29a2b67)

## 2026-10-28 · protocol context fixes
### Changed
- protocol: Read section states `bank search` indexes knowledge only (b12e786)
- context: injected rules and glossary blocks get clear headers `# Bank rules & work` and `# Bank glossary` (e1f9b3d)
- agents: `implementer` lives in shared `agents/`; setup links it for Claude Code and opencode (79b92b1)

## 2026-10-28 · orchestrate and log rules
### Changed
- orchestrate: replies state changes only (0d7dada); red evidence judged from the implementer report (4fd06f6); plan check and dispatch read `Blocked by` edges, small same-shape tasks batch (b81f305); task-size cap exempts batched same-shape calls (f327257)
- writing-plans: own fork with blocked-by edges, ruling and done bookkeeping, bank plan location (c667ddd); expand-contract for wide mechanical changes (f327257)
- protocol: log items are `- ` bullets, empty is `- none`; Done carries work and pointer only; Facts need `(source: ...)` and an as-of date; Open holds backlog pointers only (3fa6807, 2e4ac5f)

## 2026-10-28 · bank uninstall
### Added
- bank: `uninstall` removes setup symlinks and the Claude plugin, never the bank or framework files; `--dry` previews (4a605d5)

## 2026-10-27 · pointer overviews
### Added
- overview: `/overview` skill keeps project pointer overviews current; linked as an opencode command by setup (82a98dd)
- context: `context glossary` prints `protocol/glossary.md` at session start; `OC_MAX` raised to 22000 (82a98dd)
- protocol: pointer overview template, entity recall (search any named entity), fact-on-explore save (82a98dd)
### Changed
- curate: extractor exempts pointers, writer and dedup route them to the overview; `apply --yes none` when every draft is declined (82a98dd)

## 2026-10-27 · curate declined drafts
### Added
- curate: declined rule drafts recorded in `rules/declined.jsonl`; a returning draft is tagged `declined_before`, skips need a reason, `apply --show` prints a SKIPPED block (ad4cf56)

## 2026-10-27 · skill-only rules
### Changed
- orchestrate: task-size cap, required checklist items, verifier-only constraint, one critic per artifact, stacked-PR retarget live in the skill (b04d247)
- agents: `critic` groups findings by root cause (b04d247)

## 2026-10-27 · source and drafter
### Changed
- protocol: knowledge notes define `source` (file or commit, then URL, then user quote) (e2d47a1)
- curate: drafter writes the rule body only; the script adds frontmatter (c39e380)

## 2026-10-27 · guards log nudge
### Changed
- context-guard: every 10 user turns with no bank log this session, nudges the agent to write one and update the claimed item (c861ea5)
- git-guard: also inspects `git worktree` commands and reminds when the worktree's backlog item is unclaimed (c861ea5)

## 2026-10-27 · bank web ui
### Added
- bank: web dashboard as the landing page; logo and close button return to it (1f075b5, 34c7307)
- bank: commit button snapshots the bank locally without pushing (60e2d9a, 43b7fad); `serve`: POST /api/commit no longer blocks the event loop (0a2392f)
- bank: kind tabs, two-line rows, uncommitted badge (991ac40); search, filter and sort rows within folder groups (bcc9f2d, 50df8a7); curated/state/dead chips, tree click-to-scroll (d8a9549, 7449236)
- serve: /api/search with curated/dead/done flags (3c5d516)
### Fixed
- bank: modified-sort value and uncurated card filter (9a62f2f); long tokens wrap in todo rows (668df8b)

## 2026-10-27 · curate todo intent
### Changed
- curate: todo candidates for new targets require an intent — extractor writes it, dedup passes it, `backlog add --intent` (651592c, 8aceae0, 1f4eb37)
- curate: a decision waiting on the user is dropped, not made a todo; validate rejects todos whose intent restates title or claim (da01b9b, d51f805, 3555037)

## 2026-10-27 · orchestrate model bands
### Changed
- orchestrate: opencode model bands S/M, L, XL, named with Lumen prefixes (4aec7f0, 573c3eb)

## 2026-10-27 · implementer tdd
### Changed
- orchestrate: implementer calls the tdd skill before writing a test; test tied to the brief and the seam (cd43672, d3f3658, 8eed024)

## 2026-10-26 · curate flow + check
### Changed
- curate: fewer judgements per agent, dedup step, script does the mechanics (4664894)
- curate: reports all bank changes, asks the user about lessons before rule approval (8a41c91)
- curate: `prep --latest N` keeps only the newest N units, sorted by log name (b256ce5, 08c12fb)
- curate: verify waits for the drafter; step 6 waits for the task-notification, never polls with a Bash loop (5fc5f1b, d829586)
- curate: step 8 report layout with marks, tree, UPPERCASE; NEW draft diff keeps the + prefix so diff blocks colour (5fc5f1b, 9573031)
- curate-dedup: todo title max 8 words for short backlog ids (9de27cd)
- curate-writer: skips status, dedup tie-break, flags off-topic summary lines (0889ff0)
- orchestrate: implementer reads small files whole, no Grep tool; locates via LSP or Bash grep (a93eeed, 1e012e4)
- check: scopes to the cwd repo's project + global; all scopes only outside a git repo (e2ca37f)
### Removed
- check: backlog item 20-line warning; items may hold context (00e130c)

## 2026-10-26 · implementer reads
### Changed
- orchestrate: implementer bounds reads — grep first, stop after 10 reads without the target (5101253)

## 2026-10-26 · implementer brief
### Changed
- orchestrate: implementer agent carries fixed brief rules; RED checkout recipe with helpers, resume check (d687e92, 840eab7)
- setup: links orchestrate agents; implementer takes model per call (de62c85)

## 2026-10-26 · orchestrate plan-first
### Changed
- orchestrate: plan-first flow — writing-plans plan as task source, writes one when missing; pre-flight interface scan; new test must fail before the fix; subagent commits (472f917, 899ed2d, 5d14fae)

## 2026-10-25 · curate writer haiku
### Changed
- curate: writer runs on haiku after a pilot scored 10/10 vs sonnet 10/10 at ~40% less (7af17bb)
- eval: curate writer runner (repeat, cost cap, dry seed) and 5 fixture cases (44c7901, abf1a63)

## 2026-10-25 · check commit refs
### Changed
- check: resolves knowledge commit refs in the bank repo too (51cf0a4)

## 2026-10-25 · curate agent fixes
### Fixed
- curate: extractor marks match=existing only when the target file exists (b756046)
- curate: drafter outputs one draft per target, merging duplicates (0190ac5)
- curate: writer retarget report is a dup with null path (c53cca2)

## 2026-10-25 · curate waves
### Changed
- curate: extractors and writers spawn in waves of at most 10 (4a625f3)
- curate: todo target closed under backlog/done/ counts as existing; closed-item todo prints as todo-closed (83859ec, da4d23b)

## 2026-10-25 · curate agents
### Added
- curate: SKILL spawns extractor/writer/drafter agents by name with run data only (250fba8, 820c4ef, 3909398)
- setup: links curate agents into Claude Code and opencode (cacebf1)
- agents: extractor pilot runs via --system-prompt-file; P0 retired (33c9b66)

## 2026-10-25 · orchestrate one item
### Changed
- orchestrate: one backlog item per run; the item worktree is the integration point (14eb267)

## 2026-10-25 · context command
### Changed
- context: own SessionStart command; rules no longer carry context loading (78a246e)
- check: drops OC_WARN, prints context and index size per scope (b1a3f70)
- spec: rules drop the `paths:` field; check rejects it, adapter read hook updated (3f8e959, 2bf5cdb)

## 2026-10-25 · drop dead code
### Removed
- recent: logs snapshot branch (7bbd2ec)
- backlog: `--prio` flag and `clean` verb (a026c32, 792b95e)

## 2026-10-25 · stub signals
### Changed
- log-stub: signals keep tool error text only (72bd830)

## 2026-10-25 · protocol backlog order
### Changed
- protocol: backlog add + claim precede a worktree or proposal (ed67f3d)

## 2026-10-24 · arch dead code
### Changed
- curate: `curate prep [--project p|--all] [--batch N] [--skip-session <id>]` is the units pipeline (430af64)
### Removed
- curate: legacy `curate prep` (list mode) and its `--units` flag; `curate prep --units` exits 2 (430af64)
- sync: `--dry` flag (446e7c2)
- hooks: coauthor guard (446e7c2)
- opencode: `adapters/opencode/probe.js` (446e7c2)
- upgrade: call plain `curate prep` instead of `curate prep --units`

## 2026-10-24 · orchestrate todo split
### Changed
- orchestrate: step 1 splits one backlog item's todos into parallel tasks by file dependency; decides before splitting, verifies per call, reviews against `origin/main`, has a merge-conflict step (9bcca15, fde18f2)
- orchestrate: `/code-review` reviews code diffs, `critic` only docs, skills and specs; S/M/L defaults table in SKILL.md (fcbd057, 0986a60)

## 2026-10-24 · single git writer
### Changed
- sync: `bank sync` is the only git writer: `git add -A` on the whole bank, `--msg <file>` sets the commit message, never fails the caller (ae5be3e)
- sync: SessionEnd runs a detached `sync --bg` (4d548fa)
- curate: `curate commit` stamps logs, runs `check`, writes `body.txt` and calls `bank sync --msg`; fails when sync made no run commit (1bbf46d, e225607)
- curate: `curate stage` is now `curate verify` (ca1a40e)
### Removed
- curate: `curate restore` (6a87e58)

## 2026-10-24 · direct commits
### Removed
- repo: `/session-audit` skill; `tools/session-audit.mjs` stays (3d239de)

## 2026-10-24 · curate contract input
### Added
- curate: `curate prep --skip-session <id>` keeps the running session's own log and stub out of the run (df77c92)
### Changed
- curate: processed logs get `curated: <run-id> <hash12>` (hash of the body only, so SessionEnd frontmatter edits keep a log curated); a log edited after curation is uncurated again; stubs get `curated: <run-id>` (6d84a0a, 9068758)
- curate: `validate` accepts `<project>/<slug>` for an existing project, else drops `unknown-project:<p>` (c397a16)
- curate: a declined rule changed in the run halts; an approved rule's primary path must be written (6530f37)
- curate: `CORRECTS rules/...` routes to a lesson and the drafter writes an EDIT (58c1edd)
- curate: an invalidated note's writer must record the right fact in the same report; stage fails without companion or retarget report (1994a57, e1943f6, a73f17e)
- curate: stub-only claims are validated against the numbered stub lines (b11b540)
### Fixed
- curate: writer report path with a `.` or `..` segment is rejected (ca08bfc)

## 2026-10-24 · bank sync dirty
### Changed
- sync: rebases with `--autostash` on a dirty bank; the stash message says it was not pushed and how to restore (befb013, fc9733e)
- sync: commits `work/` as a `bank: snapshot` commit, holds back files with possible secrets and names them; works without a remote (push skipped) (92a9321, d91a7a8)
- sync: refuses the snapshot while conflicts are unresolved; names untracked files that block the rebase and a merge in progress (e641e07, c891c3e)

## 2026-10-24 · orchestrate briefs
### Changed
- orchestrate: implement briefs carry pointers plus a consumer/finding/edge-case block; reports list carry-over; main triages findings (ed5d66e, 0bf797e)

## 2026-10-24 · curate stage commit
### Changed
- curate: commit takes only `.md` under `knowledge/` and `rules/` (every dirty one plus run paths), holds back possible secrets, warns on non-`.md` dirty files and on `check` errors outside the run paths (26559d5, 0c2b004, 5d53f1a, 9371aa7)
- curate: commit failure unstages every run path and keeps unit file mtimes; paths with non-ASCII, quotes or glob characters commit (e87a535, d324c96, 4f5079c)

## 2026-10-24 · orchestrate task size
### Changed
- orchestrate: step 3 splits tasks per the subagent-task-size rule (f98698a)

## 2026-10-24 · curate roles flip
### Changed
- curate: skill runs extractor, writer and drafter roles, each in its own subagent; prep keeps logs (0303673)
- curate: a respawned extractor gets its validate errors; extractor todo target is the bare backlog id (709c7d8, 17edc0b)

## 2026-10-24 · curate script
### Added
- curate: `curate validate|stage|commit --run <id>` check extractor output, stage and commit the run; commit halts when an approved rule was not written (f706ef0, 899e382, c0e7b8d)

## 2026-10-24 · curate role split
### Added
- eval: curate pilot harness (50598c5)
### Changed
- curate: extractor and labels prompts live in the skill; the extractor writes batch JSON (3dcc5f9)

## 2026-10-24 · memory layers
### Added
- eval: `rule-edit-1` and `layer-1` questions (212ed75)
### Changed
- context: over budget, output sheds `recent`, then the backlog list, then rules by order; protocol and the claimed item always print first (212ed75)
- protocol: written by layer and scope; rules and knowledge change on explicit user order (212ed75)
- backlog: `done` removes the handoff named by the item's `Handoff:` line (own project dir), else the claim-branch one (212ed75)

## 2026-10-24 · protocol sections
### Added
- eval: `write-1`, `guard-1`, `change-1`, `know-1` questions and a ref-read metric (1f5024b, 029d816)
### Changed
- protocol: split into `protocol/` with Bank, Read, Write, Change & delete sections and per-type refs (`BANK_REF`, no env override); edits only on explicit order (b0c086a, 9fa33ea)
- check: flags refs no trigger names (7c04c30)

## 2026-10-23 · protocol corrections
### Changed
- protocol: correction trigger, durable-fact test, never edit a contradicted note (2eef561)

## 2026-10-23 · direct commits
### Added
- repo: `/orchestrate` and `/changelog` skills versioned in `agent-skills/`, symlinked globally (9587293)
- spec: `work/<project>/docs/<date>-<slug>.md` holds proposals when the repo forbids docs (09d6d58)

## 2026-10-23 · orchestrate model tiers
### Changed
- orchestrate: scope gate only on user opt-in; provider-agnostic model tiers S/M/L (606ba79)

## 2026-10-23 · co-author guard off
### Changed
- git-guard: the Co-Authored-By rule is off unless an env var enables it (0f32b38)

## 2026-10-23 · stub assistant text
### Changed
- log-stub: stub carries a bounded final-assistant excerpt and mid-session user turns (891451c, 3744760)

## 2026-10-22 · episodic memory
### Added
- bank: `bank recent [--days N]` read-only timeline of sessions across projects (uncurated logs, stubs, curated outcomes, project git log); default 2 days (5fe991e, 07002bd, aeecb69)
- context: session start prints one `recent (2d): ...` slug line (5fe991e)
- protocol: asked what was done earlier, run `recent` first (5fe991e)

## 2026-10-22 · fork transcript guard
### Fixed
- session-audit: detects dead fork copies of a transcript and picks the copy that continues (abb95f7)

## 2026-10-22 · bank search
### Added
- search: `bank search <terms> [--k N] [--json]` hybrid FTS5 + ollama `bge-m3` (RRF) over `knowledge/`; each hit shows `via`, `cos=`/`bm25=`, snippet; FTS-only (`# mode: fts-only`) when ollama is down; `--fts-only`, `--sem-only` (35f9838, 8251ec4, cb63f1c)
- search: `bank search --index` builds the full cache; Vietnamese queries handled; OLLAMA_HOST loopback only (e388da6, 820c69d, 5def9f2)
- protocol: `bank search` replaces `rg -i` for knowledge lookup (73578d8)
- eval: held-out search query set (6a0aa44)

## 2026-10-22 · stub quality
### Changed
- log-stub: stubs list user turns, denied calls and bank writes; late-written logs are rechecked; subagent-written logs count as written (f826b45, a18fccf)
- log-stub: session-control slash commands are not turns; subagent Bash calls do not count toward the repeated-command signal (2d46bd4, 03acb1b)
- curate: prep matches relative source tails, rescans old-format stubs, closed stubs are never fresh (997c577)
- protocol, log, curate: lesson tags, inline bank markers, `CORRECTS` facts, stub triage (95d3ed1)

## 2026-10-21 · context budget
### Changed
- context: Claude Code hook output capped at 10k chars, warns at 9k; opencode total 16k warn, 20k fail (87cee63)

## 2026-10-21 · stale refs source only
### Changed
- check: stale-ref path check applies to `source:` paths only (b289b98)

## 2026-10-21 · stale refs check
### Added
- check: warns on stale refs in knowledge notes (line refs, missing source paths, unknown commits) (3c2febe)
### Changed
- spec: knowledge `source:` names files, never lines (3c2febe)

## 2026-10-21 · backlog release
### Changed
- backlog: `release` frees a claim and keeps the item; `drop` deletes item, claim and handoff; `clean` releases (71ad703)

## 2026-10-21 · git-guard co-author
### Added
- git-guard: denies `git commit` with a `Co-Authored-By: Claude` trailer (07192e9)

## 2026-10-21 · agent map
### Added
- docs: `docs/map.md` agent project map with a coverage test; `/map` skill refreshes it (8bfde76)

## 2026-10-21 · bank setup
### Added
- setup: `bank setup [--dry]` does the new-machine install (bank skeleton, `~/.config/luna-bank` links, `~/.local/bin/bank`, skills, rules, plugin, opencode) (pending)
### Changed
- config: bank resolves `$MEMORY_BANK` > `~/.config/luna-bank/bank` > `~/bank`; hooks default to `~/.config/luna-bank/framework`; no shell export needed (pending)
- context: protocol prints the resolved absolute bank path (pending)
- upgrade: run `bank setup` once; old `$HOME/workspace/luna-bank-framework` hook default is gone

## 2026-10-20 · session close curate
### Added
- log-stub: `closed:` marker written at SessionEnd and by final `/log` lets curate skip its wait (0bc23c8)
### Changed
- log-stub: closes only Write/Edit logs of this session (17b3207)

## 2026-10-20 · protocol cleanup
### Changed
- protocol: drops log lookup; after the log, update the Todo of the claimed backlog item; `rules/` edited only via `/curate` (3ff6f25)

## 2026-10-19 · rules budget
### Added
- repo: `/redesign` skill (0bdafa5)

## 2026-10-19 · discussion format
### Changed
- check: rules budget counts body lines, not frontmatter (1ec6018)

## 2026-10-19 · curate rule prompt
### Changed
- curate: rule prompt shows context and a diff block, has an `e` edit handler and an `approved (edited)` outcome (602599c)

## 2026-10-19 · session error signals
### Added
- log-stub: `signals:` for classifier outage, denials and tool errors; fixed 5-heading log template (ADR 0035, eff1534)

## 2026-10-19 · stub anchor
### Fixed
- log-stub: stub detection anchored to the stub file-name pattern; log names defined only in `protocol.md` (6364a2a)

## 2026-10-19 · critic inventory
### Changed
- agents: critic lists an inventory of replaced outputs and tags premises (f865213)

## 2026-10-19 · curate prep stub drop
### Changed
- curate: prep drops no-signal stubs (d770941)

## 2026-10-19 · bank sync
### Added
- sync: `bank sync` rebases and pushes the bank against its remote; names conflict files (d21c7a2, 4276f01)
### Changed
- orchestrate: invokes the `pr` skill explicitly and waits for task events (500264d)

## 2026-10-19 · curate stub only
### Changed
- curate: reads only the stub, never the transcript it points to (71eb180)

## 2026-10-19 · session audit
### Added
- repo: `session-audit` script and skill audit Claude Code session token use (51df89b)

## 2026-10-19 · reflect fixes
### Changed
- orchestrate: critics run only on user ask; merge `origin/main` before push (fec5316)

## 2026-10-18 · curate prep
### Added
- curate: `curate prep [--all]` snapshots logs and prints only the files to read; drops stubs whose transcript is gone (415a6c5, 648533e, 3be6963)

## 2026-10-18 · critic rules
### Changed
- agents: critic does not defer to project decisions; unproven risks are `UNVERIFIED`; output 20 lines; cds into the brief's worktree (07472cf, 31b77ce)

## 2026-10-18 · log skill
### Added
- repo: `/log` writes or updates the session log on demand; `/handoff` reuses it; opencode reaches it via command symlinks (e262631, b257d6b)

## 2026-10-18 · nudge all projects
### Changed
- curate: nudge counts uncurated logs across all projects (e5dd1e8)
- curate: reads only the current project's logs (235ba22)

## 2026-10-18 · index project first
### Changed
- context: INDEX lists project notes first (1bfc963)

## 2026-10-18 · backlog source
### Added
- backlog: `backlog add --source <log>`; curate records the source log path on items (c35b746)

## 2026-10-18 · guard compact
### Fixed
- context-guard: resets after compact (5a9cad2)

## 2026-10-18 · backlog clean dry
### Changed
- backlog: `clean` dry run says "would" and ends with an `--apply` hint (f698835)

## 2026-10-18 · backlog tags
### Fixed
- backlog: list never clips status tags; explains a missing title (c9ee631)

## 2026-10-18 · guard handoff message
### Changed
- context-guard: asks the user to run `/handoff` (the skill is user-only) (7d0262a)

## 2026-10-18 · missing bank guard
### Fixed
- bank: `check` and `backlog` fail with a clear message when the bank dir is missing (fb0bf9e)

## 2026-10-18 · opencode async bank
### Fixed
- opencode: bank calls are async, no event-loop blocking (ab0d868)

## 2026-10-18 · secret shapes
### Changed
- check: secret lint covers gcp, stripe, npm, URL credentials (`redis://:pw@host`) and bearer tokens (8a33f6d, acedbb6)

## 2026-10-18 · backlog clean
### Added
- backlog: `backlog clean [--apply] [--project p]` releases claims of merged PRs and orphans (a814a0e)
### Changed
- curate: backlog step is add-only and keeps `[x]` lines (a814a0e)

## 2026-10-18 · git-guard hook
### Added
- git-guard: PreToolUse hook denies `git push` on a branch whose PR is merged and branch switches in the main checkout (d14e2e8)

## 2026-10-18 · task lifecycle
### Changed
- curate: asks "done?" for claims whose PR merged, even with no logs; `backlog done` removes the handoff doc (022c65b, 0c085ac)

## 2026-10-18 · pr skill
### Added
- repo: `/pr` skill: PR body template with "Asked vs delivered" and "Not asked but done" (4c994c9)

## 2026-10-18 · claim refuses main
### Changed
- backlog: `claim` refuses in the main checkout and says to open a worktree first (1b34869, e8daa5e)

## 2026-10-18 · ui scope headers
### Changed
- bank: `ui` groups by kind and scope, pins Open work (taken, blocked) (2eb1372)

## 2026-10-18 · curate skip 45m
### Changed
- curate: skips logs modified less than 45 min ago (was 5) (c62aa6a)

## 2026-10-18 · protocol in framework
### Changed
- context: prints the bank protocol (`docs/spec/memory/protocol.md`) first, always (with or without `--global`, non-git, empty bank) (pending)
- check: counts protocol lines against the 100-line rules budget (pending)
- curate: a lesson changing the bank protocol records outcome `framework:<summary>` instead of writing to `rules/` (pending)
- upgrade: delete `rules/global/bank-protocol.md` from your bank, else Claude Code loads the protocol twice (via ~/.claude/rules/bank symlink) and `check` counts it twice

## 2026-10-18 · backlog replaces state
### Added
- bank: `bank.mjs backlog list|add|claim|drop|done` verbs for item lifecycle (ADR 0034, 6a7afd5)
### Changed
- context: prints claimed backlog item in full, then remaining items as a list sorted taken first, prio, id (replaces `state.md` and branch states) (46e978c)
- spec: backlog of plain files in `work/<project>/backlog/` replaces state files; `/curate` prunes backlog; `/handoff` updates claimed item

## 2026-10-18 · log capture fixes
### Fixed
- log-stub: a Bash-written log path counts when anchored to the bank dir, including `~`, `$HOME` and `$VAR` forms (20a40f5, 3b2aa9a)
- plugin: hooks run `bank.mjs` from `$BANK_FRAMEWORK`, so a `git pull` takes effect without a plugin update (3b2aa9a)
- repo: `/handoff` writes the session log (3b2aa9a)

## 2026-10-18 · opencode stub export
### Changed
- opencode: log-stub reads the session export, drops the stub once a log is written, signals at every turn end (5d4f261)

## 2026-10-17 · handoff skill
### Added
- repo: `/handoff` skill: writes the handoff doc to bank `work/<project>/handoff/<branch>.md` and a `Handoff:` line in the branch state (a40fb20)

## 2026-10-17 · curate commit body
### Changed
- curate: commit body is the ledger, one line per candidate with its outcome (06ffc27)

## 2026-10-17 · curate skill rewrite
### Changed
- curate: ledger lists every candidate once with an outcome; no logs → stop, no commits; stubs deleted only at the clean step; push only when a remote exists (f0e325a, 91be7ad)
- curate: nudge reads as a question, not an order (f0e325a)

## 2026-10-17 · state format
### Changed
- context: "Other branch states" shows line 1 of each branch state (the item that branch took) (f003fe8)
- spec: branch state Todo holds `- [ ]` lines only (f003fe8)

## 2026-10-17 · features grouping
### Changed
- docs: README Features grouped by session lifecycle (4a09e59)

## 2026-10-17 · bank ui
### Added
- bank: `bank.mjs ui` localhost page to browse, read and delete bank files (trash + restore, refs, dark mode, keyboard); never commits (7655314, 4351d15, 13696b4, 0b191fc)

## 2026-10-17 · curate nudge
### Changed
- curate: "Run curate now?" counts only real logs; stubs shown as a separate count (4147bde)
### Fixed
- log-stub: no stub for empty sessions (no transcript, no user text, `/clear`) (4147bde)
- log-stub: a log written via Bash heredoc with `$(date)`-style paths counts as written, no duplicate stub (4147bde)
- curate: stub whose transcript is gone is dropped (`no-transcript`) (4147bde)

## 2026-10-17 · orchestrate skill
### Added
- repo: `/orchestrate` skill (manual only): coordinator loop, worktree per task, critics before decisions, verify, PR template (96530f9)

## 2026-10-17 · changelog
### Added
- docs: `CHANGELOG.md`, README Features table, `/changelog` skill (2f875f8)

## 2026-10-17 · opencode parity
### Added
- opencode: `context-guard` warns at 150k tokens from turn-end token counts (44574f9)
- agents: shared `critic` reviewer agent, linked into opencode (44574f9)
- adapters: Claude Code / opencode parity table in `adapters.md` (fbe1446)
- opencode: `probe.js` dev probe for the runtime API (ab4d4be)
- docs: README setup guide for humans, Claude Code + opencode (3be7e28)
- curate: falls back to `opencode export` when a stub has no transcript (44574f9)
### Fixed
- opencode: log-stub runs detached so it survives `opencode run` shutdown; skips subagent sessions (44574f9)

## 2026-10-17 · curate quality + plugin
### Added
- curate: candidate trace, log snapshot, cross-run patterns, clean commit (ADR 0033, 8b36347)
- log-stub: `signals:` section on SessionEnd (repeated Bash, auto-mode denials, interrupts, long waits), Claude Code only (8b36347)
- context-guard: warns at 150k main-thread tokens, UserPromptSubmit + Stop in `/goal` loops (11a78e4)
- plugin: `luna-bank` Claude Code plugin + marketplace ships the hooks; warns when the bank is missing (b22a4e2, 633b0e7)
### Changed
- curate: standalone skill in `agent-skills/curate`, read by both CLIs; plugin ships hooks only; nudge is CLI-neutral (c2a72f7)
- curate: re-runs are harmless: trace dedupe, stub skip by transcript mtime, logs <5 min old skipped (45b5293)
### Fixed
- context-guard: skips zero-usage messages, needs `session_id` (d3faf0f)

## 2026-10-17 · backlog spikes
### Added
- docs: backlog tool options (file, GitHub Issues, Jira) and spike results; code stays on `spike-backlog-*`, decision open (ea526f0)

## 2026-10-17 · rules and scope
### Added
- spec: project overview notes `knowledge/<project>/overview.md` for cross-project lookup (da9c0a3)
### Changed
- search: FTS5 index gated on eval recall failure or ~1000 notes (049e885)
- repo: one worktree per plan, never work on `main` (5661b0e)

## 2026-10-17 · bootstrap
### Added
- bank: `bank.mjs` with `context rules`, `context index`, `check`; `/curate` skill; eval harness; spec + ADR 0032, moved from `~/bank` and an-agent-teams-setup (d6d95ea)
- opencode: adapter plugin; `context rules --global/--no-mirror`, `context paths` for `paths:` lessons (ae7d0e0)
- bank: `log-stub` hook, secret lint in `check`, per-branch state files, cross-language retrieval (f72d287)
- context: asks the user to run `/curate` at ≥5 uncurated logs, never unattended (fb1e5cc)
- opencode: log-stub on compaction, turn end, `session.deleted` (45d3e35, dd57fac)
- eval: `--repeat N` for variance (k/N, mean±sd, flaky) (f98f286)
### Changed
- curate: nudge asks "at a natural pause" (201210f)
### Fixed
- eval: control run can fail (rule-2), note path counts as source (recall-2, recall-4), work-2 checks files not tool calls (bb48f82, 7f15a29)
- opencode: per-event try/catch, stub once per session (32d49ae)
