# Static checks

Static prompt checks are a CI check (not an eval method) run via `node tools/check-prompts/check-prompts.mjs origin/main [--old-wording term,...]` and `node bin/bank.mjs check`.
Kept checks in `tools/check-prompts/check-prompts.mjs`: cited keys/constants, path/heading pointers, curate role-slice values, `bank` CLI commands, and `--old-wording` leftovers across changed prompts.
