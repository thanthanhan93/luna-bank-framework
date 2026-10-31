# Proposal: cost-visible retrieval tiers and a leaner session start

- **Status:** accepted; spec edits done
- **Date:** 2026-10-31
- **Goal (user's words):** "Every retrieval tier (index row, chunk, full note, transcript) shows its ~token cost so the agent chooses what to read, and session start injects only what pays for itself."
- **Scope of this proposal:** cost visibility on every tier, plus removal of the resume duplicates (glossary, protocol, index).
- **Follow-up, not in this proposal:** whether each startup part (glossary, protocol, rules, index) is used enough to pay for itself; measured by eval (see Follow-ups).
- **Out of scope:** new storage, capture.
- **Source:** measurements of this repo at `f6f9f42`; precedent `knowledge/global/claude-mem.md` (:93, :94, :97).
- **Amends:** [ADR 0032](../adr/0032-memory-bank.md) INDEX contract (see Contract changes).

## Problem

The agent reads four tiers (index row, search hit, full note, session log) and sees the token cost of none.
It cannot trade a 5.6k-token note against a short one, so it either reads whole notes or skips useful ones.
Session start injects about 6440 tokens (chars/4: glossary ~1425, protocol ~1880, rules ~1353, index ~1784) on every `startup|resume|clear|compact` (`hooks/hooks.json:5`).
A resumed conversation already holds the earlier injection.
Re-injecting glossary, protocol and index adds about 5.1k duplicate tokens (1425 + 1880 + 1784).
claude-mem also skips injection on resume/continue, but "to preserve prompt cache" (`claude-mem.md:93`).
This proposal makes no cache claim; it claims only the duplicate-token saving (~5.1k tokens per resume), and its reason differs.
Rules are different: `context rules` also carries the claimed backlog item, the curate nudge and the recent line (`bin/context.mjs:35-53`), which are session state, so it stays on resume.

## Recommendation

Show one cost tag, `~Nt`, on every tier, computed in one module, inside the existing 80-char row budget.
On Claude Code, stop re-injecting glossary, protocol and index on `resume`; keep `context rules` on resume.
Nothing else changes: no new tool, storage, ranking or truncation.

## Tiers

The agent's choice at every tier is "read this or not"; a chunk is never fetched alone, so the chunk tier carries no tag of its own.

| tier | what the agent sees | cost shown | how fetched |
|---|---|---|---|
| index row | `- <name>: <summary> ~Nt` at session start | `~Nt` = whole note | `bank search <terms>` or Read `knowledge/<scope>/<name>.md` |
| search hit (chunk) | `path<TAB>via<TAB>strength<TAB>summary<TAB>~Nt` | `~Nt` = the full note the hit points to | Read the path |
| full note | the file | the `~Nt` already shown at index row and hit | Read |
| session log | `bank recent` entry line gets `~Nt` of the log file | `~Nt` = whole log | Read `work/<project>/log/<file>` |
| transcript (stub) | `bank recent` aggregate stub line gets `~Nt` of the newest stub's raw transcript | `~Nt` = whole raw transcript of the newest stub | Read the `transcript:` path in the stub |

- **Chunks are not a fetchable tier.** The snippet under a hit is a 140-char `oneLine` (`bin/search.mjs:76-85`) the agent has already read when it sees the hit.
The decision it faces is hit -> full note, so the tag on a hit is the full note's cost.
A snippet tag would be noise; fetch-by-chunk stays rejected.
- **Transcript tier.** `bank recent` prints one aggregate line per project, `stubs (pointer): N, newest <path>` (`bin/recent.mjs:51`, pinned by `bin/recent.test.mjs:28,45`).
The line stays one line; no per-stub lines.
It appends `~Nt` of the newest stub's raw transcript: read that stub's `transcript:` field (written by `bin/stub.mjs:164` from the source pointer), `statSync` the file, show `ceil(size/4)`.
No second parser: `logState` already parses that field (`bin/logs.mjs:67`: expands `~`, skips `?` and `opencode ` pointers).
That parse is extracted into a small helper `stubTranscript(raw)` in `bin/logs.mjs` (returns the path or null), called by `logState` and by `recent`.
No new storage: only the stub file is read; the transcript is stat'ed, not read or copied.
A missing file gets no tag.
Claude Code and pi stubs point to a file (`bin/stub-claude.mjs:54`, `bin/stub-pi.mjs:45`), so they get the tag.
opencode stubs point to `opencode session export <id>` (`bin/stub-opencode.mjs:37`), not a file, so they get no tag (stated gap).
Logs under `work/<project>/log/` are tagged the same way.
- **Collapsed INDEX rows** (over `INDEX_MAX`, `bin/context.mjs:87`): the per-scope line carries the summed `~Nt` of its scope's notes, so the goal check regex covers it.
- **`recentLine`** at session start (cap `RECENT_MAX=400`) carries no tag; only `bank recent` does.

## Cost display format

- Exact string: `~` + integer + `t`, for example `~487t`.
- Computation: `ceil(bytes / 4)` where bytes is the UTF-8 byte length of the file (note, log, transcript).
- Owner: one new leaf module `bin/tokens.mjs` exporting `tokenCost(bytes)`, `tokenTag(tokens)` and `costTag(bytes)`.
- Importers: `bin/context.mjs` (index rows), `bin/search.mjs` (`formatPlain`, JSON hit field `tokens`; uses `tokenCost` and `tokenTag`), `bin/recent.mjs` (`bank recent`), `tools/token-count.mjs` (`tokenCost`).
- Layering: leaf, imports nothing, nothing imports upward; no private copy of the divisor anywhere.
- Never stored in frontmatter: a stored copy goes stale and would be a second owner.
- Index byte source: `statSync(file).size` per note, because `load()` (`bin/paths.mjs:42`) returns no size.
This is one stat per note on the session-start path (82 notes).
- Search byte source: size of the note file resolved against the bank, added to each hit in `searchFull` so `formatPlain` stays pure.
- **Width: the tag is inside the 80-char budget.** Row = `- name: summary ~Nt`; the summary is clipped so the whole row stays <= 80 chars (`clip` in `bin/paths.mjs:44`, width `INDEX_W` `bin/paths.mjs:9`).
The clip runs on the `- name: summary` part to `80 - len(" ~Nt")`, then the tag is appended.
- Why inside: ADR 0032's "at most 80 chars" contract stays valid unchanged for rows, `bin/context.test.mjs:104,:111` (`every l.length <= 80`) stay valid, and no growth of output pressure at opencode (`OC_MAX`, `bin/context.mjs:11,57`).
- Collapse parser: the tag is at line end, so `x.slice(2).split(':')[0]` (`bin/context.mjs:87`) and the 4-column search parsers keep working.
The collapsed line is `- knowledge/<scope>: N notes (<names>) ~Nt`; names are clipped to leave room for the tag.

## Injection policy

| event | glossary, protocol, index | rules | reason |
|---|---|---|---|
| `startup` | injected | injected | empty context |
| `clear` | injected | injected | context wiped |
| `compact` | injected | injected | summary may drop the earlier injection; keep |
| `resume` | not injected | injected | transcript already holds glossary, protocol, index; rules carry the claimed backlog item, curate nudge and recent line (`bin/context.mjs:35-53`) |

- The `fork` SessionStart matcher stays uninjected today and after this change (out of scope).
- Claude Code only. `hooks/hooks.json` `SessionStart` gets two entries:
  1. matcher `startup|clear|compact`: `context glossary`, `context protocol`, `context index`.
  2. matcher `startup|resume|clear|compact`: `context rules` (unchanged matcher).
- Saving: about 5.1k duplicate tokens per resume; this is the only saving claimed, no prompt-cache claim.
- opencode and pi inject into the system prompt on each run, not into the conversation, so there is no duplicate to remove and no change (`adapters/opencode/bank.js:29-56`, `adapters/pi/bank.ts:63-83`).
Tags flow in from `bin/context.mjs`.
- Index rows: size unchanged (row <= 80 chars); the cost is a shorter summary, about 6-7 chars cut on almost every row (81 of 82 live rows are already 74+ chars).

## Contract changes

- ADR 0032 l.15 (Decision, INDEX line): "at most 120 lines of at most 80 chars" stays; add "each row ends with a `~Nt` cost tag inside the 80 chars".
"Session-start context is about 5-6k tokens" gains "on startup, clear and compact; resume injects only rules".
Status gains "amended by 2026-10-31-cost-visible-retrieval".
- `docs/spec/memory/README.md`: Session start l.124 (resume exception), INDEX item l.128 (row format with tag), Retrieval section (l.175-179) gains the plain-output format: new text, since the spec has no search columns today (only `docs/proposals/2026-10-21-bank-search.md:33` documents them); `bank recent` tags (log and transcript).
- `docs/spec/memory/adapters.md` Claude Code l.29-33: two `SessionStart` entries with the matchers above; opencode and pi unchanged.
- `bin/cmd/search.mjs:7` usage string: "plain columns: path, via, cos=|bm25=, summary" gains the tag column; `bin/bank-cli.test.mjs:9` `EXPECTED_USAGE` updated to match.
- `docs/map.md`: add `bin/tokens.mjs` as a leaf owner.
- `bin/check.mjs` unchanged (summary length is not enforced there).
- Curate consumers see tagged rows: `bin/curate-inputs.mjs:61` writes `index.txt`, which `agent-skills/curate/agents/curate-writer.md:16` and `curate-drafter.md:17` read.
Intended; the tests at `bin/curate-inputs.test.mjs:57-58` still pass.
- Docs to update: `docs/map.md:28`, `:108`, `:112`; `README.md:38`; `docs/overview/specs/02-session-lifecycle.json:116`.

## Measurement

The baseline task (eval-measures-token-cost-per-retrieval) has no commits, so this proposal measures with a branch script.

- **Snapshot bank.** `cp -R ~/bank "$(mktemp -d)/bank"`, then `MEMORY_BANK=<copy>` for both runs, so main and branch read identical data and the live bank is never touched.
- Script `tools/token-count.mjs` (committed in the repo under `tools/`) takes `--framework <checkout>` (default: its own checkout) naming the `bin/bank.mjs` it spawns, once for main and once for the branch.
It runs `context glossary|protocol|rules|index` and `bank search "<fixed query>"` against `$MEMORY_BANK`, measures bytes from command stdout only, and prints `tokenCost(bytes)` per output (`glossary`, `protocol`, `rules`, `index`, `search`), the per-event sums (`startup|clear|compact`, `resume`), `resume-events`, `resume-rule` and, with `--before-resume`, `resume-saving`.
It imports the divisor from `bin/tokens.mjs` on the branch (single owner); main needs no copy of it.
- Search runs in FTS mode so the result does not depend on ollama.
- Before: run on `main`.
- After: run on the branch.
- Both tables go in the PR.
- Per event: startup/clear/compact total = sum of four; resume after = rules only; resume before = all four (~6440).
- Resume weight: the script counts inferred resume events from the bank logs (session logs and stubs) over `--days`.
- Saving = `events * (before-resume - resume)`, where `--before-resume <tokens>` is the pre-change resume cost (~6440) and `resume` is the measured rules-only cost.
- Logs do not store a resume marker today, so the script prints the rule it uses to infer a resume (`resume-rule`) and the count is a lower bound.
- Expected, to be confirmed by the script: index tokens ~unchanged at 82 rows (rows still <= 80 chars); resume 6440 to ~1353; search output grows by ~2 tokens per hit.
- Tests (see Rollout): every tag equals `ceil(bytes/4)`, matcher, collapsed-row regex.
- Goal check (cost visible): every index row, including collapsed per-scope lines, matches `/ ~\d+t$/`; every search hit has the tab column; `bank recent` log entries and the aggregate stub line carry a tag (except opencode stubs, no file).

## Rollout

`hooks/hooks.json` reaches Claude Code through the plugin, so merging to `main` does not make it live (`bin/*.mjs` is live on merge via `$BANK_FRAMEWORK`; README.md:41).

1. Merge the PR to `main`.
2. Refresh the marketplace copy: `claude plugin marketplace update luna-bank`.
3. Update the plugin: `claude plugin update luna-bank@luna-bank` (subcommand `update <plugin>` exists in `claude plugin --help`; restart required to apply).
4. Restart Claude Code; hooks load at session start.
5. Verify: `claude plugin list | grep luna-bank`; start, then resume a session and check that glossary, protocol and index are absent and rules present.

Tests to add:

- `bin/tokens.test.mjs`: `costTag(n)` equals `~${Math.ceil(n/4)}t`; every tag in index, search and recent output equals `ceil(bytes/4)` of its file.
- `bin/sync-commit.test.mjs:229-236` (SessionStart hook test) rewritten for two entries: entry 0 matcher `startup|clear|compact` with glossary, protocol, index; entry 1 matcher includes `resume` with rules only.
- `bin/bank-cli.test.mjs:9`: `EXPECTED_USAGE` with the new plain-columns text.
- `bin/recent.test.mjs:28,45`: the aggregate line still matches; add the `~Nt` tag assertion.
- `bin/context.test.mjs`: collapsed rows match `/ ~\d+t$/` and carry the scope's summed tag; `:104,:111` width assertions still pass.

## Follow-ups

- **Startup injection usage check** (backlog item to add): measure by eval whether each startup part (glossary, protocol, rules, index) is used enough to pay for itself.
  Not rejected; decided after this proposal's cost tags exist.

## Rejected options

- **MCP tools with progressive disclosure (claude-mem style):** new tool surface and storage; the note's own tool counts (9 to 4 vs ~30 at :26) are unreconciled; out of scope.
- **Exact tokenizer:** needs an npm dependency, forbidden in this repo; the tag is a consistent estimate, not a billing number.
- **Tag only on large notes:** an absent tag becomes ambiguous (small or unknown); uniform tag is simpler.
- **Cost in frontmatter:** stale copy, second owner of the divisor.
- **Fetch-by-chunk command, or a snippet tag:** chunks are not a fetchable tier; the choice is hit -> full note, so the hit's tag is the full note's cost.
- **Tag appended after the 80-char clip:** breaks the ADR 0032 80-char contract and `bin/context.test.mjs:104,:111`, and adds output pressure at opencode.
- **Skip all four injections on resume:** `context rules` carries the claimed backlog item, curate nudge and recent line; losing them on resume is the worse failure.
- **Skip injection on compact too:** compaction may drop the earlier injection; losing rules there is the worse failure.
- **Reinforcement ranking of the injected set:** not evidenced in the claude-mem note; no data here to justify it.
- **Cutting glossary or protocol size in this proposal:** goal here is visibility and non-duplicate injection; whether each part earns its cost is the follow-up.

## Risks

- **Resume assumption:** the skip relies on the resumed transcript holding the earlier injection of glossary, protocol and index; verify on a real `claude --resume` before merging (live smoke).
- **Estimate error:** bytes/4 overcounts non-English and non-ASCII text (VI queries or notes); the tag is relative guidance only.
- **Parser breakage:** search plain output gains a trailing column; the parser tests `bin/search.test.mjs:149` and `:235` split on tab and read indices 1-3, so the trailing column keeps them passing; check any adapter that parses it.
- **Summary clip:** about 6-7 summary chars are cut on almost every row (81 of 82 live rows are already 74+ chars); a summary whose key words sit at the end is cut sooner.
- **Resume skips refresh:** skipping glossary, protocol and index on resume leaves them as of the original start.
  A framework update or `/curate` in between is not seen until the next start, clear or compact.
  Accepted.
- **Hook rollout:** the matcher change goes live only through the plugin refresh in Rollout; until then resume still re-injects.
- **Resume count inference:** logs hold no resume marker, so the saving weight is an estimate.
- **Hook order:** the split puts `context index` before `context rules` in file order on Claude Code; the agent reads all of it, so the order carries no meaning.
Claude Code runs matching hooks in parallel with no order guarantee today either, so nothing changes.
- **Recent output cap:** `bank recent` output hits the existing 10,000-char `OUT_MAX` cap.
On a large bank some trailing lines (including the stub aggregate) can be cut.
Cost tags add about 7 chars per entry.
Accepted, no cap change.
