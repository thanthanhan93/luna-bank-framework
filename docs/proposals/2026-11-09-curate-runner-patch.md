# Curate runner patch

Decision and rejected approaches: `/Users/than.an/bank/work/luna-bank-framework/docs/2026-11-09-curate-headless-alternatives-report.md` § Decision.
Ticket: `/Users/than.an/bank/work/luna-bank-framework/backlog/curate-extractor-model-fails.md`.

## Change

1. **Model.** Keep the `ROLES` aliases `haiku` and `sonnet` unchanged: they match agent frontmatter `model:`, and the equality test in `runner.test.mjs:23-27` stays as is.
   When `NINEROUTER_URL` is set, like the `ANTHROPIC_BASE_URL` condition in `runnerEnv()` (`bin/feature/curate/runner.mjs:63-67`), set the child environment's `ANTHROPIC_DEFAULT_HAIKU_MODEL`, `ANTHROPIC_DEFAULT_SONNET_MODEL`, and `ANTHROPIC_DEFAULT_OPUS_MODEL` from inherited values or, when unset, the `claude-9r` fallbacks `role-fast`, `role-strong[1m]`, and `role-specialist[1m]`, respectively.
   Without 9router, leave these variables inherited so direct Anthropic use keeps working.
   The child spawns plain `claude`, so shell functions do not load and the runner must replicate the `claude-9r` environment.
   Keep `ANTHROPIC_API_KEY`: bare Claude with `ANTHROPIC_API_KEY=$NINEROUTER_KEY`, `--model haiku`, and inherited `role-fast` succeeded on 9router.
   Without the model mapping, the CLI expands an alias to a built-in ID such as `claude-haiku-5-5`, the observed failure.
2. **Read scope.** For the drafter only, add `scope('Read', skillsHome())` alongside recursive realpath-scoped `Read` permissions for `~/.agents/skills` and `<ROOT>/agent-skills`; leave bank, extractor transcript, and run-dir write scopes intact (`runner.mjs:36-37,53-60`).
   `skills.txt` lists most system skills under `~/.claude/skills`; a bare `dontAsk` probe denied both a symlinked skill and a real directory there with only the other two scopes.
   The drafter must read a skill's body for any owner (`agent-skills/user-invoked/curate/agents/curate-drafter.md:33-37`); framework and system skills are not write targets (`docs/spec/memory/curator.md:74`).
3. **Output check and retry.** Pass the expected output path explicitly to `runRole`: `batch-<k>.json` per extractor, `writer/manifest.json` for writer, and `drafts.json` for drafter (`driver.mjs:75-83,102-113`; `docs/spec/memory/curator.md:50-52`).
   After a successful process result, fail the role if that file is missing or `JSON.parse` fails, with the path, parse error and the role's result text in the failure diagnostic; keep raw stdout and cost reporting (`runner.mjs:69-83,88-115`).
   A retry must validate output from that attempt, not accept a stale file left by an earlier attempt.
   Route these failures through one role-specific retry with the diagnostic and result text appended to its prompt, then stop if the retry fails.
   Current `extractStep` and `writeDraftStep` stop immediately on failed role results (`driver.mjs:75-83,102-114`); allow at most one retry per role attempt chain across the output check and existing extractor validation or writer/drafter verification (`driver.mjs:86-100,117-133`; `docs/spec/memory/curator.md:89-93`).
   An extractor batch is never retried twice.
   Keep downstream schema and receipt verification; JSON parseability alone is not validity.

## Finish

Unit tests cover all three behaviours: `runnerEnv()` uses inherited model values and 9router-only combo fallbacks, leaving direct Anthropic values inherited; drafter-only skill Read scopes keep writes confined; and each role's missing/malformed/valid output covers retry diagnostics and the shared retry cap.
One driven `node bin/bank.mjs curate drive` run on real input completes extract and reaches `ready` for review; the ticket's finish line is the extract step.
With the runner's drafter argv, probe Read of one symlinked and one real-directory skill under `~/.claude/skills`; argv unit tests alone cannot establish permission.
Smoke a retry after attempt 1 leaves malformed output: it must rewrite the file despite `BARE_NOTE` using Edit with `old_string ""`; otherwise record a follow-up backlog item.
If the driven run still fails at the writer with trailing junk in `manifest.json` (cause Open), record a follow-up backlog item and name it in the PR body.

Open: the environment of the two failed runs, including whether the child lacked `ANTHROPIC_DEFAULT_HAIKU_MODEL`; which `role-strong` member appended trailing junk to the writer manifest.
