# Static

Run from the branch checkout via `node eval/static/static.mjs [--old-wording term,...]`; no model.

1. Run `node bin/bank.mjs check`: 0 errors, and no new `warn:` line against `origin/main`.
2. Extract the cited constants and config keys from the changed prompt files (`git diff --name-only --diff-filter=ACMR origin/main...HEAD -- prompts/`).
3. Grep each key in its owner (the file defining the constant, or `config/defaults.json`): a key missing from its owner fails; report each as owner file + key, never `:line`.
4. Open each changed path, heading or section pointer at its target: a pointer that does not resolve fails.
5. For a change to a curate agent or a protocol section it receives (`bin/feature/curate/role-prompt.mjs` lists the slices), run `node bin/bank.mjs context agent <extractor|writer|drafter>`: each number the text points to appears inline or in the slice, or fails.
6. Grep the old wording of a changed term across `prompts/`: a hit left unchanged fails.
