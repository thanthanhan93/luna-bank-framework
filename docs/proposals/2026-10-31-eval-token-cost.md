# Eval token cost: tokens per retrieval and useful/total ratio beside recall

Status: Accepted; implemented in this PR; spec section docs/spec/memory/eval.md "Token cost" written.
Date: 2026-10-31.
Source: backlog item "eval reports token cost per retrieval and useful/total ratio beside recall"; debate record below.
Related: ADR 0032 (RULES budget, session-start ~5-6k tokens), ADR 0037:9 (rules priced by load cost).

## Problem
The eval measures recall only; it records no token cost.
- `eval/run.mjs` (the live runner) spawns `claude -p --output-format stream-json` and keeps only text and tool calls; usage and cost are discarded.
- `eval/search.mjs` (`score`) scores recall@k with no output size.
- No code in the repo estimates tokens; today's session-start size (~25.4k bytes, ~6.3k tokens at chars/4; superseded by the measured baseline in eval/README.md) is not recorded anywhere.
- Topic 3 (cost-visible tiered retrieval) needs a baseline to show its gain: session-start tokens, per-question retrieval tokens, useful/total ratio, and the cost of one INDEX row, one search hit, one full note.

Out of scope: changing retrieval itself.

## Decision
Add `eval/tokens.mjs` as the one owner of token estimation and usefulness, a static cost CLI, live per-case cost columns, and `tok/q` plus `useful%` in the search eval.
Record the baseline in `eval/README.md`.
The backlog Todo wording "in the proposal" is satisfied by this pointer: the numbers live in `eval/README.md`, not here.

### Metrics
| name | definition | measured where |
|---|---|---|
| `est` | `ceil(chars/4)`; no tokenizer | `tokens.mjs`, everywhere below |
| surface bytes / `est` | per start surface: glossary, protocol, rules, index, `rules/global/*.md` | static CLI |
| `tok/q` | `est` of `formatPlain({status, hits})` per query | `eval/search.mjs` |
| `tok_in`, `tok_out`, `usd`, `turns` | from the stream-json `result` event `usage` and `total_cost_usd` | `eval/run.mjs` live |
| `ret_tok` | `est` of retrieval tool results: INDEX + knowledge reads and searches | `eval/run.mjs` live |
| `useful%` | useful retrieval tokens / `ret_tok` | live and search eval |
| `reached` | 1 if any gold file was Read/cat or named in a search hit/rg line, else 0 | live, `usefulOf` |

`usd` excludes haiku judge spend; stated in the README.

### "Useful" rule
- Gold = list of fixture note paths per case; cases without gold report cost only (`n/a`).
- A unit is useful if it is a Read or whole `cat`/`head` of a gold file, a search hit block or rg/grep line naming a gold path, or the gold note's INDEX row.
- A repeat read of the same file counts as total only.
- Gold matches by bank-relative suffix: tool-call paths are absolute under the mkdtemp bank (the temp bank dir made in `eval/run.mjs`), gold keys are `knowledge/<proj>/<file>`.
- Ratio denominator = INDEX + knowledge retrieval tokens only.
  Protocol, glossary, rules and global rules are fixed start overhead: own columns, outside the ratio.
  Reason: ADR 0037:9 prices rules separately; folding them into the ratio would hide any tiered gain.
- Gold is derived in the `rec`/`stale` helpers and set by hand on entity-1, docs-lookup-1, temporal-1, temporal-2.
  Temporal gold is both notes (old and new), because the new note also holds the old value (the temporal case definitions in `eval/questions.mjs`).
- Notes filtered from the INDEX (`invalid_at`, entity-1) have INDEX usefulness 0; documented.
- Dry run asserts every gold path is a key of the case fixture.

### Files and interfaces
- `eval/tokens.mjs` (+ `eval/tokens.test.mjs`) exports:
  - `est(text)`.
  - `resultUsage(resultEvent)`: the one owner of the result-event usage fields (tokens in with cache, tokens out, cost, turns, duration, error flag); `curate-roles` and `curate-pilot` import it, no third copy. `costOf` maps it to the public keys `tok_in`, `tok_out`, `usd`, `turns`.
  - `pairResults(events)`: pairs `tool_use` to `tool_result` by id; counts `unmatched`. Test fixture is a real captured `claude -p` stream-json.
  - `usefulOf({ pairs, index }, gold)`: implements the rule above and `reached`.
- Static CLI (`eval/tokens.mjs` main, or `eval/cost.mjs` if it grows), `--bank <path>` (default real bank), `--project <name>` (default current git project):
  - spawns `bin/bank.mjs context <sub>` with cwd = a temp git repo named `<project>` (as the per-case repo setup in `eval/run.mjs`) and `MEMORY_BANK=<bank>`; no new flag on `context`.
  - Claude Code start = glossary + protocol + rules + index + `rules/global/*.md` (symlink load, `adapters.md:28`).
  - opencode/pi start = glossary, protocol, `rules --global`, index (only `rules` takes `--global`: `adapters/opencode/bank.js:33`, `adapters/pi/bank.ts:76-77`).
  - Also prints INDEX row average, `bank search` output size, bank commit sha, project.
  - Claim and recent-log lines in `rules` output stay in the number.
- `eval/run.mjs`:
  - captures `usage` and `total_cost_usd` per case, pairs tool results, computes `tok_in`, `tok_out`, `usd`, `turns`, `ret_tok`, `useful%`, `reached`; adds a `cost` object to the result JSON and columns to the console table.
  - the eval hook adds `context glossary` so live start matches `hooks/hooks.json:9-21` (superseded by `sessionStartHooks`, see Added during implementation).
- `eval/search.mjs`:
  - runner shape `{paths, hits, status}`; `status` comes from `searchFull`, so sizing includes the `# mode:` line (`bin/search.mjs:292-293`).
  - `evaluate` scores `paths` (`score()` unchanged) and sizes `formatPlain({status, hits})`.
  - search runner calls `searchFull`; `rg` baseline runner returns `{paths, hits: null, status: null}`, so tok and useful% print `n/a`.
  - empty-`expected` queries count all hits as non-useful.
- Tests: update `bin/search-eval.test.mjs` for the new runner shape; add one `evaluate` test with a hits-returning fake; `eval/tokens.test.mjs` for the four exports; a dry-run gold-key assertion.
- `CLAUDE.md:31` test command adds `eval/`: `node --test --test-reporter=dot bin/ adapters/ tools/ eval/`.

## Baseline recording plan
`eval/README.md` gets a section "Token baseline 2026-10-31":
1. Static CLI numbers on the real bank, with project and bank sha, for Claude Code and opencode/pi surfaces; INDEX row average; `bank search` size.
2. Search eval `tok/q` and `useful%` on the real bank. The dry run has no token numbers, so no dry mean is recorded; README states this.
3. One live run after dry and cost check: `--only <gold case ids> --repeat 1` (`--only` matches ids, not groups; `eval/select.mjs:2-3`); est 2-3 USD, hard stop at 10 USD.
4. One `--no-bank` calibration pair for the chars/4 error: fixed prompt, `--max-turns 1` (or first assistant event usage), bank vs `--no-bank`; aggregated result `usage` is not used for calibration. If it cannot be made clean, the README states the chars/4 error as unmeasured.
5. States that adding glossary to the eval hook makes the new live pass rate not comparable to "Baseline 2026-10-24" (`eval/README.md:17`).
6. States the fixture-optimism caveat (see Risks).

Baseline numbers live in `eval/README.md` "Token baseline 2026-10-31".

## Added during implementation
- `eval/repo.mjs`: owner of the temp repo, `BANK_MJS`, `PROTOCOL_DIR`, `sessionStartHooks`, `sh`, `flagOf`.
- `eval/run.mjs --out DIR`: results directory.
- `eval/cost.mjs --query` and `--json` flags.
- `usd total` line in the live run output.
- `eval/tokens.mjs` also exports `fmtCost` (console cost line), `parseIndex` (INDEX text to entries), `parseSearchHits` (`bank search` plain output to hits), `usefulOfHits` (one unit per search hit), `size` and `meanSize` (bytes and `est` of one text or the mean of many), and `hitCost` (tok and useful_tok of one search result, used by `eval/search.mjs`).
- `eval/curate-pilot/run.mjs` and `eval/curate-roles/run.mjs` adopt `flagFrom` (from `eval/repo.mjs`) and `resultUsage` instead of private copies.
- `resultUsage` in `eval/tokens.mjs`: shared usage parser (replaces the planned `usageOf` over `parseStream`).
- The eval hook is `sessionStartHooks()` (all of `hooks/hooks.json` SessionStart, glossary included), and the dry run builds its "session sees" text from it and asserts the glossary is present.
- The baseline `bank search` numbers are measured in `--fts-only` mode, not hybrid.
- Boy Scout fixes: `GIT_MS` in `bin/paths.mjs` shared with `bin/guards.mjs` (a slow git no longer fails the guard open); adapter spawn timeouts (`adapters/opencode/bank.js`, `adapters/pi/bank.ts`) raised from 5 s to 15 s to cover `GIT_MS` plus node startup; timing tests de-flaked.

## Rejected
- Real tokenizer: no npm deps; chars/4 is what claude-mem uses; error is calibrated once.
- LLM judge for usefulness: cost, noise; path match on gold is checkable.
- Counting "cited in the answer" as useful: measures the answer, not whether retrieval reached the note.
- claude-mem savings math (discovery - read): needs an observer LLM token count; this bank has none. Its 10x/97%/55x figures are unmeasured claims.
- `--max-usd`: the cost recipe already says dry first, stop above 10 USD; no flag needed now.
- Usage unification of `curate-roles` and `curate-pilot` runners: only the parser is shared; runners stay separate.
- `ref_tok` (protocol-file reads in tokens): rules and protocol stay fixed overhead outside the ratio.
- Rule-body usefulness: needs per-rule gold; no case asks for it.
- opencode/pi live runners: static surfaces cover their start cost.
- Tier table beyond INDEX row, search hit and full note numbers: topic 3 builds it.

## Debate record
4 rounds, 2 critics (sonnet, opus); round 4: sonnet "NO MORE ARGUMENTS", opus APPROVE with one low (applied: `status` in the runner shape).
Objections that shaped the design:
- Fixed start overhead kept out of the ratio, in its own columns (strongest).
- Temporal gold is both notes, not the current note only.
- Search runner returns hit objects so `formatPlain` can size real output; `status` added so the `# mode:` line counts.
- Static CLI spawns `context` in a temp repo instead of adding a `--project` flag to `context`.
- `usefulOf` matches by bank-relative suffix; calibration uses a one-turn run.

## Risks
- **Fixture optimism:** fixtures hold 1-3 notes, so live `useful%` is high; real-scale signal comes from the static and search numbers on the real bank.
- **chars/4 error:** estimate may differ from real tokens by a margin; calibrated once by the `--no-bank` pair, or stated unmeasured.
- **Hook change:** glossary in the eval hook shifts live results; baseline is re-recorded, not compared.
