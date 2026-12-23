# luna-bank-framework

A shared memory for coding agents. Claude Code and opencode read and write the same memory bank, so a lesson learned in one session or CLI shows up in the next.

- **Bank** (data): a git repo of markdown files, default `~/bank`. Owner's copy: [luna-knowledge-bank](https://github.com/thanthanhan93/luna-knowledge-bank) (private).
- **Framework** (code, this repo): `bin/bank.mjs` plus a small adapter per CLI.

How it works: at session start the agent gets the bank's glossary, protocol, project rules, and project skills. At session end it writes a short log. `/curate` turns logs into rules and skills, asking you before each rule or skill change (sessions write knowledge notes when verified). Spec: [docs/spec/memory/README.md](docs/spec/memory/README.md).

## Features

History: [CHANGELOG.md](CHANGELOG.md). CLI detail: [adapters.md](docs/spec/memory/adapters.md).

| Feature | Does | Claude Code | opencode |
|---|---|---|---|
| **Session start: load memory** | | | |
| `context protocol` | the protocol (`prompts/protocol/protocol.md`); second of four SessionStart `context` commands (glossary, protocol, rules, skills) | SessionStart hook | `context` hook |
| `context rules` | project rules only (global rules come via `~/.claude/rules/bank`), capped at `context.slice_max_chars` (20,000 chars, paths-only past the cap) | SessionStart hook | `context` hook |
| `context index` | INDEX of knowledge notes from `summary:` | CLI | CLI |
| `context skills` | project skills index (`skills/<project>/<name>/SKILL.md`: name, description, path) | SessionStart hook | `context` hook |
| `skills-sync` | links global bank skills into the harness skills dir and project skills into each checkout; heals moved links | SessionStart hook; reloads project skills | `context` hook (output discarded) |
| backlog & claims | `work/<project>/backlog/<id>.md`, explicit status lanes, atomic link (`.claim`) per branch; `backlog list\|show\|add\|status\|assign\|comment\|todo\|claim\|start\|release\|drop\|done\|sync` | yes | yes |
| `context off\|on\|status` | switch SessionStart output blocks on or off (`--subagent`: the rules and skills a subagent gets); `bank ui` shows live switches | CLI | CLI |
| `recent` | read-only session timeline across projects; `--days N` defaults to 2, `--file` finds sessions associated with a file | CLI | CLI |
| **During session** | | | |
| `context-check` | warns at 200k tokens: write log, hand off | UserPromptSubmit + Stop | turn-end tokens |
| `guard` | declared guards (`guards/<scope>/<id>/GUARD.md`) run by one dispatcher per hook event in Claude Code and opencode; `guard list\|show` manage them; `guard run <moment> --cli <cli>` is the hook entry | SessionStart, PreToolUse, PostToolUse, UserPromptSubmit, PreCompact, SubagentStart | each CLI adapter |
| **Session end: capture** | | | |
| `log-sweep` | stubs sessions that never ended; `--bg` at session start | SessionStart hook | spawned at setup |
| `log-stub` | session ended without a log → pointer stub with last assistant text and user turns | SessionEnd, PreCompact | turn end, compaction |
| `/handoff` | settled, pending, and next points written to a handoff file + path + ready `/compact` line | skill | command symlink to SKILL.md |
| `/log` | session log now to bank `work/<project>/log/...`, updates claimed item Todo | skill | command symlink to SKILL.md |
| `sync` | one git writer for the bank: `add -A` (possible secrets held back), commit, rebase `--autostash`, push; SessionEnd runs `sync --bg` | SessionEnd hook, CLI | CLI |
| `/map` | refresh `docs/map.md` after code changes; user-invoked | skill | command symlink to SKILL.md |
| stub `signals:` | repeated Bash, outage, denials, tool errors, interrupts, long waits → hint for curate; `closed:` marker lets curate skip its wait | yes | yes |
| **Curate: logs → memory** | | | |
| `/curate` | logs → rules and skills (trace, cross-run patterns); moves curated logs to `log/archive/`, one `curate:` commit per run; pushes bank; spawns the agents `curate-extractor` and `curate-drafter` (linked by `bank setup`) | skill + agents in `~/.claude/agents/` | command symlink to SKILL.md + `~/.config/opencode/agents/` |
| `curate prep` | pairs logs and stubs into units, writes run dir `.cache/curate/<run>/`, no commit; `--all` runs across repo-backed projects; `--skip-session <id>` leaves out the live session | CLI | CLI |
| background curate | processes eligible projects in the background and stages drafts (rules and skills) for review | SessionStart hook | session start |
| `curate validate\|verify\|commit` | check extractor output, verify drafts, archive resolved logs to `log/archive/`, commit via `bank sync`; skips and declines go to the ledger `curate/decisions.jsonl` | CLI | CLI |
| **Maintain the bank** | | | |
| `check` | lint: budgets, frontmatter, lesson sources, stale refs, secrets | CLI | CLI |
| `search` | hybrid FTS5 + ollama `bge-m3` (RRF) over `knowledge/`; each hit shows `via`, `cos=`/`bm25=` strength, snippet; FTS-only when ollama is down; `--index` builds the cache | CLI | CLI |
| `ui` | localhost web page: dashboard, search, bank files, Guards view, context switches and curate notices; commit snapshots locally without pushing | CLI | CLI |
| **Install and tooling** | | | |
| plugin | one install for hooks (they run `bank.mjs` from `$BANK_FRAMEWORK`, default `~/.config/luna-bank/framework`, so a `git pull` takes effect without plugin update); warns when bank missing | marketplace `luna-bank` | symlinked `bank.js` |
| `git-guard` | denies `git push` on a branch whose PR is merged and branch switches in the main checkout | PreToolUse hook (also `agy` PreToolUse) | - |
| `/overview` | keeps project pointer overviews current | skill | command symlink to SKILL.md |
| `/audit-knowledge` | audits knowledge notes (write side) and their retrieval (read side) over two adjacent windows; scripts in `scripts/` | skill | same skill dir |
| Shared agents | 4 roles in `prompts/agents/`: `researcher` finds facts, `thinker` selects approaches, `reviewer` assesses artifacts, `implementer` makes changes (`lead` is a command at `prompts/commands/lead/SKILL.md`) | plugin `luna-bank:<name>` | symlinks in `prompts/agents/` |
| eval | 38 questions, bank vs `--no-bank`, `--repeat N` | - | - |

## 1. Setup

Needs Node 22.5+, git and the system `tdd` skill at `~/.agents/skills/tdd/SKILL.md` (source: `skills/engineering/tdd` in <https://github.com/mattpocock/skills>).
Setup only checks that this file is a valid skill and never installs it.
Clone the framework anywhere, then run setup:

```sh
git clone https://github.com/thanthanhan93/luna-bank-framework
cd luna-bank-framework
node bin/bank.mjs setup          # `--dry` previews
```

Setup's link step never overwrites symlinks.
After a successful download, it replaces a symlink or directory at a dependency skill path with the upstream copy and reports `overwritten`; a regular file there is left untouched and reported as a conflict.
`bank setup` installs the upstream `9router-web-search` and `9router-web-fetch` skills and links the `9router-web-tool` entry skill; downloads need network, and offline setup keeps a valid old copy.
It prints status lines (`ok|created|updated|installed|relinked|removed|conflict|failed ...`) and exits 1 on a conflict, failed pstack check/pin, failed dependency install, missing or invalid system `tdd` skill, or failed `check`.
It does these steps:

1. Creates an empty bank at `~/bank` (`rules/global`, `knowledge/global`, `skills/global`, `guards/global`, `work`, `git init`) if none exists.
   To use the owner's bank instead, clone it to `~/bank` first (`gh auth login` first): `git clone https://github.com/thanthanhan93/luna-knowledge-bank ~/bank`.
2. Links `~/.config/luna-bank/framework` to the repo and `~/.config/luna-bank/bank` to the bank.
3. Links `~/.local/bin/bank` to `bin/bank.mjs`, so `bank <command>` works afterwards (add `~/.local/bin` to PATH if setup says so).
4. Links each leaf skill (a dir holding `SKILL.md`, at any depth under `prompts/skills/` and `prompts/commands/`) by name into the skills dir (`$CLAUDE_CONFIG_DIR/skills`, else `~/.claude/skills`; relinks dangling framework links and removes links for archived skills; opencode reads them too) and the curate agents `prompts/commands/curate/agents/*.md` into `~/.claude/agents/`.
5. Links `~/.claude/rules/bank` to `<bank>/rules/global` (plugins can't ship rules).
6. Runs `claude plugin marketplace add` and `claude plugin install luna-bank@luna-bank` (prints them when `claude` is missing); when the plugin is already installed it runs `claude plugin marketplace update luna-bank` and `claude plugin update luna-bank@luna-bank` instead. The plugin ships the shared agents as `luna-bank:<name>`; the curate agents come from step 4.
7. Validates `prompts/pstack/*.md` playbooks against `check-playbooks.mjs` (staged before linking), pins `pstack` from `prompts/pstack/version` across Claude (`pstack-claude` marketplace git ref `#v<version>` at `user` scope), OpenCode (`opencode.json` `plugins`), and Antigravity (`agy plugin install` when `~/.gemini` exists), links `~/.agents/playbooks/bank.md` to `prompts/pstack/bank.md`, and writes `pstack-models.md` from `prompts/pstack/models.md` for each present CLI (adding it to OpenCode's `opencode.json` `instructions`).
8. Only when `~/.config/opencode` exists: links the plugin, shared agents (`prompts/agents/*.md`), curate agents (`~/.config/opencode/agents/`, cleaning dangling old framework agent links), and each `prompts/commands/<name>/SKILL.md` into `~/.config/opencode/commands/<name>.md`.
9. Links `hooks/git/{post-checkout,post-commit,post-merge}` into the checkout's shared git hooks dir, checks that the system `tdd` skill exists and is valid (when missing or invalid, prints `failed system skill tdd: …`, continues with the remaining steps and exits 1; `--dry` only prints `would check`), installs dependency skills, and runs `bank check`.

An empty bank works; the protocol ([prompts/protocol/protocol.md](prompts/protocol/protocol.md)) is printed by `context protocol`, so the agent is told to write logs.

Optional overrides (no shell profile needed otherwise):

- `BANK_FRAMEWORK`: framework path used by hooks (default `~/.config/luna-bank/framework`).
- `MEMORY_BANK`: bank path (default `~/.config/luna-bank/bank`, then `~/bank`).
- Every tunable threshold, timeout, time window and default path/host/model is a key in `config/defaults.json` with its env override (for example `BANK_CTX_WARN_TOKENS`, `BANK_TURN_NUDGE_TURNS`, `BANK_ADAPTER_TIMEOUT_MS`); `config/defaults.json` is the full list.

### Uninstall

Run `node bin/bank.mjs uninstall` (`--dry` previews).
It removes all framework symlinks created by setup (including the global `CLAUDE.md`/`GEMINI.md` links and git hooks), strips the hook-chain block setup appended to your own git hooks, removes unedited `pstack-models.md` sheets, restores Orca bot memory links as real copies, and uninstalls the Claude plugin.
It never deletes the bank repo, framework files, or foreign symlinks; the pstack plugin, graphify and dependency skills stay (see `docs/guide/setup.md`).

## 2. Manual setup (and Windows)

Do the same by hand:

```sh
mkdir -p ~/.config/luna-bank ~/.claude/skills ~/.claude/rules
ln -s "$PWD" ~/.config/luna-bank/framework
ln -s ~/bank ~/.config/luna-bank/bank
for s in prompts/skills/*/*/ prompts/commands/*/; do ln -s "$PWD/$s" ~/.claude/skills/$(basename "$s"); done
ln -s ~/bank/rules/global ~/.claude/rules/bank
claude plugin marketplace add "$PWD"
claude plugin install luna-bank@luna-bank
```

On Windows use junctions instead of `ln -s`, e.g. `mklink /J %USERPROFILE%\.claude\rules\bank %USERPROFILE%\bank\rules\global`.
opencode: link `adapters/opencode/bank.js` to `~/.config/opencode/plugins/memory-bank.js`, the files in `prompts/agents/` and `prompts/commands/curate/agents/` to `~/.config/opencode/agents/`, and each `prompts/commands/<name>/SKILL.md` to `~/.config/opencode/commands/<name>.md`.
The plugin must be a symlink, not a copy: it finds `bin/bank.mjs` through it.

## 3. Verify

```sh
bank check                                                  # exit 0
claude plugin list | grep luna-bank                         # Claude: plugin enabled
```

In a git repo, start a session in either CLI and ask "what memory bank rules do you have?". It should quote the protocol and your `rules/global` files.

Browse/delete bank files: `bank ui` opens http://127.0.0.1:4777 (localhost only).
Delete moves files to `~/.cache/bank-ui-trash` (Restore in the page).
The UI never commits: commit in `~/bank` yourself, then run `bank check`.
Page: `bin/feature/ui/index.html` and ES modules under `bin/feature/ui/` (styles in `bin/feature/ui/styles/`), edit and reload.

## 4. Daily use

- Work as usual. Rules, claimed backlog item and project skills load by themselves.
- Past 200k tokens of context the agent is told to write its log and hand off. Then `/compact`.
- Every few days run `/curate`. It commits and pushes the bank.

## 5. Behavior guide

A bilingual (Vietnamese and English: `docs/guide/*.md` and `docs/guide/*.en.md`) guide to how the system behaves (Memory Bank, hooks, Curate, backlog, orchestration, audit, guards, search) lives in `docs/guide/` and is built with MkDocs Material.
Standard for editing it: `docs/policies/human-docs-standards.md`.

```sh
python3 -m venv ~/.venvs/mkdocs
~/.venvs/mkdocs/bin/pip install mkdocs mkdocs-material mkdocs-static-i18n

~/.venvs/mkdocs/bin/mkdocs serve    # live preview at http://127.0.0.1:8000
~/.venvs/mkdocs/bin/mkdocs build --strict    # check before a PR; writes to site_dir in mkdocs.yml
```

`serve` takes `--dev-addr 127.0.0.1:<port>` to change the port.
`--strict` fails on broken links, so link only between guide pages and cite specs by path in code font.
Diagrams use Mermaid and render in the browser; check each new one in the preview.
`mkdocs build` writes `site/` (gitignored); `bank ui` serves it at `/guide/` (the Guide button in the header), so rebuild after editing guide pages.

## 6. Notes

- Claude auto-memory is a second memory writer. Once the bank works, turn it off: `autoMemoryEnabled: false` in settings, or `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`.
- Upgrading from the old manual install: delete all `bank.mjs` hooks from `~/.claude/settings.json` (else they run twice) and re-point `~/.claude/skills/curate` to `prompts/commands/curate`.
- CLI differences: [docs/spec/memory/adapters.md](docs/spec/memory/adapters.md).

## Development

Project map for agents: [docs/map.md](docs/map.md).

```sh
node tools/test-run/test-run.mjs              # full suite (machine-wide lock across worktrees, per-file timings)
node tools/test-run/test-run.mjs --changed    # only tests covering changed files (vs origin/main; no lock unless full fallback)
node --test bin/ adapters/ tools/    # raw runner (still valid, unserialized)
node eval/suites/memory-protocol/run.mjs --dry   # see eval/README.md
```

