# Luna Bank Framework Map

Paths prefixed `bank:` are in the memory bank repo, not in this repo.
Bank location, first match wins: `cfg('paths.memory_bank')` (env `MEMORY_BANK`), then `~/.config/luna-bank/bank` (symlink made by `bank setup`), then `~/bank` (`BANK` const in `bin/infra/roots.mjs`).

## Start here by task

| Task | Read first | Verify |
|---|---|---|
| set up a new machine | `README.md`, `bin/feature/setup/setup.mjs` | `node bin/bank.mjs setup --dry` |
| uninstall framework links | `README.md`, `bin/feature/setup/uninstall.mjs` | `node bin/bank.mjs uninstall --dry` |
| fix a CLI bug | `bin/bank.mjs`, `bin/registry.mjs` (dispatch), `bin/cmd/` (descriptors), then the module catalog (## Entry points) or `graphify explain` | `node --test bin/` |
| add or change a hook | `hooks/hooks.json`, `docs/spec/memory/adapters.md` | `node --test bin/ adapters/` |
| change protocol text | `prompts/protocol/protocol.md` | `node bin/bank.mjs check` |
| recall what was done recently | `bin/feature/session/recent.mjs` (`recent()`) | `node bin/bank.mjs recent` |
| port a change to opencode | `adapters/opencode/bank.js`, `docs/spec/memory/adapters.md` | `node --test adapters/` |
| port a change to agy | `adapters/agy/bank.mjs`, `adapters/agy/README.md` | `node --test adapters/` |
| change a skill | `prompts/skills/<skill>/SKILL.md` | `node --test bin/prompt-refs.test.mjs` when the file is renamed or deleted; wording has no automated check; review diff |
| rename or delete a prompt file | `bin/prompt-refs.test.mjs` (owner rule: `docs/policies/coding-standards.md` `structure[prompt-refs]`) | `node --test bin/prompt-refs.test.mjs` |
| change the learned-skills layer (sync, lint, budget warning, project index, weekly use) | `bin/feature/setup/skills-sync.mjs` (sync: global and per-checkout project links, git excludes), `bin/feature/audit/skill-use.mjs` (audit `skill-use` rows), `bin/entity/skill.mjs` (paths, lint, `match-command`, budget warning, index line), `bin/feature/session/context.mjs` (`context skills`), `bin/cmd/skills-sync.mjs` | `node --test bin/` |
| change the skill idle report (`bank audit skill-idle`) | `bin/feature/audit/skill-idle.mjs`, `bin/cmd/audit.mjs`, `config/defaults.json` (`windows.skill_idle_weeks`) | `node --test bin/feature/audit/skill-idle.test.mjs` |
| run the eval | `eval/README.md`, `docs/spec/memory/eval.md`, `docs/reference/eval-pilot-design.md` | `node eval/run.mjs memory-protocol --dry` |
| add a doc | `docs/proposals/2026-10-19-docs-layout.md` | no automated check; review diff |
| add or update a human doc (README, guide page) | `docs/policies/human-docs-standards.md` | `uvx --with mkdocs-material --with mkdocs-static-i18n mkdocs build --strict` |

## Mental model and main flows

Node CLI (`bin/bank.mjs` dispatch via `bin/registry.mjs` and `bin/cmd/`, plus layer folders `bin/feature/`, `bin/entity/`, `bin/infra/`, `bin/source/`) driven by Claude Code hook events and an opencode plugin.
Data is Markdown files in a separate git repo, the bank; this repo holds code, adapters, skills and eval only.
Spec: `docs/spec/memory/README.md`; decision: `docs/adr/0032-memory-bank.md`.

- `SessionStart`: 3 hook groups (`context glossary` + `context protocol --part 1` + `context protocol --part 2` + `guard run subagent-start`, `context rules` + `context skills`, and `skills-sync`/`log-sweep --bg`/`backlog sync --bg`/`audit snapshot --due --bg`/`curate-bg`); role-gated via `ORCA_TERMINAL_HANDLE` or bot home `~/.orca/bots/<Name>` → [Hooks and Sessions](map/hooks-and-sessions.md).
- `UserPromptSubmit` and `Stop` (and `PostToolUse` for a lead): `context-check` token warning and 10th-turn `turnNudge()`, plus `guard run` → [Hooks and Sessions](map/hooks-and-sessions.md).
- `SubagentStart`: `guard run subagent-start` and `context subagent` (project rules + skills) → [Hooks and Sessions](map/hooks-and-sessions.md).
- `PreCompact`: `log-stub`, `context-check` (clears marker, prints `COMPACT_NOTE`), and `guard run pre-compact` → [Hooks and Sessions](map/hooks-and-sessions.md).
- `PreToolUse`: `git-guard` (JSON `permissionDecision: deny` or worktree claim reminder), `agent-isolation` (`Agent` only: strips `isolation` for framework subagent types or a brief naming `.worktrees/`) and `guard run before-tool` → [Hooks and Sessions](map/hooks-and-sessions.md).
- `PostToolUseFailure` (Bash): `ledger-hook` records a failed `orca orchestration worker-start` as a `dispatch` row with `meta.failed`, `failed_stage`, `last_error`, keyed by dispatch id.
- `PostToolUse`: `context-check` (top-level lead only), `ledger-hook` (`dispatch`/`unit:done`/`review`/`pr:open` on `Agent|Bash`) and `guard run after-tool` (declared guards, e.g. `pull-main` nudge) → [Hooks and Sessions](map/hooks-and-sessions.md).
- `SubagentStop`: `ledger-hook` (`unit:done`/`review` ledger rows) → [Hooks and Sessions](map/hooks-and-sessions.md).
- `SessionEnd`: `log-stub` (writes `-stub-<sid8>.md` with signals, turns, files, bank items) then `sync --bg` → [Hooks and Sessions](map/hooks-and-sessions.md).
- /log, /handoff, /overview: agent writes to `bank:work/<p>/log/*.md` (or bot `memory/*-handoff.md`) and `bank:knowledge/<p>/overview.md` → [Hooks and Sessions](map/hooks-and-sessions.md).
- `bank ledger [add]`: append-only per-project action ledger (`bin/entity/action-ledger.mjs`, `bin/feature/work/ledger.mjs`, `bin/cmd/ledger.mjs`); read filters `--item`, `--since`, `--actor` and joins PRs on commits via `bin/infra/gh.mjs`.
- `bank project list|add <name>|show`: manages per-session registered project lists in `bank:.cache/session-projects/<key>.json` (keyed on `ORCA_AGENT_SESSION_ID` only; terminal handle is metadata, never identity), matched from `orca repo list` by path (`bin/cmd/project.mjs`, `bin/feature/session/project-cmd.mjs`, `bin/entity/session-projects.mjs`); read by `context.mjs` and the `session-project-edit` guard.
- /curate: `prep` → `curate-extractor` → `validate` → `inputs` → `curate-drafter` → `verify` → `apply` → `commit` (run dir `bank:.cache/curate/<run>/`; curate writes no knowledge notes — sessions write them when they verify a fact) → [Curate](map/curate.md).
- Backlog: `list`, `show`, `add`, `status`, `assign`, `comment`, `todo`, `claim`, `start`, `release`, `drop`, `done`, `sync [--bg]` → [Backlog and Orchestration](map/backlog-and-orchestrate.md).
- `bank setup`: bank skeleton, symlinks, `pstack` pin/playbooks/sheets, Orca bot `SOUL.md` from behaviour files and bot memory in bank `work/global/bots/<name>/` (`bin/feature/setup/setup-bots.mjs`, `bin/entity/bot.mjs`), `graphify`, git hooks → [Hooks and Sessions](map/hooks-and-sessions.md).
- `bank ui`: local web UI (`bin/feature/live/serve.mjs` + `bin/feature/ui/index.html`, `bin/feature/ui/main.mjs`, `ui/core/`, `ui/views/`, `ui/styles/`), Kanban, search, Bank check, Session context, Guards, trash → [Bank UI](map/bank-ui.md).
- opencode: `adapters/opencode/bank.js` spawns `bin/bank.mjs` per event → [Hooks and Sessions](map/hooks-and-sessions.md).

## Data and storage layout

No DB of record. State is the bank git repo plus links under `~/.config/luna-bank`; `bank search` keeps a rebuildable cache `bank:.cache/bank.db`.
Full per-layer layout (`knowledge/`, `work/`, `audit/`, `rules/`, `skills/`, `guards/`, `curate/decisions.jsonl`, `.cache/curate/`, file naming): [Data and Storage Layout](map/data-layout.md).

## Annotated directory tree

- `.agents/`: agy mirror of the repo-local skills (`.agents/skills/curate-run-model -> ../../.claude/skills/curate-run-model`, `.agents/skills/playwright-cli -> ../../.claude/skills/playwright-cli`, `.agents/skills/verify -> ../../.claude/skills/verify`, relative symlinks, no copies) because agy loads repo-local skills only from `.agents/skills/`/`.agent/skills/`; add a link here when adding a repo-local skill agy must see.
- `adapters/`: opencode port (`adapters/opencode/`) and agy hook script (`adapters/agy/`, installed into `~/.gemini/config/hooks.json` by `bank setup`, events and gaps in `adapters/agy/README.md`); touch when changing hook behavior, to keep parity. The 10th-turn log nudge (`turnNudge()`) runs on both CLIs (`TURN_EVENTS` in `bin/feature/session/context-check.mjs`).
- `prompts/`: all prompt surfaces the plugin ships; edit a product prompt under `docs/policies/prompt-standards.md`. Where a prompt line goes:
  - true whoever does it: `prompts/protocol/` (`protocol.md` holds when to act, `glossary.md` what a term is, the other files the format of one bank file type).
  - "a bot does X", "a lead does X", how one role judges: that role's file (`prompts/bots/`, `prompts/commands/lead/`, `prompts/agents/`).
  - how engineering work runs, and the bank's changes to it: `prompts/pstack/`; model names only in `prompts/pstack/models.md`.
  - the steps of one rare, recognisable situation, several steps long: `prompts/skills/`; shorter role behaviour stays in the role file.
  - a prompt cites system and framework skills, never a bank skill (`$MEMORY_BANK/skills/`), which changes per user: move the steps it needs into the prompt.
- `prompts/skills/`: live skills in group folders (`audit/`, `evaluation/`, `utility/`), one leaf skill dir each (list: `ls prompts/skills/*/`; `audit/audit-knowledge` holds the knowledge audit questions and its read-side eval scripts; `evaluation/evaluate-prompt-change` holds prompt-change eval checks; `redesign`, `settle-decision` and `subagent-delegation` moved to the bank as global skills); touch to change an agent workflow.
- `prompts/commands/`: user-invoked commands (`curate`, `handoff`, `lead`, `log`, `map`, `overview`, `shot`), linked by `bank setup` into Claude skills and `~/.config/opencode/commands/<name>.md`; touch to change a user-invoked command.
- `prompts/pstack/`: `prompts/pstack/bank.md` bridge playbook and `prompts/pstack/version` pinned version (`bank setup` links `~/.agents/playbooks/bank.md`).
- `prompts/protocol/dispatch.md`: roles and presets (`cheap` default, `company`, `claude-only`).
- `prompts/pstack/models.md`: models per role and CLI, and effort levels; generated sheets and lint details → [Backlog and Orchestration](map/backlog-and-orchestrate.md).
- `prompts/global/`: the owner's global agent instructions: `CLAUDE.md` (target of `~/.claude/CLAUDE.md` and `~/.gemini/GEMINI.md`) and `references/*.md` it orders read at named moments; touch to change instructions that apply in every project.
- `prompts/archive/`: archived prompts (`prompts/archive/prompt/`) moved outside live discovery; not linked by `bank setup` or scanned by adapters.
- `prompts/agents/`: 4 shared role definitions: `prompts/agents/reviewer.md`, `prompts/agents/thinker.md`, `prompts/agents/implementer.md` and `prompts/agents/researcher.md` (`lead` is now `prompts/commands/lead/SKILL.md`). Curate agents live in `prompts/commands/curate/agents/*.md`. Claude Code gets them from the plugin as `luna-bank:<name>`; `bank setup` links the curate agents into `~/.claude/agents/` and the shared roles into opencode.
- `.claude/`: repo-local Claude Code skills (`.claude/skills/curate-run-model/`, `.claude/skills/playwright-cli/`, `.claude/skills/verify/`); bank project skills are symlinked into `.claude/skills/` by `skills-sync`; touch when adding or updating a repo-local Claude skill. `.agents/skills/` mirrors the repo-local skills by relative symlink (`.agents/skills/curate-run-model -> ../../.claude/skills/curate-run-model`, `.agents/skills/verify -> ../../.claude/skills/verify`) because agy loads repo-local skills only from `.agents/skills/`/`.agent/skills/`; add the mirror link when adding a repo-local skill agy must see.
- `.claude-plugin/`: Claude Code plugin manifest and marketplace; touch when changing plugin metadata.
- `.github/`: GitHub Actions CI (`.github/workflows/ci.yml`: suite, bank check, mkdocs --strict and check-playbooks on every PR and push to main); touch when changing what CI runs.
- `tools/`: dev, CI, and skill scripts outside the bank loop (layout, headers, and list: `docs/policies/coding-standards.md` "### Tools" and `docs/overview/specs/09-module-catalog.json`); not loaded by hooks; `structure[tools]` restricts imports to `bin/infra/`, `bin/source/`, and `guards/*/check.mjs`. `tools/check-prompts` reads `bin/registry.mjs` and `bin/entity/role-prompt.mjs` through a child `node --input-type=module` process, not an import: `structure[tools]` forbids those imports and the child keeps the edge out of the tools-to-bin graph.
- `bin/`: CLI dispatch `bin/bank.mjs`, registry `bin/registry.mjs`, `bin/cmd/`, layer folders (`bin/feature/`, `bin/entity/`, `bin/infra/`, `bin/source/`), tests, `bin/testkit.mjs`; per-module detail → [Code Architecture](map/code-architecture.md).
- `config/`: `defaults.json`, the tunable defaults (audit, knowledge, context thresholds, budgets, timeouts, time windows, paths, external services/models, and per-command sections) with one env name each (`BANK_*`, except foreign-tool envs `OLLAMA_HOST`, `ANTHROPIC_DEFAULT_*`, `CLAUDE_CONFIG_DIR`, and `MEMORY_BANK`); `bin/` reads it only through `cfg` (leaf `config.mjs` in `bin/infra/`); touch to change a default or add a key.
- `docs/`: specs, ADRs, proposals, reports, guide, overview; edit per the doc-edit rules in `prompts/skills/utility/project-standard/SKILL.md` (specs only when promised behaviour changes, ADRs only on large multi-option decisions, map only when it misleads an agent, guide/overview/audit only on owner order).
- `eval/`: unified runner `eval/run.mjs`, `eval/methods/` (`probe/`, `scenario/`, `trigger/`), `eval/suites/` (`agents/`, `curate/`, `memory-protocol/`, `roles/`, `search/`, `skills/`), `eval/kit/`; detail → [Code Architecture](map/code-architecture.md).
- `hooks/`: `hooks/hooks.json`; touch to add or change a hook event.
- `guards/`: repo-owned guards (`guards/<scope>/<id>/`, scope `global` or this project's folder name; each with `GUARD.md`, optional `check.mjs`, tests, `fixtures/`); `bank setup` deploys each folder file for file to `<bank>/guards/<scope>/<id>/` (through a symlinked guards root, scope or folder it copies over without deleting) and removes every real bank guard folder the repo lacks, skipping hidden names and a symlinked guards root, scope or folder; `bank check`, run from the checkout `~/.config/luna-bank/framework` links to, fails a guard whose bank copy is missing or differs (`bin/entity/guard.mjs` `guardDeployState`, `deployGuardFolder`, `staleGuardFolders`).
- `prompts/protocol/`: `glossary.md` (term definitions) then `protocol.md` printed at SessionStart, each by its own command; the other files are refs read on demand via `${BANK_REF}`.

## Code architecture

Layers under `bin/` (`cmd` → `feature` → `entity` → `infra`, `source/` at the edge), enforced by `bin/map.test.mjs`; rules in `docs/policies/coding-standards.md`; proposal `docs/proposals/2026-10-31-code-architecture.md`.
Structure checks, HTML explainer diagrams (`docs/overview/`, including `12-retrieval-context.html` and `15-verification.html`), and `bin/`/`eval/` detail → [Code Architecture](map/code-architecture.md).

## Entry points

`bin/bank.mjs` dispatches via `bin/registry.mjs` and one thin descriptor per command in `bin/cmd/`; the per-module detail (every module of `bin/feature/`, `bin/entity/`, `bin/infra/`, `bin/source/` with its role) is owned by the generated catalog, not here:

- `docs/overview/specs/09-module-catalog.json`: the module inventory, agent-readable (the `docs/overview/09-module-catalog.html` page is the human view)
- `node tools/module-catalog/module-catalog.mjs`: regenerates the spec from each module's first comment; `tools/module-catalog/module-catalog.test.mjs` fails on drift
- `graphify explain <name>` / `graphify affected <name>`: per-name lookup and blast radius; when to use them: `docs/policies/graphify.md` (fresh per worktree: `graphify extract . --code-only --no-viz`)

## Boundaries and conventions

- Adapter process boundary, hook stdin/stdout, exit codes, tests, workflow/code rules → [Boundaries, Conventions, and Gotchas](map/conventions.md).
- Curate pipeline, run dir files, uncurated vs archived logs, run paths → [Curate](map/curate.md).
- Worktree kinds (item worktree vs agent isolation copy) → [Backlog and Orchestration](map/backlog-and-orchestrate.md).
- Log/stub/backlog file naming → [Data and Storage Layout](map/data-layout.md).

## Invariants and gotchas

Lazy dynamic imports in `bin/cmd/`, `NO_BANK` ownership, `gitGuard()` rules, and Claude Code 10,000-char hook stdout cap / `context.total_warn_chars` → [Boundaries, Conventions, and Gotchas](map/conventions.md).
A running `bank ui` Node ESM server keeps the modules it imported at start; merged code changes take effect only after restarting it.

## Docs map

Per component, where its goal, spec, ADRs, map and measures live: `docs/project-index.md`.
When to edit each doc kind: `prompts/skills/utility/project-standard/SKILL.md` ("When to edit").

| Folder | Holds | Naming |
|---|---|---|
| `docs/spec/memory/` | the bank spec: protocol, curator, adapters, eval | `<topic>.md` |
| `docs/adr/` | accepted decisions | `<NNNN>-<slug>.md` |
| `docs/proposals/` | discussion outcomes with decisions and rejected options | `<date>-<slug>.md` |
| `docs/research/` | evidence behind a proposal or ADR | `<topic>/` folder |
| `docs/reference/` | external systems and architecture reference notes | `<topic>.md` or `<topic>.archify.md` |
| `docs/overview/` | HTML explainer pages | `NN-<topic>.html` or `<topic>.html` |
