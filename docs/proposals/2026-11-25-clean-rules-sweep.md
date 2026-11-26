# clean-rules sweep — findings

Sweep of all bank rules (`~/bank/rules/`, 41 files, 6 scopes) and learned skills (`~/bank/skills/`, 69 files, 7 scopes), 2026-11-25.
Tests applied: `protocol/rule-skill.md` (body, Description, File boundaries), `protocol/protocol.md` Rules conditions, `protocol/guard.md`.
Goal is quality findings, not a char count under the warn (per clean-rules skill); `bank check` warnings only order the findings.

Summary: 24 findings — 2 duplicate, 1 fold, 4 placement, 6 turn-into-a-check, 11 compress (mostly `summary:` > 80 chars), 1 description. Zero conflict / wrong witness (the one suspect witness, `audit-findings-read-the-site` → `bin/infra/git.mjs:8`, was opened and holds). Heavy findings spot-checked by the main session against the files. Chars saved are estimates.

## Batch 1 — uncontroversial (delete / merge / reword, no owner choice)

| # | file:line | type | finding | recommendation |
|---|---|---|---|---|
| 1 | skills/global/respond-to-work-failures/SKILL.md:13 | duplicate | Line "When the request is to build or design, judge options by goal fit" = rules/global/present-decisions.md:10 (same trigger + outcome). | Delete the line from the skill; the rule owns it. ~75 chars. |
| 2 | skills/luna-bank-framework/brief-prompt-pr-verification/ | fold | One-line skill, same trigger + outcome as dispatch-lead-in-own-session.md:12 (which already says "add the matching-surface gate to the brief … pointer probes or the verify-prompt-prs skill"). | Fold the completion-criteria wording into dispatch-lead-in-own-session, remove the bank copy by a PR. ~150 description chars off the over-budget lbf total. |
| 3 | rules/global/write-readable-commands.md:6,12 | compress | Bullet 5 restates the top line's multi-line order for queries. | Merge "one clause per line" into the top line, drop bullet 5. ~90 chars. |
| 4 | rules/global/humanize-replies-to-user.md:7 | compress | `# Humanize replies…` is a topic-label heading; line 9 already states the main order. | Delete the heading. ~30 chars. |
| 5 | rules/cds-morpheus/read-agents-md-before-model-work.md:8 | compress | Bullet restates the top line; only the reason clause is new. | Fold the reason into the top line, drop bullet 8. ~130 chars. |
| 6 | skills/global/guard-test-first/SKILL.md:9-10 | compress | Two bullets, same trigger ("testing a spec row") and outcome. | Merge into one bullet. ~150 chars. |
| 7 | rules/global/ready-to-merge-claim.md:3 | compress | `summary:` 81 chars. | Trim. |
| 8 | rules/luna-bank-framework/use-local-today-in-tests.md:4 | compress | `summary:` 81 chars. | Trim. |
| 9 | rules/luna-bank-framework/stage-fixture-evidence.md:4 | compress | `summary:` 94 chars. | Trim to "A fixture that cites evidence must stage the evidence in the fixture". |
| 10 | rules/cds-morpheus/query-bq-from-custds-dev.md:2 | compress | `summary:` 87 chars. | Trim to "Every BQ query runs from just-data-custds-dev; other projects are cross-project refs". |
| 11 | rules/da-etl-catalogue-discovery/dbt-layering-and-sources.md:4 | compress | `summary:` 97 chars. | Trim to "No layer reads a later layer's output; self reads go through the dbt source". |
| 12 | rules/da-etl-catalogue-discovery/alias-per-date-convention.md:4 | compress | `summary:` 91 chars. | Trim to "New models follow the alias-per-date convention; undated alias is a documented exception". |
| 13 | skills/luna-bank-framework/verify-prompt-prs/SKILL.md:3 | description | Description carries an agent order ("run before opening or approving"), against rule-skill.md Description. | Rewrite: "Verifying a luna-bank-framework PR that edits agent-facing prompt files (protocol/, agent-skills/, agents/, pstack/), or opening or approving one. Use to prove every cited key, slice value and pointer probe before the PR lands." |

## Batch 2 — placement (move a line or a file; owner sees where things land)

| # | file:line | type | finding | recommendation |
|---|---|---|---|---|
| 14 | rules/global/present-decisions.md:29-31 | placement | `## On request` fires independently of the rule's trigger: line 30 fires when the user asks for an independent evaluation — a moment the pstack `interrogate` / `arena` skill descriptions already name; line 31 ("explain basic terms plainly") fires on any question. | Remove the section: line 30 moves into the pstack skills' bodies by a PR; line 31 gets its own reply-hygiene rule or drops. ~330 chars of rules/global's 11201. |
| 15 | rules/global/batch-subagent-results-into-one-reply.md:8 | placement | Numbered-questions line fires in any user-facing session, not only when a subagent finishes; present-decisions.md:19 already owns numbered questions. | Move the line to present-decisions (or its own rule). ~200 chars. |
| 16 | rules/global/probe-cli-behaviour-before-stating.md:12 | placement | "Drop any claim another line of the same reply contradicts" triggers on every reply, independent of the CLI-claim trigger. | Split into its own reply-hygiene rule or remove. ~110 chars. |
| 17 | skills/global/start-orca-mechanical-followups/SKILL.md:8 | placement | Attribution check line (`worker-list` before attributing) triggers independently; the description even names a second trigger ("or attributing its workers"). | Move line + description cue to start-orca-workers. ~110 body + ~25 description chars. |
| 18 | skills/luna-bank-framework/group-audit-findings/ | placement | Trigger (grouping bank backlog items from audit findings) recurs bank-wide; sibling backlog-item-handling lives in global. Not a duplicate: different outcome. | Move the skill to skills/global/. ~150 description chars off the over-budget lbf total. |

## Batch 3 — turn-into-a-check (each replaces a rule only after the check exists)

| # | file:line | check that replaces the rule |
|---|---|---|
| 19 | rules/global/shell-pitfalls-in-scripts.md:10 | After-tool inject guard on `grep -c` exiting 1 (valid guard cell per guard.md). Bullets 1–3 stay unguarded (false-positive prone). |
| 20 | rules/luna-bank-framework/use-local-today-in-tests.md:6 | Repo/bank lint grepping test files for `toISOString().slice(` / `.split('T')`. |
| 21 | rules/cds-morpheus/no-comment-blocks-model-files.md:6-9 | Repo lint step: `rg '^\s*(--|#)'` on dbt model .sql + dag.yaml. |
| 22 | rules/cds-morpheus/query-bq-from-custds-dev.md:7 | Before-tool block guard: `bq query` without `--project_id=just-data-custds-dev`. |
| 23 | rules/morpheus-jobs/proposal-docs-in-bank.md:8 | Before-tool block guard on Write/Edit under the repo's `docs/` (match-path + match-tool). |
| 24 | rules/yenpham-store-management/vercel-commit-author.md:9 | Repo pre-push hook running the check the rule itself names. |

## Owner note

The 14779-vs-8000 description budget gap is structural across 69 learned skills (~200 chars average); batches 1–2 recover only ~300–450 description chars. Closing it needs scope splits or retirement decisions — separate order if wanted.
