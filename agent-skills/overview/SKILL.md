---
name: overview
description: Write or rewrite a project's pointer overview note in the memory bank (knowledge/<project>/overview.md). Run only on /overview.
argument-hint: "[project] Docs, links, or relations to include"
disable-model-invocation: true
---

Target `<project>` = first argument (bank project name, the checkout folder name), defaulting to the current repo's project.
`/overview` writes the bank note about what lies outside the repo; `/map` writes `docs/map.md` in the repo about its code.
Legacy overviews are converted one at a time, by `/overview`, when the user works in that project; never in batch.
`bank` below means `node "${BANK_FRAMEWORK:-$HOME/workspace/luna-bank-framework}/bin/bank.mjs"`.

First Read the `knowledge.md` path the Memory bank protocol names; follow its Overview note template and rules.

1. **Input.** Take what the user gives first: docs, links, or a relation "A relates to B".
2. **Read.** Read the existing `knowledge/<project>/overview.md`, repo `README` / `AGENTS.md` / `CLAUDE.md` / `docs/map.md`, repo `docs/`, and bank `work/<project>/docs/`.
   No local checkout: read the remote with `gh` or ask the user (bank folder uses the repo name; Aliases states no local checkout).
3. **Relations.** For a relation A-B: read B's overview, run `bank search B`, and `rg` A's checkout for where A uses B; still unclear: ask the user.
   Write `Related` in both A and B (rule in `knowledge.md` Overview note, including B with no overview).
4. **Draft and gaps.** Draft per the template (`source` = files/URLs actually read; omit empty headings, never write `none`; repo with `docs/map.md` gets `-> docs/map.md` in Entry points; object family = one pattern line).
   Mark gaps; ask the user about each gap one question at a time (external docs, Related, aliases); explore where the user points.
5. **Split.** Split every non-pointer line out of Purpose and sections: for an explaining fact still true and not found in the current repo with one search, run `bank search` for it first, then update the matching note or write a new one in `knowledge/<project>/<slug>.md`; drop task state and lines duplicating `docs/map.md`.
   Splitting happens only in `/overview`, never in a session or `/curate`.
6. **Approve, write, log.** Show the diff of `overview.md` (and B's) plus the split list (`to note <path>` / `dropped: <why>`) for approval; write only after approval.
   Then update the session log per `/log`, ending the `Done:` line with `(bank: knowledge/<project>/overview.md)` (plus any split or related paths).
   Never run `git` in the bank.
