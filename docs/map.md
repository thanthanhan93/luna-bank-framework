# Luna Bank Framework Map

Paths prefixed `bank:` are in the memory bank repo, not in this repo.
Bank location, first match wins: `MEMORY_BANK`, then `~/.config/luna-bank/bank` (symlink made by `bank setup`), then `~/bank` (`BANK` at the top of `bin/bank.mjs`).

## Start here by task

| Task | Read first | Verify |
|---|---|---|
| set up a new machine | `README.md`, `bin/setup.mjs` | `node bin/bank.mjs setup --dry` |
| fix a CLI bug | `bin/bank.mjs` | `node --test bin/` |
| add or change a hook | `hooks/hooks.json`, `docs/spec/memory/adapters.md` | `node --test bin/ adapters/` |
| change protocol text | `protocol/protocol.md` | `node bin/bank.mjs check` |
| recall what was done recently | `bin/bank.mjs` (`recent`) | `node bin/bank.mjs recent` |
| port a change to opencode | `adapters/opencode/bank.js`, `docs/spec/memory/adapters.md` | `node --test adapters/` |
| change a skill | `agent-skills/<skill>/SKILL.md` | no automated check; review diff |
| change the session audit | `bin/session-audit.mjs` | `node --test bin/` |
| run the eval | `eval/README.md`, `docs/spec/memory/eval.md`, `docs/reference/eval-pilot-design.md` | `node eval/run.mjs --dry` |
| add a doc | `docs/proposals/2026-10-19-docs-layout.md` | no automated check; review diff |

## Mental model and main flows

Single-file Node CLI (`bin/bank.mjs`, no npm deps) driven by Claude Code hook events and an opencode plugin.
Data is Markdown files in a separate git repo, the bank; this repo holds code, adapters, skills and eval only.
Spec: `docs/spec/memory/README.md`; decision: `docs/adr/0032-memory-bank.md`.

- `SessionStart`: `hooks/hooks.json` runs `bank.mjs context rules` then `context index`; `rulesOutput()` and `indexOutput()` print rules, the claimed backlog item and the knowledge index to stdout (injected into the session); `mirror()` also writes path-scoped rules to `<repo>/.claude/rules/bank/` (read-only copies). See `protocol/protocol.md`.
- `UserPromptSubmit` and `Stop`: `context-guard` reads hook JSON on stdin; `contextGuard()` warns on stdout once the transcript passes `CTX_WARN` tokens and keeps a per-session marker file.
- `PreCompact`: `log-stub` then `context-guard`; `contextGuard()` clears the session marker.
- `PreToolUse`: `git-guard`; `gitGuard()` answers with JSON `permissionDecision: deny` on stdout.
- `SessionEnd` (also `PreCompact`, opencode turn end): `log-stub`; `logStub()` writes `bank:work/<p>/log/<date>-<hhmm>-stub-<sid8>.md` pointing at the transcript, with `extractSignals()` error markers, user turns (turn 1, post-interrupt, mid-session; capped at 8 lines), tool uses (first prompt, post-interrupt, 160 chars, redacted, `L<n>` pointers), final assistant excerpt (`assistant final:`, up to 10 lines from the tail), denied commands and bank writes, no stub under `os.tmpdir()` or `/tmp`; `SessionEnd` stamps `session:`/`cwd:` into the session's logs, unless the agent already wrote a real log this session (`docs/adr/0035-session-error-signals.md`).
- /log and /handoff skills (agent writes): `bank:work/<p>/log/*.md`, `bank:work/<p>/handoff/*.md`. The /log skill (`agent-skills/log/SKILL.md`) runs `bank.mjs log-close <logfile>` after a final log; `closeLogFile()` stamps a closed time so the curator takes the log at once.
- /curate: the skill (`agent-skills/curate/{SKILL,extractor,labels,writer,drafter}.md`) drives `bin/curate.mjs` (dispatched from `bank.mjs curate`); one project and one commit per run (`docs/spec/memory/curator.md`, `docs/adr/0033-curate-trace-and-signals.md`, `docs/proposals/2026-10-24-curate-role-split.md`).
  - `bin/curate.mjs prep --units [--project p|--all] [--batch N] [--skip-session <id>]` (default 3): pairs uncurated logs and stubs by `session:` into units, skips live sessions and curated files (`curated:` run id with a matching hash, or no hash), lists noise stubs, makes no commit, writes `bank:.cache/curate/<run>/`; log and stub lines are numbered in the batch prompt; `--skip-session` (id >= 8 chars, else exit 2) leaves out logs whose `session:` starts with the id and the stub `-stub-<first 8 chars>.md` (the /curate skill passes the orchestrator's own session id) and prints `skip session <id>: <n> files`.
  - Extractor subagents (≤3 units per batch) write only `batch-<k>.json`; `bin/curate.mjs validate --run <id>` checks them, clears `facts/` first, and splits candidates into `facts/`, `lessons.json`, `todos.json`, `drops.json`.
  - Knowledge writer subagents write one `knowledge/` note per slug and a report in `writer/*.json`; `bin/curate.mjs stage --run <id>` applies todos to backlog, records `staged.json` with hashes of writer-report notes, and writes `summary.txt` (writer report schema: see Invariants and gotchas).
  - The orchestrator shows `summary.txt`, collects rule drafts and y/n into `decisions.json`, and writes approved `bank:rules/`; `bin/curate.mjs commit --run <id>` stamps `curated: <run-id> <hash12>` on processed logs (`<run-id>` only on stubs), commits dirty `.md` under `knowledge/` and `rules/` plus run paths with `git commit --only`, and adds a `run: <id>` line to the body. Nothing deletes logs or stubs.
  - `bin/curate.mjs restore <commit>|--since <date> [--project p] [--apply]`: dry by default; recovers logs an older run deleted, strips `curated:`, never commits.
  - Run dir `bank:.cache/curate/<run>/` (self-gitignored): `units.json`, `baseline.txt`, `baseline-hash.json`, `batch-<k>.prompt.md`, `batch-<k>.json`, `facts/`, `lessons.json`, `todos.json`, `drops.json`, `writer/*.json`, `summary.txt`, `staged.json`, `decisions.json`.
- Backlog: `backlogCmd()` add writes `bank:work/<p>/backlog/<id>.md`; claim writes `<id>.claim` (owner = `claimKey()`, the branch or `dir:<repo>`); done moves the item to `backlog/done/<id>-<date>.md`; `clean` uses `gh pr list` and `git worktree list` to release merged claims (`docs/adr/0034-backlog-replaces-state.md`).
- `bank setup`: `bin/setup.mjs` creates the bank skeleton (`git init`), links `~/.config/luna-bank/{framework,bank}`, `~/.local/bin/bank`, skills into `~/.claude/skills/`, rules into `~/.claude/rules/bank`, installs the Claude plugin, links the opencode plugin; ends with `check()`.
- `bank ui`: `bin/serve.mjs` serves `bin/serve.html` on 127.0.0.1; delete moves a file to `BANK_TRASH` (restorable).
- opencode: `adapters/opencode/bank.js` calls the same `bin/bank.mjs` per event (`docs/spec/memory/adapters.md`); at session start it runs `context rules --global --no-mirror` and `context index`.
- Session audit: `bin/session-audit.mjs` reads Claude Code transcripts under `~/.claude/projects` and optionally USD cost from the 9router sqlite db (`--router-db`, default `~/.9router/db/data.sqlite`); `forkGuard()` detects dead fork copies and skips them, `--forks` resolves a session to the live copy; it never touches the bank.

## Data and storage layout

No DB of record. State is the bank git repo plus links under `~/.config/luna-bank`; `bank search` keeps a rebuildable, self-gitignored cache `bank:.cache/bank.db`.
- Layers (Rules / Knowledge / Work), scope axis (`<project>` | `global`) and per-layer CRUD: `protocol/protocol.md` `## Bank`; spec `docs/spec/memory/README.md` Layers.
- `bank:knowledge/`: durable notes, `global/` and per project; the index is built by `indexOutput()`.
- `bank:work/<p>/log/`: session logs and stubs; never deleted, `curated: <run-id> <hash12>` marks the processed logs, stubs carry `curated: <run-id>` (hash and re-curation: Invariants).
- `bank:.cache/curate/<run>/`: curate run files (see the /curate flow).
- `bank:work/<p>/backlog/`: open items `<id>.md` and claims `<id>.claim`; closed items in `backlog/done/`.
- `bank:work/<p>/handoff/`: handoff notes.
- `bank:work/<p>/docs/`: project work docs (proposals, design notes) when the repo forbids docs.
- `bank:rules/`: `global/` and per-project rules loaded at session start.
- Format and budgets: `protocol/protocol.md` and reference files; `bank check` enforces them.

## Annotated directory tree

- `adapters/`: opencode port (`adapters/opencode/`); touch when changing hook behavior, to keep parity.
- `agent-skills/`: skills (list: `ls agent-skills/`); touch to change an agent workflow.
- `agents/`: subagent definitions (`agents/critic.md`); touch to change the reviewer.
- `.claude-plugin/`: Claude Code plugin manifest and marketplace; touch when changing plugin metadata.
- `bin/`: CLI, `bin/setup.mjs`, `bin/serve.mjs`, `bin/session-audit.mjs`, `bin/curate.mjs` (curate script layer, tests in `bin/curate.test.mjs`) and their tests; touch for any behavior change.
- `docs/`: spec, ADRs, proposals, reports, overview; touch with every design change.
- `eval/`: bank benchmark (`eval/run.mjs`, `eval/questions.mjs`); touch when changing what the bank must inject.
- `hooks/`: `hooks/hooks.json`; touch to add or change a hook event.
- `protocol/`: `protocol.md` printed at SessionStart, refs read on demand via `${BANK_REF}`.

## Entry points and external dependencies

Entry points:
- `bin/bank.mjs`: command dispatch at the bottom of the file; functions per command:
  - `check`: `check()` validates budgets (`RULES_MAX` on rules only, over-budget warns (D16) and `context rules` sheds to `not loaded` lines (D18), `INDEX_MAX`, output sizes `OUT_MAX`/`OUT_WARN` per CC hook command, `OC_MAX`/`OC_WARN` for opencode `rules --global` + `index` total), frontmatter, sources, secrets; logs with missing/out-of-order headings warn; `staleRefs()` warns on knowledge refs with a line number, a missing path or an unknown commit.
  - `context`: `rulesOutput()`, `indexOutput()`, `pathsOutput()`, `mirror()`.
  - `backlog`: `backlogCmd()`, `items()` (`list|add|claim|done|release|drop|clean`).
  - `curate`: `curatePrepProject()` (`curate prep [--dry] [--all] [--project p]`); `bin/curate.mjs` (dynamic import; `curateCmd()` gets bank helpers via ctx and must not import `bin/bank.mjs`): `curate prep --units [--project p|--all] [--batch N] [--skip-session <id>]` writes run dir `bank:.cache/curate/<yyyymmdd-hhmmss>-<p>/` (`units.json` incl. `files`: content hash of every unit log, stub and noise stub; `baseline.txt`, `baseline-hash.json`, `batch-<k>.prompt.md`), no git writes; `curate validate --run <id>` checks `batch-<k>.json` per batch (a candidate's `log` is its unit's log or its stub, `line` checked against that file's line count, any other `log` fails; last line `failed: 2,5`), clears `facts/` first, and writes `facts/`, `lessons.json`, `todos.json`, `drops.json`; a `<p>/<slug>` target for another project is kept only when `knowledge/<p>/` or `work/<p>/` exists, else the candidate becomes drop `unknown-project:<p>`; `curate stage --run <id>` applies todos to backlog, exits 1 (nothing recorded) on unit problems, false receipts, an `invalidated` writer report without a companion report, or a `retarget: <scope>/<slug>` summary without a report for `knowledge/<scope>/<slug>.md`, writes `summary.txt` and `staged.json` with blob hashes of writer-report notes, never touches the git index; `curate commit --run <id>` exits 1 if a unit file or staged path changed after stage, a `declined` decision's path changed during the run (`declined rule changed: <path>; undo the edit`), or an `approved` decision's primary path was not written (created, edited or deleted; the `rules/` allow-list is gone), commits dirty `.md` under `knowledge/` and `rules/` of any project plus unit files and staged paths via `git commit --only` (skips paths missing on disk and in HEAD; literal pathspecs), runs `checkData()` (halts for run paths; holds back possible secrets outside them and warns on other check errors), stamps `curated: <run-id> <hash12>` on processed unit logs (`<run-id>` on stubs), on git failure restores unit files and unstages only paths not staged before the run, and adds `session-written <path>` and `run: <id>` to the commit body, no sync; `curate restore <commit>|--since <date> [--project p] [--apply]` brings back deleted logs (dry by default, never stages; deletions it cannot read, e.g. in a root commit, are reported as `skip` and ignored).
  - `recent`: `recent()` (`recent [--days N]`), read-only timeline of sessions across projects.
  - `search`: dynamic import of `bin/search.mjs`; `searchFull()` hybrid FTS5 BM25 + ollama embeddings (chunked by heading, best chunk per note) merged by `rrf()`; falls back to FTS only; index `bank:.cache/bank.db` (read-only cache: in-memory index for the call; corrupt or stale cache: delete + rebuild once). Result: `path<TAB>via(fts|sem|fts+sem)<TAB>strength<TAB>summary` + `  > snippet` (strength `cos=0.612` best-chunk cosine when via includes sem, `bm25=4.31` when via is fts; RRF score only in `--json`; snippet from body without frontmatter; `# no matches` when empty; no usable terms: usage on stderr, exit 0); a `# mode: ...` line first when degraded (`fts-only (embeddings unavailable: ...)` or `fts-only (OLLAMA_HOST not loopback)`, or partial index); notes with `invalid_at` are not indexed (parser shared with `context index`); non-loopback `OLLAMA_HOST` is refused. `MIN_COS` filters semantic-only hits only (noise filter, not a no-match guard). `search <terms...> [--k N] [--fts-only|--sem-only] [--json]`, `search --index` (full index, no embed budget). Exit 0 on usage error, 2 on unexpected error. Env `BANK_EMBED_MODEL`, `OLLAMA_HOST`, `BANK_EMBED_BUDGET_MS`. Knowledge walks (`search`, `mdsDeep`, `serve` `walk`) do not follow symlinked dirs, and symlinked `.md` files count only if their target is inside the bank (behaviour change in this branch; applies to `check`, `ui`, `search`).
  - `sync`: `syncBank()` snapshots dirty `work/` files (`bank: snapshot <YYYY-MM-DD>`, holding back secrets), rebases with `--autostash`, and pushes the bank.
  - `setup`: dynamic import of `bin/setup.mjs`; `--dry` previews.
  - `ui`: dynamic import of `bin/serve.mjs`.
  - `log-stub`: `logStub()`; `log-close`: `closeLogFile()` and `setClosedFrontmatter()`.
  - `context-guard`: `contextGuard()`; `git-guard`: `gitGuard()`.
- `hooks/hooks.json`: events to commands, via `${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/bin/bank.mjs`.
- `.claude-plugin/plugin.json`: plugin manifest that ships the hooks.
- `adapters/opencode/bank.js`: opencode v2 plugin.
- `bin/serve.mjs`: `GET /`, `GET /api/state`, `GET /api/file`, `DELETE /api/file`, `POST /api/restore`; non-GET needs header `x-bank: 1`.
- `bin/session-audit.mjs`: `node bin/session-audit.mjs [--since] [--until] [--project] [--session] [--forks] [--json] [--root] [--router-db]`.

External CLIs shelled out to:
- `git`: bank commits (`curate commit`, `syncBank()` snapshot), repo root and branch lookup, `syncBank()` fetch/rebase/push, `bank setup` init, `bin/serve.mjs` (`git -C <bank>`).
- `gh`: `backlog clean` lists merged PRs to release claims; `git-guard` push runs `gh pr view <branch>` to see if the PR is merged.
- `opencode`: `opencodeRecords()` runs `opencode session export` for stubs.
- `claude`: `bin/setup.mjs` plugin install; `eval/run.mjs` runs `claude -p` as the model under test.

Env vars: `MEMORY_BANK` (bank path), `BANK_FRAMEWORK` (framework path used by `hooks/hooks.json`), `BANK_TRASH` (`bank ui` trash dir), `CLAUDE_CONFIG_DIR` (set by `eval/run.mjs` to an isolated dir for the model under test).

## Boundaries and conventions

- `adapters/opencode/bank.js` talks to the bank only by spawning `node bin/bank.mjs`, never by import. The 5 s timeout applies to the `execFile` calls only; `log-stub` is spawned detached without a timeout.
- Hook commands (`log-stub`, `context-guard`, `git-guard`) read JSON from stdin; `git-guard` answers by JSON on stdout.
- Exit codes:
  - `check`: 1 on problems or a missing bank.
  - Other commands that need a bank (`backlog`, `curate`, `recent`): 2 when it is missing, and 2 on usage errors; `backlog` also 1 on runtime failure (gh failed, main checkout refused).
  - `recent`: also 1 when `recent()` throws.
  - `syncBank()`: 1 (no bank, not a repo, detached HEAD, unresolved conflict or merge in progress, snapshot commit failure, fetch/rebase/autostash conflict, untracked files block rebase, push failure); 0 with no remote, up to date, or after a sync.
  - Hook commands: 2 only when stdin is a TTY, otherwise 0 even on error (error to stderr).
  - `log-close`: always 0.
- Tests: `*.test.mjs` next to the code, `node:test`; `bin/map.test.mjs` guards this map.
- Writer report schema (frozen; `bank:.cache/curate/<run>/writer/*.json`, each file one object or an array of objects): `{slug, status, path, summary, src}`. `slug` = `<scope>/<slug>` (scope = project or `global`, as in `agent-skills/curate/writer.md`); `status` = `new|updated|invalidated|dup|already-in-bank`; `path` = `knowledge/<scope>/<slug>.md` (required for `new|updated|invalidated`, which must show a change in the bank; `dup|already-in-bank` must show none); `summary` = one line, <=12 words; `src` = non-empty array of source log file names. A file may hold an array; `invalidated` is paired with its companion report (in the same file: a non-`invalidated` report with a different path). `curate stage` rejects anything else.
- `curated: <run-id> <hash12>` frontmatter on a log (`curated: <run-id>` on a stub) marks it processed; `isCuratedText()` (`bin/frontmatter.mjs`) is true with a run id and either no hash or a hash equal to `unitHash(text).slice(0, 12)`, so a log whose body was edited after the stamp is uncurated again (`unitHash` hashes the body, frontmatter excluded: `closed:`, `session:`, `cwd:` are written at SessionEnd); `logs()`, `curatePrepProject()`, `check()` log lint, the recent listing and the nudge use it; `stubRun()` keeps it on rewrite only while the stub's signals and `user turns:`/`tool uses:` counts are unchanged (a resumed session drops it); nothing deletes logs. Run paths for a run of project `<p>`: notes from writer reports (`knowledge/<scope>/`, any existing project or `global`), `work/<p>/backlog/` items for applied todos, unit logs/stubs (`work/<p>/log/`), and the `path` of each `approved` rule decision in run-dir `decisions.json` (`{"rules":[{"path","outcome":"approved|declined|kept","src"}]}`; `path` = primary path: new rule, PROMOTE target, merge survivor, DEMOTE source; side paths commit with dirty `knowledge/` and `rules/`).
- Log files: `<yyyy-mm-dd>-<hhmm>-<slug>.md`; stubs `<yyyy-mm-dd>-<hhmm>-stub-<sid8>.md`. Backlog: `<id>.md`, `<id>.claim`.
- Workflow rules (worktrees, no npm deps, Node version) are in `CLAUDE.md`.

## Invariants and gotchas

- `bin/setup.mjs` and `bin/serve.mjs` are loaded from `bin/bank.mjs` by dynamic import without `await`; `bin/serve.mjs` imports `bin/bank.mjs` back, so a top-level await deadlocks. `bin/bank.mjs` skips its CLI when imported (`isMain`).
- `gitGuard()` denies `git checkout|switch` only on a main checkout (git dir equals common dir); worktrees are free.
- `gitGuard()`'s `Co-Authored-By: Claude` commit rule is disabled by default (env-gated via `BANK_GIT_GUARD_COAUTHOR`; replaced by Claude Code's attribution config). When enabled it matches the command text case-insensitively; a message from `-F <file>` or the editor is not seen.
- `gitGuard()` denies `git push` on a non-main branch whose PR is `MERGED` per `gh pr view`; with no `gh` or no PR it allows.
- `git-guard` checks the hook `cwd`, ignoring a preceding `cd` in the command.
- Claude Code cuts each hook command's stdout at 10,000 chars, so `cap()` truncates `context` output below `OUT_MAX`; only `context rules --global` (opencode, no per-command cap) uses `OC_MAX`. New text in rules or INDEX can hit these caps; `check()` warns before it does.

## Docs map

| Folder | Holds | Naming |
|---|---|---|
| `docs/spec/memory/` | the bank spec: protocol, curator, adapters, eval | `<topic>.md` |
| `docs/adr/` | accepted decisions | `<NNNN>-<slug>.md` |
| `docs/proposals/` | discussion outcomes with decisions and rejected options | `<date>-<slug>.md` |
| `docs/reports/` | spikes, options, critic output | loose `<date>-<topic>.<ext>` files plus topic folder `2026-10-17-backlog/`; planned layout in `docs/proposals/2026-10-19-docs-layout.md` |
| `docs/reference/` | external systems and architecture reference notes | `<topic>.md` or `<topic>.archify.md` |
| `docs/overview/` | HTML explainer pages | `NN-<topic>.html` or `<topic>.html` |
