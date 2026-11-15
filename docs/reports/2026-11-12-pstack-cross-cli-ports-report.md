# Pstack Cross-CLI Ports Survey (Claude Code & OpenCode)

## Bottom Line

No single pstack port delivers identical functionality across both Claude Code and OpenCode.
`michael-denyer/pstack-claude` is the closest cross-CLI candidate because it ships a full Claude Code plugin alongside an OpenCode 2 partial skill/context routing plugin, while OpenCode `<v2` is unsupported.
Earlier statements that "no OpenCode port exists" were wrong, and claiming the plugin "works on both" overstated parity without live runtime smoke tests.
This report is a repository and port survey based on static inspection as of 2026-11-12, not an exhaustive ecosystem audit or a runtime verification.

## Candidate Comparison (as of 2026-11-12)

| Candidate | Stars / Version | Claude Code Support | OpenCode Support | Install Mechanism | Key Differences & Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| [michael-denyer/pstack-claude](https://github.com/michael-denyer/pstack-claude) | 4,252 stars, 394 forks, v0.9.136 (`36f4336`, 2026-11-11, MIT) | Full plugin (`./plugins/pstack`) | Partial (OpenCode 2 skill/context routing) | Claude CLI `/plugin`; OpenCode 2 `opencode plugin add` | Adds `SessionStart` hook, policy forks, and formal-verification. |
| [painhardcore/pstack](https://github.com/painhardcore/pstack) | 20 stars, v1.2.0 (2026-11-02, MIT) | Full plugin (marketplace) | Static `.opencode` directory | Claude CLI marketplace; `cp -R .../.opencode project/` | Ports `cursor/plugins/pstack` (`ae5650...`, 2026-11-01); omits 5 Cursor skills and 4 playbooks. |
| [mboisvertdupras/pstack-opencode](https://github.com/mboisvertdupras/pstack-opencode) | 0 stars, `0.15.46` (2026-11-09) | None | Full OpenCode plugin | npm (`pstack-opencode@0.15.46`) | Registers 63 skills, slash commands, 5 agents, and gate hooks. |
| [falentio/opencode-pstack](https://github.com/falentio/opencode-pstack) | 1 star, v1.1.0 (2026-10-07) | None | Full OpenCode plugin | npm (`@falentio/opencode-pstack`) | Registers skills, 2 subagents, compaction hooks, and native `poteto_*` tools. |

Other repositories examined are unsuitable for direct testing.
`devalade/pstack-opencode` uses `rm -rf` on matching skill directories in `install.sh` and references a nonstandard `opencode2` target, so it should be avoided.
The `simpsonm09-org` repository is archived.
Upstream `cursor/plugins/pstack` supports Cursor and a generated Claude Code tree only.

## Evidence & Architecture Details

### `michael-denyer/pstack-claude`

Both `michael-denyer/pstack-claude` (`README.md:6,14`) and `painhardcore/pstack` (`README.md:3`, `UPSTREAM_COMMIT` `ae5650...`) explicitly port `cursor/plugins/pstack`.
In `michael-denyer/pstack-claude`, the [marketplace manifest](https://github.com/michael-denyer/pstack-claude/blob/main/.claude-plugin/marketplace.json) maps `./plugins/pstack`, and the root `package.json` (lines 45-47) exports `./server` pointing to `plugins/pstack/opencode/index.js`.
The OpenCode entrypoint (lines 9-49) registers pstack skills via `ctx.skill.transform`, injects root session context, and reads optional configuration via `XDG_CONFIG_HOME`.
That OpenCode entrypoint performs no network calls, shell execution, or file writes, though it does call `Bun.YAML.parse`.
Local `opencode v2.2.6` (`opencode plugin add --help`) confirms support for the `github:owner/repo#ref` specification documented in the [OpenCode plugins docs](https://opencode.ai/docs/plugins/) and [OpenCode build plugins docs](https://opencode.ai/docs/build/plugins).

### OpenCode-Only Ports

[`mboisvertdupras/pstack-opencode`](https://github.com/mboisvertdupras/pstack-opencode/blob/main/src/plugin/index.js) (`pstack-opencode@0.15.46`) and [`falentio/opencode-pstack`](https://github.com/falentio/opencode-pstack/blob/main/src/index.ts) (`@falentio/opencode-pstack` v1.1.0) are npm-distributed OpenCode plugins.
Neither provides a Claude Code plugin.

## Risks & Limitations

Installing third-party plugins carries execution risk, and no candidate is claimed to be safe.
Specifically, Claude Code hooks in `michael-denyer/pstack-claude` execute `sh` and `awk`, so the plugin must not be described as harmless.
No live runtime tests were executed on any candidate in this survey.
Using an isolated `XDG_CONFIG_HOME` for OpenCode testing is inferred from reading `plugins/pstack/opencode/index.js`, not verified at runtime.

## Practical Test Instructions (Unverified)

The documented OpenCode command below changes the global OpenCode plugin configuration; running it from a scratch project does not isolate that change.
Do not run the command if preserving the global configuration is required.

1. For a global OpenCode 2 install, run the documented command from `README.md:153-158`:

```sh
opencode plugin add 'github:michael-denyer/pstack-claude#main'
```

An isolated OpenCode setup may be possible with a project-level plugin path or separate `XDG_CONFIG_HOME`, but neither path was tested here.

2. To test the Claude Code side, register the marketplace and install the plugin inside Claude Code (`README.md:24-25`):

```text
/plugin marketplace add michael-denyer/pstack-claude
/plugin install pstack@pstack-claude
```

Both operations change installed plugin state, and neither has been run for this report.

3. For `painhardcore/pstack`, OpenCode uses a static copy (`cp -R .../.opencode project/`, `README.md:32`) rather than `opencode plugin add`, while Claude Code uses the marketplace CLI.
