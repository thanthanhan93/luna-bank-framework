# Report: which kinds of variables go into one shared config

Goal (user, 2026-11-08): "các config nên gom lại 1 chỗ, các variable override đc"; wants 2-3 options for which kinds of variables go into one shared config.
Item: central-threshold-config-module. Three researcher reports follow, verbatim.

## Report 1: adapter boundary

ANSWER: The boundary rule forbids adapters and hooks from importing `bin/`. It does not forbid a neutral shared file, and nothing lists one as allowed. Adapters get no values from `bin/` at runtime, and two private numbers sit in them (timeout 5000, `CTX_WARN` 185000, the latter in pi only). `bank config get/show` costs about 45 ms per spawn, the same as any spawn the adapters already make.

FINDINGS:
- **Boundary rule** - `rules/CODING_STANDARDS.md:16` says adapters and hooks never import `bin/` and spawn `bin/bank.mjs` as a CLI. `bin/map.test.mjs:617-637` enforces it by scanning relative import specifiers that resolve under `bin/`, in `adapters/` and `hooks/` non-test `.js/.mjs/.ts` files. ADR 0038:13 and `docs/spec/memory/adapters.md:103` repeat it. A shared file outside `bin/` would pass that test. A `readFileSync` or `JSON.parse` would not even count as an import (inferred from the regex at `bin/map.test.mjs:94`). - observed
- **Adapter files** - only `adapters/opencode/bank.js` (193 lines) and `adapters/pi/bank.ts` (272 lines) exist. `hooks/` holds `hooks.json` and `hooks/git/{post-checkout,post-merge}`, which are shell scripts. `hooks.json` has `timeout` 10 at line 62 and 5 at lines 85, 96, 115, 136 and 156. - observed (`ls`, `rg`)
- **Private values in pi** - timeout default `5000` at `adapters/pi/bank.ts:16`, overridden by `BANK_ADAPTER_TIMEOUT_MS`. `CTX_WARN = 185000` at `:130`, with the comment "mirrors CTX_WARN in bin/feature/context-check.mjs", and it gates the `context-check` call at `:164`. `BANK_DUMP_EVENTS` at `:126` and the `MEMORY_BANK` and `~/.config/luna-bank/bank` bank-path mirror at `:21-25` are also in this file. - observed
- **Private values in opencode** - timeout default `5000` at `adapters/opencode/bank.js:14`, overridden by `BANK_ADAPTER_TIMEOUT_MS`, plus `BANK_DUMP_EVENTS` at `:18`. It holds no token number. Its comment at `:~155` says `CTX_WARN` in `bin/` owns the threshold. - observed
- **Timeout literal guard** - `structure[timeouts]` (`bin/map.test.mjs:594`, in `FAIL_MODE` at `:184`) scans `adapterFiles` too. `Number(process.env.X) || 5000` passes (`:606`). A bare `timeout: 5000` fails. - observed
- **Config already in `bin/`** - `bin/infra/env.mjs` `envMs(name, fallback)` is the shared parse rule. Env names in use: `BANK_GIT_TIMEOUT_MS`, `BANK_GIT_LONG_TIMEOUT_MS`, `BANK_GH_TIMEOUT_MS`, `BANK_GREP_TIMEOUT_MS`, `BANK_SWEEP_*`, `BANK_EMBED_*`, `BANK_OPENCODE_TIMEOUT_MS`, `BANK_GUARD_CHECK_TIMEOUT_MS`. `CTX_WARN` at `bin/feature/context-check.mjs:9` has no env override. The guard-check timeout uses `Number(process.env.X) || 2000` at `bin/feature/guard-check.mjs:19`. Other constants are bare, for example `bin/feature/log-sweep.mjs:22`, `bin/feature/context.mjs:16-17`, `bin/entity/log-list.mjs:14-16` and `bin/feature/search.mjs:13-15`. - observed (`rg`)
- **How adapters call `bin/`** - both use `execFile('node', [bin/bank.mjs, ...args])` with the timeout above (`adapters/opencode/bank.js:14`, `adapters/pi/bank.ts:~95-105`). Stdin is JSON for hook-style commands. Stdout is trimmed text, or reply JSON for `guard` and `context-check`. At session start both run 6 `context` spawns (`adapters/pi/bank.ts:~140`, `adapters/opencode/bank.js:~57`). opencode also spawns `guard run` per prompt and per tool call (`adapters/opencode/bank.js:~100-125`), plus `git-guard` per bash call. - observed
- **Spawn cost** - `node bin/bank.mjs --help` x5 gave 0.04 s each. `context-check` with stdin `tokens:1` x5 gave 0.04-0.05 s. Bare `node -e 0` x3 gave 0.04 s. So a config subcommand adds about 45 ms, and the spawn itself is Node startup. - observed (`/usr/bin/time -p`, 2-digit resolution)
- **Call frequency** - opencode spawns `context-check` once per turn (`session.execution.succeeded`) until a warning is stored (`adapters/opencode/bank.js:~170`). pi spawns it at `agent_settled` only when `tokens >= CTX_WARN` (`adapters/pi/bank.ts:~162-165`). A per-turn config spawn would be new overhead in pi and would add a second spawn per turn in opencode. - observed
- **No values flow from `bin/` to adapters today** - the adapters read only `process.env` and the reply text of the commands they spawn. They pass no env to `execFile`/`spawn`; the options are `cwd`, `encoding`, `timeout`, `detached`, `stdio` (`adapters/pi/bank.ts:~97-107`). `bin/` does not expose its constants to them. - observed
- **`CTX_WARN` can move fully into `bin/`** - `contextCheck()` already compares `h.tokens` to `CTX_WARN` and prints a warning only at or above it (`bin/feature/context-check.mjs:41-50`). The adapters could send tokens every turn and drop their own threshold. Cost: pi would then spawn every `agent_settled` instead of only past 185k. Because `tokens < CTX_WARN` prints nothing, behaviour stays the same. - observed (code), inferred (the pi cost change)
- **Install and load** - `bank setup` symlinks the files: `~/.config/opencode/plugins/memory-bank.js` and `~/.pi/agent/extensions/bank.ts`, targeting the checkout's `adapters/*/bank.*` (`bin/feature/setup.mjs:84-95`). Each adapter finds the checkout through `realpathSync` of itself (`adapters/pi/bank.ts:14`, `adapters/opencode/bank.js:10`). So `<checkout>/<neutral dir>/x.json` is reachable from both by path, with no copy. - observed
- **Loaders** - pi loads TypeScript through jiti (`loader.js:2`); pi accepts symlinked files (`pi-extension-install-location.md`, marked `invalid_at: 2026-11-06`). opencode auto-loads only `.js/.ts` (`adapters/opencode/bank.js:1`). Both adapters already use `node:fs`, so a runtime `readFileSync` of a JSON file needs no loader support. A static `import x from '...json'` was not tested in either runtime. - observed (fs use), inferred (the readFileSync path)

UNVERIFIED:
- Whether a static JSON or `.mjs` import works in the pi (jiti) and opencode runtimes. A new file would also need a decision on whether `structure[boundary]` should allow it (it counts only `bin/` specifiers).
- The pi dependency path on the machine and the opencode loader internals; I did not open opencode's source.
- `docs/spec/memory/adapters.md` has no config section beyond `:109` (env list); I did not read all 109 lines.

SOURCES: `rules/CODING_STANDARDS.md`, `docs/map.md`, `docs/spec/memory/adapters.md`, `docs/adr/0038-pi-coding-agent-adapter.md`, `adapters/pi/bank.ts`, `adapters/opencode/bank.js`, `bin/bank.mjs`, `bin/infra/env.mjs`, `bin/feature/context-check.mjs`, `bin/feature/setup.mjs`, `bin/map.test.mjs`, `hooks/hooks.json`, `hooks/git/post-checkout`, `knowledge/luna-bank-framework/pi-extension-install-location.md`, pi `loader.js` (grep only).

## Report 2: inventory of tunable values

ANSWER: The tunables sit in about 130 places across 8 kinds, and only 3 of the 5 env helpers exist in one shared module. The two real cross-boundary duplicates are `CTX_WARN` and the adapter timeout default (plus `MEMORY_BANK`, `BANK_DUMP_EVENTS` in `pi/bank.ts`). A structure test already enforces "no numeric timeout literal" but nothing guards caps, windows or thresholds.

FINDINGS (counts come from a classification list the researcher built by hand from the greps. Treat them as approximate, not command output):
- **Env helpers (observed)**
  - `envMs(name, fb)` at `bin/infra/env.mjs:2` accepts any finite number >0. Users: `gh.mjs:5`, `git.mjs:7-8`, `opencode.mjs:15`, `repo-grep.mjs:16`, `log-sweep.mjs:69,90,95`, `search.mjs:260,273`.
  - `posInt` at `bin/feature/guard-limits.mjs:6` accepts integers >0 only. Its one user is `DISPATCH_TIMEOUT_MS` (`:7`, default 4000).
  - Inline `Number(process.env.X) || n` has 3 sites. `guard-check.mjs:19` (`BANK_GUARD_CHECK_TIMEOUT_MS`, 2000), `opencode/bank.js:14` and `pi/bank.ts:16` (`BANK_ADAPTER_TIMEOUT_MS`, 5000).
  - Inline `Number(process.env.SA_X || n)` has 4 sites. `signals.mjs:5-7` (`SA_REWRITE_MIN` 40000, `SA_RERUN_WINDOW` 5, `SA_HIGH_CTX` 150000) and `router.mjs:9` (`SA_JOIN_MS` 3000).
  - String envs are read inline: `MEMORY_BANK` (`roots.mjs:12`), `BANK_EMBED_MODEL` (`search.mjs:16`, `bge-m3`), `OLLAMA_HOST` (`:20`, `127.0.0.1:11434`), `BANK_TRASH` (`serve.mjs:22`), `BANK_GIT_HOOKS_DIR` (`setup.mjs:97`), `CLAUDE_CONFIG_DIR` (`skill.mjs:14`, `check.mjs:123,161`), `BANK_GUARD_STATE_DIR` (`guard-check.mjs:31`), `SA_ROUTER_DB` (`router.mjs:8`).
- **(a) Context/token thresholds, 12 values**
  - `CTX_WARN=185000` is in `context-check.mjs:9` and `pi/bank.ts:130`. It is duplicated across the adapter boundary, and the comment at `pi/bank.ts:130` says it "mirrors" the bin one.
  - `opencode/bank.js:180` does not copy it. It sends `tokens` and the CLI decides.
  - Bank-output limits live at `context.mjs:16`: `INDEX_MAX` 120, `SKILLS_MAX` 40, `SKILLS_DESC_WARN` 10000, `OUT_WARN` 9000, `RULES_WARN` 10000, `CONTEXT_WARN` 20000. `OUT_MAX` 10000 is at `roots.mjs:7`, `WINDOW_TOKENS` 200000 at `skill.mjs:51`.
  - Tests pin `INDEX_MAX` (`context.test.mjs:176`), `SKILLS_MAX` (`:440`) and `OUT_MAX` (`map.test.mjs:134`). The 185k value is pinned by `context-check.test.mjs:11,16`, with fixtures at 190000 and 40000.
  - `HIGH_CTX=150000` in tools is a separate analysis threshold.
- **(b) Timeouts, 22 values, 13 env-overridable (the best-covered kind)**
  - These have env overrides: `BANK_GIT_TIMEOUT_MS` 2000, `BANK_GIT_LONG_TIMEOUT_MS` 60000, `BANK_GH_TIMEOUT_MS` 5000, `BANK_OPENCODE_TIMEOUT_MS` 10000, `BANK_GREP_TIMEOUT_MS` 10000, `BANK_EMBED_BUDGET_MS` 5000, `BANK_EMBED_INDEX_TIMEOUT_MS` 120000, `BANK_SWEEP_LOCK_STALE_MS`, `BANK_GUARD_DISPATCH_TIMEOUT_MS` 4000, `BANK_GUARD_CHECK_TIMEOUT_MS` 2000, `BANK_ADAPTER_TIMEOUT_MS` 5000.
  - Test pins: `paths.test.mjs:21-28` (git 2000/60000), `guard-limits.test.mjs:14` (4000). `bin/testkit.mjs:12-16` sets three of them to 60000 for tests.
  - Not overridable and unnamed: dispatch deadline `0.75 *` at `guard-dispatch.mjs:75`, sqlite `busy_timeout=5000` at `search.mjs:115`, sleep 50 ms at `bin/cmd/sync.mjs:17` and `backlog.mjs:156`.
  - Eval-only literals, not overridable: `eval/run.mjs:99,109`, `curate-roles/run.mjs:123`, `curate-pilot/run.mjs:114,131`.
  - `hooks/hooks.json` carries its own `timeout` values (5, and 10 at `:62`), a third copy outside code.
  - The 4000 dispatch default is documented as "below the adapter 5000" (`guard-limits.test.mjs:14`), so these two values are coupled.
  - `bin/map.test.mjs:580-598` (rule 6, `FAIL_MODE`) forbids a `timeout... = N` literal without `envMs(` or `process.env` in bin/ and adapters/.
- **(c) Size/length/count caps, 48 values, 1 env-overridable (`SWEEP_CAP`)**
  - Named and pinned by tests: `ID_MAX` 60, `GUARD_ID_MAX` 60, `GUARD_BODY_MAX` 2000, `DETAIL_MAX` 200, `SKILL_DESC_MAX` 250, `FILE_LINES_MAX` 8, `USER_MAX` 8, `FILES_CAP` 4096, `READ_MAX` 15, `SLICE_MAX` 20000.
  - Named, not pinned: `SEEN_MAX` 2000 (imported by the test at `log-sweep.test.mjs:8`), `BATCH_BUDGET` 40000, `CTX_TAIL` 1<<20, `CHUNK`/`HEAD`/`TAIL` byte sizes at `claude.mjs:76` and `pi.mjs:54`, the search block at `search.mjs:13`.
  - Duplicated: the "summary 80 chars" check at `schema.mjs:69`, `verify.mjs:44,153` and `ledger.mjs:132`. `INDEX_W` is 80 at `fs.mjs:7`. The `clip(...,100)` value appears at `context.mjs:44,71` and `file-history.mjs:73`, with `INTENT_CLIP` 100 at `log-list.mjs:38`. `clip(...,40)` is at `backlog.mjs:152,162`.
  - Unnamed: `snip 160/100/200` at `log-stub.mjs:148-178` and `stub.mjs:96-98`, `denied.length < 10` (`log-stub.mjs:178`), `rgRes.count >= 50` (`repo-grep.mjs:282`), `110` at `backlog.mjs:155`, `maxBuffer` (`git.mjs:26`, `sync.mjs:31`, `pilot/run.mjs:30`, `eval/search.mjs:62`).
- **(d) Time windows/ages, 13 values, 3 env-overridable (`SWEEP_DAYS` 7, `LOCK_STALE`, `SA_RERUN_WINDOW`)**
  - Named: `DONE_DAYS` 2 (`context.mjs:17`), `SLICE_DAYS` 90 (`ledger.mjs:127`), `LOG_FRESH` 45 min (`log-list.mjs:14`), `TRANSCRIPT_FRESH` 1 h (`:15`), `CLOSED_TOLERANCE` 5000 (`:16`).
  - `864e5` is repeated at `log-list.mjs:38` (as `DAY`), `backlog.mjs:39`, `ledger.mjs:137` and `log-sweep.mjs:90`.
  - Tests pin `TRANSCRIPT_FRESH` and `CLOSED_TOLERANCE` (`log-sweep.test.mjs:13-14`) and `SWEEP_DAYS` and `SWEEP_CAP` (`:37`).
- **(e) Analysis-tool thresholds, 12 values, 3 env-overridable (`SA_*` in `signals.mjs`)**
  - Env-driven: `REWRITE_MIN`, `RERUN_WINDOW`, `HIGH_CTX`.
  - No env override: `session-audit.mjs:8-9` has `READ_BIG_LINES` 300, `BASH_BIG_BYTES` 15000, `CW_REBUILD_TOKENS` 30000, `BIG_ITEM_TOKENS` 4000, `IMAGE_BYTES` 6000, the `TOP_*` values and `CHARS_PER_TOKEN` 3.5.
  - `CHARS_PER_TOKEN` appears in three places: 4 in `signals.mjs:8`, 4 in `skill.mjs:51`, 3.5 in `session-audit.mjs:9`.
  - Unnamed: the gap buckets 5 and 60 at `session-audit.mjs:106`. No test pins any of these tools values (grep over `tools/` tests found none).
- **(f) Paths/models/hosts, 20 values, 14 env-overridable**
  - `MEMORY_BANK` is read in `roots.mjs:12` and again in `pi/bank.ts:23`. `BANK_DUMP_EVENTS` is read in both adapters (`opencode/bank.js:18`, `pi/bank.ts:126`). `CLAUDE_CONFIG_DIR` is read in `skill.mjs:14` and twice in `check.mjs`.
  - Not overridable: `CFG` (`roots.mjs:8`), UI port 4777 (`serve.mjs:23`, a CLI argument only), model `haiku` (`eval/run.mjs:109`), the `/tmp/curate-*` roots (`curate-pilot/run.mjs:15`, `curate-roles/run.mjs:107`).
  - `OLLAMA_HOST` and `BANK_EMBED_MODEL` are read inline at `search.mjs:16,20`, pinned only by `search-index.test.mjs:178,188`.
- **(g) Rendering/layout constants (inferred)**
  - `tools/module-catalog.mjs:54-58` has `PITCH` 226, `STEP`, `COLS`, `X0`, `LABEL` and others. `ROLE_MAX` 70 and `SHOW_MAX` 36 are at `:10,:43`. `INDEX_W` and `clip` widths are borderline between (c) and (g). Not counted in the table below.
- **(h) Unnamed literals**
  - Counted inside (b), (c), (d), (e) above: 9 unnamed timeouts, 12 caps, 1 window, 1 analysis threshold, 2 paths.
  - The `% 10 !== 0` turn nudge at `context-check.mjs:23` is a window-type literal. The "10" is also inside the message string at `:30`, so the two copies must stay in sync.
  - `Math.round(t / 1000)` at `:46` is formatting, not a tunable.
- **Adapters need (observed)**
  - The adapters read three things: `BANK_ADAPTER_TIMEOUT_MS`, `CTX_WARN` (pi only) and `MEMORY_BANK` (pi).
  - Adapters never import `bin/` (`CODING_STANDARDS.md:17`). A shared config would have to be a file or env that the adapter reads itself, or a CLI call, or be copied.
  - `opencode/bank.js:180` already uses the CLI-decides pattern for the context threshold.
- **Counts per kind, with dup/unnamed/env** (source: hand-built list, not command output; overlap exists, rows sum to more than the 127 total because (a) and (e) share two values)

| Kind | Total | Duplicated | Unnamed | Env |
|---|---|---|---|---|
| a context | 12 | 2 | 0 | 2 |
| b timeouts | 22 | 4 | 9 | 13 |
| c caps | 48 | 11 | 12 | 1 |
| d windows | 13 | 4 | 1 | 3 |
| e analysis | 12 | 2 | 1 | 3 |
| f paths/models | 20 | 6 | 2 | 14 |

- **Verdicts**
  - (a) Few values, with one real cross-boundary duplicate, `CTX_WARN`.
  - (b) Mostly named and already env-driven, but with 3 different parse helpers and 9 unnamed literals.
  - (c) The largest kind, 1 of 48 overridable, with the most unnamed values and duplicates.
  - (d) The `864e5` literal is repeated 4 times and only 3 windows are overridable.
  - (e) All live in `tools/`, with no adapter need, and the `SA_*` ones are already env-driven.
  - (f) Env is the common pattern, but each site parses it inline, and `pi/bank.ts` repeats `MEMORY_BANK`.

UNVERIFIED:
- Per-kind counts and dup/unnamed/env flags are a hand tally from grep output, not a command result.
- (g) was not counted and no test pins for it were checked.
- Test pins for `BATCH_BUDGET`, `SEEN_MAX` and `SKILLS_DESC_WARN` were not individually opened.
- Whether `hooks.json` timeouts match the code defaults was not compared.
- `eval/questions.mjs`, `eval/curate-roles/cases.mjs` and `module-catalog.mjs` below line 58 were not scanned.
- Dup/unnamed flags for log-stub's `snip` widths are unchecked beyond the grep lines cited.

## Report 3: how other systems organise config

ANSWER: The systems checked do not use one pattern. Claude Code, pi and git centralise user-facing, documented settings and expose them through env or flags. Internal caps and limits stay as constants next to their owner, and no sampled system gives every constant an env override. No sampled system uses a per-value registry with unit and doc metadata, but Claude Code's env-var reference and pi's settings schema both document each value.

FINDINGS:
- **Claude Code, central keys plus per-key env pairing.** Settings come from JSON files with a fixed precedence (managed > `--settings` > local > project > user). Env vars are not a level in that stack; the winner is decided per key/variable pair. - https://code.claude.com/docs/en/settings ("Settings precedence") - observed
- **Claude Code, limits exposed as env vars.** The env reference documents numeric limits as env vars with defaults: `API_TIMEOUT_MS` 600000, `BASH_DEFAULT_TIMEOUT_MS` 120000, `CLAUDE_CODE_MAX_RETRIES` 10. - https://code.claude.com/docs/en/env-vars (first 100k of 188k chars read) - observed
- **pi, central user-tunable defaults.** `SETTINGS_DEFAULTS` holds compaction, retry and terminal values, and the doc comment says it is shared by accessors and the JSON Schema. Env reads in `config.ts` are only `PI_CODING_AGENT_DIR`, `PI_PACKAGE_DIR`, `PI_SELF_UPDATE_COMMAND`, `PI_SHARE_VIEWER_URL`, `PI_BUNDLED_NODE`. - https://raw.githubusercontent.com/badlogic/pi-mono/main/packages/coding-agent/src/core/settings-defaults.ts, `.../src/config.ts` (`grep process.env`) - observed
- **pi, owner-local constants.** Local, non-overridable `export const` caps exist in the files that use them: `DEFAULT_MAX_LINES=2000` and `DEFAULT_MAX_BYTES` in `core/tools/truncate.ts:11-12` (a grep found no env read there), `DEFAULT_HTTP_IDLE_TIMEOUT_MS` in `http-dispatcher.ts`, `MAX_SERVERS_SECTION_CHARS` in `extensions/mcp/index.ts`. Only a regex match on `^export const (DEFAULT_|MAX_)` was run (7 hits), so the count of unexported ones is unknown. - https://raw.githubusercontent.com/badlogic/pi-mono/main/packages/coding-agent/src/core/tools/truncate.ts - observed
- **opencode, per-domain limits next to the owner.** Guard limits live in `packages/codemode/src/vm/runtime/limits.ts` (`MAX_STRING_LENGTH` etc.) with a rationale comment. The tree has several other `limits.ts` and `constants.ts` files (listing only), so limits are per package, not one global file. - https://raw.githubusercontent.com/sst/opencode/dev/packages/codemode/src/vm/runtime/limits.ts - observed
- **opencode, feature flags centralised.** `packages/core/src/flag.ts` resolves each flag with a recorded source (`"env" | "config" | "default"`) from `OPENCODE_FLAGS` (env), then config, then default. - https://raw.githubusercontent.com/sst/opencode/dev/packages/core/src/flag.ts - observed
- **opencode, other env reads scattered.** `OPENCODE_*` env reads are per file, mostly paths, binaries, keys and toggles (`OPENCODE_PTY_BIN`, `OPENCODE_DB`, `OPENCODE_DISABLE_FREE_MODELS`). Only the first 400 of the `packages/core` and `packages/opencode` files were scanned. The docs page `https://opencode.ai/docs/config/` documents only `{env:VAR}` substitution inside config values, not env override of keys. - observed
- **git, generic override mechanism.** Config is layered: system < global < local < worktree < `GIT_CONFIG_COUNT`/`KEY_n`/`VALUE_n` env < `git -c`. Env pairs carry the config key name itself, so any key is overridable without a per-key env name. - https://git-scm.com/docs/git-config (first 100k of 448k chars read) - observed
- **12-factor and the CLI tools, config versus code.** 12-factor defines config as "everything that is likely to vary between deploys", kept in env. Internal config that "does not vary between deploys" is "best done in the code". ripgrep reads one env var, `RIPGREP_CONFIG_PATH`, which points to a file of flags (https://raw.githubusercontent.com/BurntSushi/ripgrep/master/GUIDE.md). ESLint does file lookup plus `-c`, and its page has no env override (https://eslint.org/docs/latest/use/configure/configuration-files). - https://12factor.net/config - observed
- **Failure modes of one big constants file, source-backed.** A single constants file grows into a dumping ground. Constants shared across boundaries couple every user to the defining module. Cycles appear when the constants module imports anything that imports it back, and the fix is a leaf module with no imports. The recommended placement is next to the feature, and a value is elevated to a central location only once it is reused. - https://www.hacklewayne.com/the-constants-file-is-an-anti-pattern-so-is-the-interface-folder-placement-by-functionality-not-technical-concerns (observed, fetched). The dumping-ground and cycle claims come from a WebSearch summary of blog posts; the Shaun Finglas fetch failed with an SSL error, so those are inferred.

UNVERIFIED:
- Tests pinning values as a failure mode: no source found.
- Claude Code's internal caps (output truncation, context thresholds) were not checked for being env-overridable beyond the three env-var entries above; the second half of the env-vars page was unread.
- opencode's `OPENCODE_CONFIG*` env vars are absent from its docs page, and source was not searched for them.
- Every source for the constants-file failure modes is blog-grade, not primary.
- The adapters' no-import constraint has no comparable-system evidence. git's, pi's and opencode's subprocess handling were not checked.

SOURCES: https://code.claude.com/docs/en/settings, https://code.claude.com/docs/en/env-vars, https://opencode.ai/docs/config/, https://git-scm.com/docs/git-config, https://12factor.net/config, https://eslint.org/docs/latest/use/configure/configuration-files, https://raw.githubusercontent.com/BurntSushi/ripgrep/master/GUIDE.md, the sst/opencode and badlogic/pi-mono raw files cited above, https://www.hacklewayne.com/the-constants-file-is-an-anti-pattern-so-is-the-interface-folder-placement-by-functionality-not-technical-concerns

## Thinker picks (not averaged; the user chooses)

### Thinker 1 (sonnet): option B, kinds a, b, d, f

- **Moves:** context thresholds, timeouts, time windows, paths/hosts/models into one `config/defaults.json` at the repo root, read through `bin/infra/config.mjs` (extends `envMs`; each key has `{default, env}`).
- **Stays:** caps (c), analysis thresholds (e), layout (g) beside their owner.
- **Adapters:** `readFileSync` the JSON through their existing `ROOT` and apply `Number(env) || default`; `CTX_WARN` moves fully into `bin/`.
- **Size:** about 20-25 files.
- **Flips to:** C if caps and analysis thresholds must be overridable; A (only duplicates, about 8 files) if only the duplicates matter; a CLI call if jiti or opencode cannot read the file.
- **Needs:** a live smoke of the adapter file read on pi and opencode before merge.

### Thinker 2 (opus): option 1A, env knobs only

- **Moves:** every value already read from env (`BANK_*`, `SA_*`) behind one parse helper in `bin/infra/config.mjs`, plus `CTX_WARN` with a new `BANK_CTX_WARN`.
- **Stays:** caps, windows, session-audit thresholds, layout as owner-local constants.
- **Adapters:** pi drops its `CTX_WARN` copy and sends `tokens` each `agent_settled`; `BANK_ADAPTER_TIMEOUT_MS`, `MEMORY_BANK`, `BANK_DUMP_EVENTS` stay env reads in the adapters (the timeout bounds the spawn itself).
- **Size:** about 16-18 files.
- **Flips to:** 1B (adds windows and caps, about 30 files, about 25 new env names) if the user wants to tune caps or windows; adds a neutral `config/defaults.json` if "one place" is read strictly.
- **Needs:** a live probe that a spawn per `agent_settled` does not block pi.

### Disagreement

- Both keep caps, analysis thresholds and layout out of the module.
- They differ on one point: whether adapters read a shared neutral JSON file (thinker 1) or keep their own env reads (thinker 2).
- Auto mode took no winner: the user asked to choose among the options.

## Decision

Winner (user, 2026-11-08 "đồng ý phương án 2"): the middle option. One `config/defaults.json` at the repo root holds the operator-tunable kinds: context thresholds (a), timeouts (b), time windows (d), paths/hosts/models (f). `bin/infra/config.mjs` is the only reader in `bin/`; adapters `readFileSync` the same file and apply the same `Number(env) || default` rule. Every moved value has an env override.

Rejected:
- Narrow (only duplicated values): leaves about 100 values scattered and three env-parse helpers, so "one place" is not met.
- Wide (every named constant): newly overrides about 60 caps and literals nobody tunes, pinned tests break, and the file becomes a dumping ground; no sampled system does it.

Assumptions (user answered only the option, not questions 2 and 3):
- "Override" means env only; no user config file.
- Kinds c (caps), e (analysis thresholds, `HIGH_CTX` included, already env-driven) and g (layout) stay beside their owner, so `tools/` is out of scope.
- pi keeps its `CTX_WARN` gate but reads the value from the shared file: no new spawn per turn, nothing to probe in pi's event loop. Thinker 1 would move the decision fully into `bin/`; thinker 2 would too. Both rejected here as a larger change with a runtime risk.
