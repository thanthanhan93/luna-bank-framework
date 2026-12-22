---
name: audit-knowledge
description: "The user asks to audit or review the bank's knowledge notes, their quality, or how well search and the INDEX retrieve them. Use to answer the write and read questions over two adjacent time windows, with where to get each answer's data."
---
## Goal

Tell the owner whether knowledge notes are worth keeping (write side) and whether agents find and use them when they need them (read side), and what to improve on each side.

## Windows

- Answer every question for two adjacent time windows of equal length (by note `created:` date for write questions, by session date for read questions) and report the change between them: a figure without its previous window is not a finding.
- Take the previous audit's figures as the earlier window only when its method matches (same grader prompt, same metric script); otherwise measure both windows now.

## Write questions

1. **Knowledge test.** Does each live note pass the knowledge test in `prompts/protocol/knowledge.md`?
   Data: live notes are knowledge notes without `invalid_at:`; an LLM grader reads each note against the test text.
2. **Still true.** Is each note's fact still true today?
   Data: re-check the note's `source:` (open the file at the cited path, rerun the command, open the URL); unverifiable is its own bucket, not true.
3. **Duplicate.** Does a note repeat another note, a rule, a learned skill or a framework skill?
   Data: `bank search` with the note's summary terms, plus `rg` over rules and learned skills.
4. **Summary.** Does the `summary:` line let an agent pick the note from the INDEX or a search hit?
   Data: the INDEX rows `indexOutput` builds for the project's checkout (sessions no longer show it: `bank context status` lists `index` off and `bank context index` prints nothing; `scripts/run-queries.mjs` calls the generator directly) and the summary line alone, judged against the note body.
5. **Scope and home.** Is the note in the right scope, and is a note its right home per Where behaviour facts live in `prompts/protocol/knowledge.md`?
   Data: `prompts/protocol/knowledge.md` Where behaviour facts live plus `bank search <p> docs` (owner decisions and any project overview `## Docs`) say whether the repo takes docs PRs; a repo that takes none keeps its facts in bank `docs/<p>/`, not in notes.
6. **Leak.** Why did failing notes get in, and does the write path still let them in?
   Data: fail rate by `created:` date; `git log` of `prompts/protocol/knowledge.md` and of the curate writer prompt (removed by LBF-336; `git log` on the deleted path still resolves its history) for when a clause landed; curate-written notes cite a curate run in the bank's git log, the rest came from a session; curate skips and their reasons are in the curate decision ledger.

## Read questions

7. **Ranking.** Does `bank search` rank the right (gold) note first for real queries, per mode?
   Data: real queries from transcripts (`scripts/extract-searches.mjs`, filtered and spread by week with `scripts/sample-searches.mjs`); candidate gold notes per query from `scripts/pool.mjs`; ranks per mode (hybrid, `--fts-only`, `--sem-only`) from `scripts/run-queries.mjs`; recall@1, recall@5, MRR and precision@5 from `scripts/metrics.mjs`; split by query language.
   The judged query file `queries.tsv` that `pool.mjs` and `run-queries.mjs` read has the header `query, kind, source, gold, extra, summary_ok, why` (tab-separated): `kind` is `search` (a real search), `missed` (a Read with no search before it), `vi-user` (a Vietnamese user turn) or `exclude` (not a knowledge need); `source` is `<transcript>.jsonl:<line>`; `gold` and `extra` list note paths under `knowledge/` separated by `;`, `-` for none, `INVALID:<path>` for an invalidated gold note, `<scope>/*` for any note of a scope; `summary_ok` is `y` or `n`.
8. **Search when needed.** Do agents search before they read a note, or do they reach it another way?
   Data: `scripts/find-missed.mjs` lists main-session Reads of a live note with no `bank search` earlier in the session, with the user turn before it.
9. **INDEX alone.** Does the INDEX shown at session start list the gold note as its own row?
   Data: the `index_row` column of `scripts/run-queries.mjs`; a scope folded into one line hides its notes.
10. **Miss side.** For each miss, is the cause on the write side (no note, a bad summary, an invalidated or wrong note) or the search side (the note exists and is good but ranks low)?
    Data: the misses of question 7 and 9, each judged against the gold note.
11. **Reads.** Which notes are read, and how often?
    Data: Read tool calls on knowledge note paths in transcripts (main sessions and subagents counted apart), and the `files read:` lines of stubs where they exist.
12. **Help.** Does a note help when read?
    Data: the note plus the transcript slice right after its Read, graded used, ignored, misled or irrelevant.

## Output

- Write the audit (`-audit`) and its bank-private data files to the bank work doc folder of the session or backlog item (private transcript data stays out of repo `docs/`).
- Name each figure's script or grader prompt and its input file next to the figure.
