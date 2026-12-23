# Setup and Uninstall

!!! abstract "10-second summary"
    `node bin/bank.mjs setup` initializes the bank repository (if missing), creates the `bank` command, links skills/commands/agents/rules, and configures plugins for CLIs present on the machine.
    Use `--dry` to preview all actions without writing to disk; use `bank uninstall` to remove all framework symlinks and plugins without touching bank data.
    Authoritative sources: `README.md` (Setup and Uninstall), `AGENTS.md`, `adapters/agy/README.md`, and `docs/spec/memory/adapters.md`.

## Running `bank setup`

Requires **Node.js ≥ 22.5** and **git**. Clone the framework repository and run once:

```sh
git clone https://github.com/thanthanhan93/luna-bank-framework
cd luna-bank-framework
node bin/bank.mjs setup          # add --dry to preview
```

The command prints per-item statuses (`ok`, `created`, `updated`, `installed`, `relinked`, `removed`, `conflict`, `failed`) and exits `1` on a regular-file conflict, failed `pstack` pin, failed dependency download, or failed `bank check`.

!!! tip "Never overwrites regular files"
    The link step never overwrites existing symlinks or regular files. If the target path is a regular file, setup leaves it untouched and reports `conflict`. The one exception is a bot `MEMORY.md` or `memory/` that `bank uninstall` restored and that still matches the bank copy byte for byte: setup relinks it and reports `relinked`. For network-fetched dependency skills (`9router-web-search`, `9router-web-fetch`), a successful download replaces the previous copy and reports `overwritten`; offline runs keep a valid existing copy.

### What `bank setup` does

1. **Initializes the bank at `~/bank`** (if none exists): creates `rules/global`, `knowledge/global`, `skills/global`, `guards/global`, `work`, and runs `git init`. To use an existing bank, clone it to `~/bank` before running setup.
2. **Links config pointers**: creates `~/.config/luna-bank/framework` pointing to the framework repo and `~/.config/luna-bank/bank` pointing to the bank; links `~/.local/bin/bank` to `bin/bank.mjs` so `bank <cmd>` works directly.
3. **Links skills and curate agents**: links every directory containing `SKILL.md` under `prompts/skills/` and `prompts/commands/` into `$CLAUDE_CONFIG_DIR/skills` (default `~/.claude/skills`), cleaning broken or archived links; links `prompts/commands/curate/agents/*.md` into `~/.claude/agents/`.
4. **Links global rules**: links `~/.claude/rules/bank` to `<bank>/rules/global`.
5. **Installs or updates the Claude Code plugin**: runs `claude plugin marketplace add` and `claude plugin install luna-bank@luna-bank` (or `marketplace update` + `plugin update` when already installed). This plugin provides shared agents (`luna-bank:<name>`) and hooks from `hooks/hooks.json`.
6. **Validates and pins `pstack`**: checks playbooks in `prompts/pstack/*.md`, pins the version in `prompts/pstack/version` across present CLIs, links `~/.agents/playbooks/bank.md`, writes `pstack-models.md` from `prompts/pstack/models.md`, and syncs each Orca Claude profile's sheet and `pstack-claude` marketplace ref in its `settings.json`.
7. **Configures `opencode` and git hooks**: when `~/.config/opencode` exists, links the plugin, shared agents, curate agents, and commands; links `hooks/git/{post-checkout,post-commit,post-merge}` into the checkout's shared git hooks directory; installs dependency skills and runs `bank check`.

??? info "Environment overrides"
    - `BANK_FRAMEWORK`: framework path used by hooks (default `~/.config/luna-bank/framework`).
    - `MEMORY_BANK`: bank path (default `~/.config/luna-bank/bank`, falling back to `~/bank`).
    - Tunable thresholds, timeouts, and default paths live in `config/defaults.json`, each with its own env override.

## When to re-run `bank setup`

- **After merging changes to `prompts/agents/*.md`**: Claude Code reads shared agents from the plugin cache (`luna-bank:<name>`), not live from the git checkout after merge, so re-run `bank setup` to refresh the plugin cache.
- **Unlike `prompts/skills/` and `prompts/commands/`**: those two directories (plus `prompts/commands/curate/agents/`) are symlinked directly from the main checkout into `~/.claude/`, so changes take effect immediately on merge to `main`.

## Supported CLIs

The framework supports three CLIs sharing one bank; `bank setup` installs only what applies to the CLIs present on the machine:

| Component | Claude Code | opencode | agy |
|---|---|---|---|
| **Skills & Commands** | `~/.claude/skills/<name>` (from `prompts/skills/` and `prompts/commands/`) | Shares `~/.claude/skills/` + `~/.config/opencode/commands/<name>.md` | `~/.gemini/config/skills/<name>` (from `prompts/skills/` and `prompts/commands/`) |
| **Shared agents** | Plugin `luna-bank:<name>` (`prompts/agents/*.md`) | Symlinked to `~/.config/opencode/agents/` | — |
| **Curate agents** | Symlinked to `~/.claude/agents/` (`prompts/commands/curate/agents/*.md`) | Symlinked to `~/.config/opencode/agents/` | — |
| **Global rules** | Symlink `~/.claude/rules/bank` → `<bank>/rules/global` | Loaded via `context` hook | Loaded via `SessionStart` (`rules --global` for workers) |
| **Hooks & Adapter** | Plugin `luna-bank` (`hooks/hooks.json`) | Symlink `~/.config/opencode/plugins/memory-bank.js` → `adapters/opencode/bank.js` | `luna-bank` entry in `~/.gemini/config/hooks.json` |
| **pstack** | Marketplace `pstack-claude` + `~/.claude/pstack-models.md` + symlink `~/.claude/rules/pstack-models.md` → `../pstack-models.md` | Plugin + `instructions` in `opencode.json` | `agy plugin install` when `~/.gemini` exists + `~/.gemini/config/pstack-models.md` |

When several Claude profiles share one `rules` folder, the relative link makes every profile read the sheet beside the real rules folder (`~/.claude/pstack-models.md`).

For each Orca Claude profile at `~/Library/Application Support/orca/claude-profiles/<id>/home`, `bank setup` links `pstack-models.md` to the canonical sheet `~/.claude/pstack-models.md`, replaces a regular sheet an earlier setup generated (it carries the `Generated by bank setup` line) with that link, and reports `relinked`.
When the canonical sheet does not exist and this run does not write it (for example `CLAUDE_CONFIG_DIR` points elsewhere), setup leaves the profile's `pstack-models.md` as it is and reports `skipped`.
A regular sheet without the `Generated by bank setup` line, or a symlink pointing elsewhere, stays untouched and reports `conflict`; edits to a sheet that still carries the line are lost, so change `prompts/pstack/models.md` instead.
When a profile's registered `pstack-claude` marketplace is at the pinned version, setup also writes `v<version>` to `extraKnownMarketplaces["pstack-claude"].source.ref` in that profile's `settings.json`, editing only that value and preserving every other byte; a profile registered at another version, a missing file or one without a `pstack-claude` entry is skipped, while a symlink, invalid JSON, or an entry of unexpected shape stays untouched and reports `conflict`.

The `Models` table in `prompts/pstack/models.md` has an `orca seats` row with `antigravity` in the `claude` cell and `-` in the `opencode` and `agy` cells, so the Claude sheet carries the line `orca seats: antigravity`.
On a Claude Code session running in Orca, the pstack `SessionStart` hook sees that line and points `arena` and `interrogate` at Orca's seats reference, so one `antigravity` (agy) worker joins the panel beside the Claude members; a project with its own `.claude/pstack-models.md` uses that sheet instead.
Each seat costs a full agy session on agy's own sign-in and plan, and the Claude panel members still run as usual.
To turn it off, set the `orca seats` `claude` cell to `-` (or delete the row) in `prompts/pstack/models.md` and re-run `bank setup`; the rendered sheet then has no `orca seats:` line and the hook prints no Orca pointer.
In a project with its own `.claude/pstack-models.md`, delete the `orca seats:` line from that file instead.

See [Hooks](hooks.md) for per-event parity and asymmetries across the three CLIs.

## Verifying and uninstalling

```sh
bank check                                  # verify bank structure and context size (exit 0)
claude plugin list | grep luna-bank         # confirm plugin on Claude Code
```

To uninstall, run `node bin/bank.mjs uninstall` (add `--dry` to preview). It removes all symlinks created by setup, removes the `luna-bank` entry from `~/.gemini/config/hooks.json`, and uninstalls the Claude Code plugin; it **never** deletes the bank repo, framework files, or foreign symlinks.

??? info "What else uninstall reverses, and what it leaves"
    - **Global instructions**: removes `~/.claude/CLAUDE.md` and `~/.gemini/GEMINI.md` when they link into the framework; your own file stays.
    - **Git hooks**: removes the `post-checkout`, `post-commit` and `post-merge` links setup made; in your own hook file it strips only the `bank-hook-chain` block setup appended, and leaves any other hook untouched.
    - **pstack model sheets**: removes each `pstack-models.md` (Claude, opencode, agy) whose content equals what setup would write from the current checkout, plus its entry in `~/.config/opencode/opencode.json`, Claude's `rules/pstack-models.md` symlink when its stored target is exactly `../pstack-models.md`, and an Orca profile's `pstack-models.md` symlink when its stored target is exactly `~/.claude/pstack-models.md`; a sheet that differs (you edited it, or the checkout changed) stays and prints a `skip <path>` line.
    - **Orca bots**: turns the bot `MEMORY.md` and `memory/` links back into real copies of the bank files, so the bot keeps its memory and the bank keeps its copy.
    - **Left in place**: the pstack plugin (Claude and agy), the `opencode.json` pstack plugin entry, the graphify install, dependency skills and the bots' `SOUL.md`. These are shared tools or files you may use without the bank; setup overwrote the earlier `SOUL.md` without a backup, so removing it would leave the bot without one.
