# Episodic recall by time and file: ideas research

Goal (user, 2026-11-07): "tôi cần ý tưởng cho vấn đề này để cải thiện hiện tại" for backlog item feat-episodic-recall-by-time-and-by-file.
Three researcher reports (sonnet), verbatim.
Main-session checks: hooks/hooks.json:126-136 PostToolUse has no matcher (fires for Read); protocol/log.md:16 bars file lists in logs; claude-mem file-context.ts:72-105 ranking and :26 1500-byte floor confirmed; user quote f4c9ff85…jsonl:331 confirmed.

## Luna data, read side and hooks

ANSWER: Stubs already hold per-session file lists (`files modified:` with `t<k> L<n>`, capped `files read:`). No file index, no path normalisation and no read-side query exist yet. The cheapest build is a derived file index over stubs, plus a file-open injector. On Claude Code that is `PostToolUse` on `Read` or `PreToolUse` `additionalContext`. opencode and pi need adapter changes, because the guard cells can't express "inject on read" today.

FINDINGS:
- **Data size** - 825 files under `work/*/log/`: 551 stubs (486 in luna-bank-framework), 274 manual logs; dates 2026-10-21 to 2026-11-07 (~17 days). `find ... | wc -l`, `cut -c1-10 | sort` - observed
- **Stubs with files** - 174 of 551 have `files modified:` and 197 have `files read:`. Stub files: `grep -l` - observed
- **Distinct files** - 2169 modified-entries across 544 distinct raw paths (`grep -E ' t[0-9]+ L[0-9]+$'` then `sort -u`). 296 stubs have `started:`, so older ones lack a start time. - observed
- **Paths are absolute, not normalised** - 2169 of 2169 are absolute and 512 contain `/.worktrees/<branch>/`. Stripping that prefix leaves 515 distinct files, so only 29 paths merge (544→515). Worktrees are removed after merge, so a keyed lookup must strip `.worktrees/<branch>/` and map it to the repo root. I found no normalisation code in `stub.mjs`/`log-stub.mjs`. - observed
- **Manual logs hold no file lists** - `protocol/log.md:15` bars file lists and branch names from `Done:`. 0 of 274 logs have `files modified:`. Logs give the why (Done, Lessons); stubs give the files. - observed
- **Stub and log linkable by session id** - stubs always carry `session:`: only 4 of 551 stubs lack it, and those are probably older. 186 of 274 logs have `session:`, stamped at SessionEnd. `sessionOf()` is at `bin/entity/log.mjs:15`. Curate already pairs them by `session:` (`docs/map.md:39`). - observed
- **Stub format** - `bin/entity/stub.mjs:57-65` `renderFiles`: `files modified:` as `path t<k> L<n>`, `files read:` capped at `READ_MAX`=15, with `FILES_CAP`=4096 bytes for both sections. Middle entries are dropped into `(+k omitted)`, so the file list is lossy. The stub also holds `user:` (≤8 lines), `bank writes:`, `branch:`, `backlog:` and `started:`/`closed:`. Pointers `t<k>`/`L<n>` lead into the transcript, which is pruned at about 30 days (`docs/proposals/2026-10-31-episodic-auto-capture.md:100`). - observed
- **Read side today** - `bank recent` (`bin/feature/recent.mjs`, `log-list.mjs` `recentLines`) lists sessions by time per log, with no file filter. Stubs are not listed in it (`docs/map.md:113`). `bank recent --days N` is the only time query. - observed
- **`bank search`** - indexes only knowledge notes, in SQLite FTS5 (`bin/feature/search.mjs:98-100`, tables `notes`, `fts`, `vecs`) at `bank:.cache/bank.db`. `knowledgeFiles()` (`bin/entity/note.mjs`) decides what is indexed, and the UI search is "knowledge only" (`docs/map.md:50`). Content-hash sync (`:128-142`) could take stub files as another source. A path column is cheaper than FTS for file lookup. - observed for the facts, inferred for the cost
- **Git** - this repo's `main` log has PR numbers in the commit subjects. `git log -- F` answers what changed and which PR. It does not answer why in user words (the stub has the `user:` turn and `backlog:` intent), which session did it, reads without edits, or work that was never committed. After a worktree is gone, a stub is the only record of what an agent read. - inferred
- **Hooks, Claude Code** - `hooks/hooks.json` has `PostToolUse` → `guard run after-tool` and `PreToolUse` matcher `Bash` → git-guard, plus `PreToolUse` → `guard run before-tool` (`hooks/hooks.json:126-160`). Guard replies use `hookSpecificOutput.additionalContext` (`bin/feature/guard-reply.mjs:33`). `PreToolUse` `additionalContext` arrives with the tool result, after the call ran (`knowledge/global/claude-code-pretooluse-context-timing.md`). For a Read that costs nothing, because the history is injected beside the file contents. - observed
- **Guard cells block this** - `CELLS` (`bin/entity/guard.mjs:10`) allows `before-tool` only with `block`, and `after-tool` with `inject`. Both are in `protocol/guard.md:64-75`, so a `before-tool` inject is rejected by `bank check`. An `after-tool` inject guard with `match-tool: Read` would work on Claude Code today, since `MATCH_KEYS` has `match-path`. Whether the `PostToolUse` matcher is open or Bash-only I did not check. - observed for the cell, inferred for Read
- **Guard limits** - a guard body is capped at 2000 chars (`GUARD_BODY_MAX`) and is static text. A dynamic per-file lookup has to be a guard `check.mjs` that reads state itself, but `check.mjs` returns `{fire, detail}`, and I did not confirm that `detail` can carry computed text. Guard files may import only `node:` builtins (`protocol/guard.md:~44`). - observed for the limits
- **opencode** - `adapters/opencode/bank.js:105-135`: `tool.execute.before` → `before-tool`, `tool.execute.after` → `after-tool`, with `canonTool` giving `Read`. The doc says after-tool inject only works there for shell errors (`protocol/guard.md:56`). So file-open injection on opencode needs a new path. - observed
- **pi** - `adapters/pi/bank.ts:226-238`: `tool_result` appends text blocks to the result and maps `path` to `file_path`. This works for Read but skips failed calls (`protocol/guard.md:57`). The doc table does not mark a Read exclusion, so it is probably workable. - observed
- **Prior decisions** - capture stays dumb, no LLM in the write path (0037, proposal items 2 and 12, `:25-26,107`). No bash-command capture, because of secret leaks (`:108`). No spool, no cache as source of truth (`:23`). Topic 2 reads the `files` sections and "e.g. `bank recent --file`" is out of scope for capture (`:83`). The 4 KB cap and 15 reads are open to revision if measured costs are too high (`:114`). The tiered plan marks Topic 2 as depending on topic 1 (settled), with capture out of scope. - observed
- **claude-mem comparison** - its file-context injection is `PreToolUse` Claude Code only, with a Read gate. It ranks by-file hits by specificity (+2 if the observation modified the file, +2 if it touches ≤3 files). Its OpenCode plugin has no before hook (`knowledge/global/claude-mem.md:22,78`). - observed (from our note, not the upstream source)

IDEAS, smallest first:
1. `bank recent --file <path>`: scan stubs with `grep`, normalise the worktree prefix, list matching sessions (time, branch, backlog, user turn `t<k>`). No new store.
2. Time window by `started:`/`closed:` for "around T", and filter by `backlog:` for entity X.
3. A Claude Code `PostToolUse` Read hook running a small `bank file-history <path>` that returns about 5 lines. Cap it, and skip a file already injected this session via `ctx.state.dir`.
4. Scoring like claude-mem, with modified>read and few-files sessions first.
5. The same lookup through the opencode and pi after-tool paths, once idea 3 is proven.

UNVERIFIED:
- Whether `PostToolUse` or `PreToolUse` in `hooks.json` runs for `Read` (matcher scope), and whether `check.mjs` `detail` can carry per-call text.
- How many distinct files stubs record per project, and how often a file recurs across sessions. Needed to judge whether injection pays off.
- Whether pi and opencode stubs record files (the proposal says they were fixed, `:63`). I did not run a count per CLI.
- Commit and PR counts for `git log -- F`.

SOURCES: `/Users/than.an/workspace/luna-bank-framework/{bin/entity/stub.mjs, bin/entity/guard.mjs, bin/feature/{recent,search,guard-reply}.mjs, protocol/{log,guard}.md, hooks/hooks.json, adapters/opencode/bank.js, adapters/pi/bank.ts, docs/map.md, docs/proposals/2026-10-31-episodic-auto-capture.md}`; `/Users/than.an/bank/work/*/log/`; `/Users/than.an/bank/knowledge/global/{claude-code-pretooluse-context-timing,claude-mem}.md`; `/Users/than.an/bank/work/luna-bank-framework/docs/rework-memory-philosophy-toward-tiered-memory/2026-10-31-tiered-memory-orchestrate-prompts-plan.md`.

## Other systems: time and file recall

ANSWER: claude-mem recalls by time and by file with a SQLite side table and a per-session dedupe table. Both need a worker process and a DB. Four mechanisms carry over to Luna's constraints (markdown files, no DB, no daemon, fast hooks): a path-to-note index, the injection gate rules, per-session deduping, and date-grouped output.

FINDINGS (all claude-mem items are code-read in `/tmp/cm1107/repo/src`, a fresh clone of the repo; nothing was run)
- **By-file lookup** - `observation_files(path, observation_id)` is a side table filled at write time, and the lookup is an index seek (`services/sqlite/SessionStore.ts:359-370`, `services/sqlite/observations/get.ts:55-68`). It matches several spellings of one path: absolute, cwd-relative, `~/`, backslashed (`cli/handlers/file-context.ts:44-55`, `get.ts:26-30`). Returns newest first, capped at 100 (`get.ts:13-16`). Needs a SQLite DB, a worker and an LLM for the observations. Transfer: yes. Luna can use a generated path-to-notes index file plus the same path normalisation. Luna's notes already carry file paths, so no LLM is needed.
- **Ranking** - Fetches 40 rows, keeps the newest observation per session, then scores each: +2 if it modified the file, +2 if it touches ≤3 files, +1 if ≤8. Keeps the top 15, then displays them oldest first (`file-context.ts:72-105`, `:148-149`). Not "specificity of the file", but "narrow observation that edited the file". Transfer: yes, cheap pure function.
- **Injected text** - A header with the current time, two hint lines, then `### <day>` followed by `<id> <time> <icon> <title>` (title ≤160 chars), at most 15 rows (`file-context.ts:131-161`). Context only, no `permissionDecision`, so the user's permission prompt is kept (`:426-432`). Transfer: yes, it is plain text. No measured size for the whole injection: UNVERIFIED. The "~300 tokens" figure is a hardcoded hint string (`:157`).
- **Skip rules** - Each rule makes the hook return nothing:
  - Subagent (`:321`).
  - File under 1,500 bytes (`:26`, `:69`).
  - Project excluded (`:341`).
  - Server runtime (`:349`).
  - File mtime ≥ newest observation, meaning the file changed after the last note about it (`:134-143`).
  - Worker unreachable, within a 3 s budget (`:46`, `:121`).
  - Same (session, file) already injected at an epoch ≥ the newest one (`:410-418`).
  - Transfer: yes for all. The mtime rule is a debatable heuristic, because the file then gets no history exactly when it was edited. The 3 s budget is too slow for Luna's fast-exit hooks; Luna would read a file instead of calling a worker.
- **Dedupe gate** - Table `file_context_injections(session_id, file_path, observation_epoch)`, one upsert with `RETURNING` for an atomic claim, 7-day TTL (`file-context-dedupe.ts:29-71`). Needed because each hook is a new process. Transfer: partial. Luna can use one small file per session, or `$TMPDIR/<session>.seen` with `path<TAB>epoch` lines, with no DB.
- **Read gate (deny)** - Denies a whole-file Read only for files ≥32 KB that have history, whose language is not markdown, yaml or toml, in the main session only (`file-context.ts:36`, `:50`, `:260-282`). Measured by its eval (`tests/evals/read-gate/README.md:113-116`): a 49 KB file cost -38% on Sonnet and -30% on Opus; a 19 KB file cost -1% and 0%. Before the 32 KB floor, the 19 KB file cost Opus +20% (`:41`). Relies on tree-sitter `smart_outline`. Transfer: no. Luna is a memory bank, not a code reader. The useful point is that deny on small files costs turns, so inject only.
- **Timeline tool** - `timeline(anchor | query, depth_before=3, depth_after=3, project)` (`servers/mcp-server.ts:667-688`). An observation-id anchor takes N items before and after it in the merged list. A session or timestamp anchor takes everything tied at that epoch, then N items strictly before and after (`services/worker/TimelineService.ts:11-39`). Output is day-grouped, with a token estimate per row (`SearchManager.ts:294`). Needs the DB and the worker. Transfer: yes. Luna's logs are already time-ordered files, so the same window logic works as `bank timeline --at T --before N --after N`.
- **Progressive disclosure** - Search, then timeline, then `get_observations` (bank note `claude-mem.md:94-97`, doc). The call order is enforced because `get_observations` needs ids. No measured end-to-end saving in the code I read. The bank note's "97% reduction" is vendor output from `/api/context/preview`, not independent.
- **Graphiti/Zep** - Doc and code-read (README, `graphiti_core/nodes.py`). An `EpisodicNode` has `valid_at` (when the source was created), `created_at`, and `entity_edges`. A `MENTIONS` edge links an Episode to an Entity, and `get_by_entity_node_uuid` returns the episodes that mention an entity. Facts are invalidated, not deleted. Needs Neo4j, FalkorDB or Neptune, plus an LLM (OpenAI by default). Transfer: partial. Luna can copy the idea as frontmatter (`mentions: [entity]`, `at:`) and a generated reverse index. The graph and the LLM extraction stay out.
- **Aider repo map** - Doc. A map of files and key symbols, ranked by a graph of file dependencies, default `--map-tokens` 1k. It answers "what is in the codebase", not "what happened". Transfer: no for time or file history. It could only be a file-to-related-files hint.
- **git-ai** - Doc. Line-level AI attribution in Git Notes (agent, model, session); `git ai blame <file>` is a drop-in for `git blame`. Prompts are stored outside git. Renames are not tracked. Transfer: yes in principle. `git log --follow -- <file>` and `git blame` need no new store, and the notes live in git.
- **Agent Trace** - Doc (agent-trace.dev). A spec only, with no storage defined. A record has `files[].path`, `conversations[].url`, `ranges`, and optional `content_hash`, and ties to a VCS revision. Transfer: partial. Luna could borrow the record shape for a (file, session) link.
- **mem0** - Bank note `mem0.md:15`: a temporal signal fused with semantic, keyword and entity signals. Not source-verified here. Transfer: partial. Time is only a search signal, not a filter.

UNVERIFIED: Letta `conversation_search_date`; the Letta docs I fetched did not mention date params, and the raw source URL returned 404. Cursor, Windsurf, Cline and Codex memory: not opened. Graphiti time-range API and edge-creation code for `MENTIONS`: not read. Any measured token size of claude-mem's injected block. Whether git-ai or Agent Trace work on opencode or pi.

SOURCES: `/tmp/cm1107/repo/src/cli/handlers/file-context.ts`, `file-context-dedupe.ts`, `services/worker/TimelineService.ts`, `services/worker/SearchManager.ts`, `services/sqlite/observations/get.ts`, `services/sqlite/SessionStore.ts`, `servers/mcp-server.ts`, `tests/evals/read-gate/README.md`. Bank notes `/Users/than.an/bank/knowledge/global/claude-mem.md` and `mem0.md`. Ideas report section 8 (via `git show`). https://raw.githubusercontent.com/getzep/graphiti/main/README.md, https://raw.githubusercontent.com/getzep/graphiti/main/graphiti_core/nodes.py, https://aider.chat/docs/repomap.html, https://github.com/git-ai-project/git-ai, https://agent-trace.dev, https://docs.letta.com/guides/agents/archival-memory.

## Real demand in transcripts (14 days)

ANSWER: Direct episodic questions are rare. I found 3 clear ones in 14 days, 2 of them about `bank recent` itself, so demand is mostly implicit. Agents answer them with `bank recent`, `gh pr view`, `git log` and transcript greps. The file-history shape has the strongest signal: 207 of 830 first-reads (25%) hit a file edited in an earlier session. Time is second, served by `bank recent`. Entity has no direct evidence.

FINDINGS
- **Scope** - 310 transcripts (mtime within 14 days, 4292 user messages), across the luna-bank-framework dirs and worktrees. My dir filter also kept the curate cache and `curate-*` worktree dirs, because my `sed` patch to exclude them failed; I did not rerun. - `/tmp/ep/scan.mjs`, `/tmp/ep/calls.mjs` - observed
- **User asks (a)** - The regex matched 228 messages; 180 were hook, skill and compaction boilerplate. Of the 48 real ones, only 3 were genuine past-work asks:
  - `d3029457-47f7-4900-95d6-ed4a064712f8.jsonl:215` "các session hôm nay đã chạy analysis như session trước làm chưa" (time).
  - `a6f2c99f-3e36-4de1-9b45-dc5f3921d6ad.jsonl:37` "PR 198 làm gì" (entity = PR).
  - `f4c9ff85-d10b-401b-be2f-aac61a19d3f4.jsonl:331` "cần làm lại recent... timeline đã làm gì, xong gì, task đó là gì (intent)" (a request to improve `recent`).
  - Other hits were design or process questions that only share keywords, e.g. `8ff0c665-8886-4820-be6e-128b67f4833b.jsonl:424` "log hiện tại đc viết khi nào?". - observed
  - The user's own episodic framing sits in `f4c9ff85-d10b-401b-be2f-aac61a19d3f4.jsonl:331`. - observed
- **How agents answered (b)** - Counts over the 310 transcripts:

  | Call | Count | Approx tokens per call |
  |---|---|---|
  | `bank recent` | 111 (includes some briefs that merely mention it) | ~400 |
  | `git log` | 1862 | not measured |
  | `git log` naming a file or `--` | 1852 (my regex also matches `git log -n`/`--oneline`, so this is not "per-file") | not measured |
  | `git blame` | 21 | not measured |
  | `gh pr view` | 460 | not measured |
  | Bash commands touching `~/.claude/projects` | 658 | ~384 |
  | Reads of `bank/work/*/log/*` | 102 | ~701 |

  - Token figures are tool-result chars/4. - observed
  - Per-file `git log` and `gh pr view` far outnumber `bank recent`. - observed
  - `bank recent --days 14` output is 10068 chars, about 2.5k tokens. - `bank.mjs recent --days 14 | wc -c` - observed
  - Example: `d3029457-47f7-4900-95d6-ed4a064712f8.jsonl:222` ran `bank recent --days 1 | grep 2026-11-01` plus an `ls -t ~/.claude/projects` listing. - observed
  - Example: `a6f2c99f-3e36-4de1-9b45-dc5f3921d6ad.jsonl:48,58` ran `gh-axi pr view 198` twice. - observed
- **File history on open (d)** - Of 830 first-reads of repo files per session, 207 (25%) were of a file that an earlier session had Edit/Written. 80 of 310 sessions had at least one. 443 distinct files were edited. - `/tmp/ep/files.mjs` - observed
  - Most repeated: `docs/map.md` 11, `protocol/rule-skill.md` 8, `rules/CODING_STANDARDS.md` 6, `protocol/protocol.md` 5, `protocol/knowledge.md` 5, `agent-skills/curate/SKILL.md` 5. - observed
  - Many of these are instruction files read on purpose, so they would not need a history. - inferred
  - I did not match reads against stub `files modified:` lines with a decision attached. Only the transcript Edit/Write signal was used. - observed
- **Failures (c)** - Bank logs: 825 files, 547 in the last 14 days. 31 `CORRECTS` lines and few `Failures:`/`Lessons:` lines in that window. My keyword filter for recent/episodic/redo/stale found none about lost per-file history. - `grep` over `work/*/log` - observed
  - The one on-topic `CORRECTS` is `CORRECTS 2026-10-31-0833-session-audit-backlog.md Facts line 3` (a log wrongly called stale). That is a log-staleness error, not an episodic-recall failure. - observed
  - I did not find a documented case of an agent redoing or contradicting an earlier decision on a file. This is not proven absent: I did not manually audit sessions. - observed

UNVERIFIED
- Whether any of the 207 re-reads led to redone work or a contradicted decision.
- Tokens spent on `git log`, `git blame` and `gh pr view` answers.
- Entity-shape ("with entity X") demand beyond PR numbers.
- Whether the 25% repeat rate is higher for source files than for instruction files.
- Which of the 2327 total `Read` calls came right after a stub that listed the file.

SOURCES: `~/.claude/projects/*luna-bank-framework*` (jsonl transcripts); `/Users/than.an/bank/work/*/log/*`; `node bin/bank.mjs recent --days 2/14`; scripts `/tmp/ep/{scan,calls,files,ctx}.mjs`.
