# A/B old and new

Same cases, harness and model on both checkouts; only the text differs.
Pick the case source by the change; run only the cases the change touches.

## Fixture suites
- Session behaviour (recall, rules, leakage, writes): `node eval/run.mjs --only <ids> --repeat 3 --model sonnet`, once from each checkout; when the branch changed `eval/`, copy the branch `eval/` into the old checkout first. Dry check: `node eval/run.mjs --dry`.
- Curate roles: `node eval/curate-roles/run.mjs --only <cases> --models sonnet --repeat 3`, then the same with `--framework <old checkout>`. Dry check: `--dry`.
- Search ranking (no model): `node eval/search.mjs` on both checkouts.
- Curate extractor on audited logs: `eval/curate-pilot/README.md`.

## Replay a failed input
For a skill or command whose steps changed:
1. Take the input that failed (from the log, transcript or issue), or one that reaches the changed step.
2. Check the input routes into the skill: a goal its `description` does not match never loads it and proves nothing about its text.
3. Give each sample its own sandbox bank (clone with its remote set to a local bare repo), repo and `CLAUDE_CONFIG_DIR`: shared ones race under parallel runs.
4. Install the branch text under a different name (`<name>-next`) in the sample's config dir, so the run loads it and not the merged copy; the control gets the old text.
5. Run per `headless-cli.md` with `--max-budget-usd <cap>`, 3+ samples per text.
6. Grade each transcript by script against the expected step: the tool call made, the file written.
7. Report what the sandbox cannot exercise (no GitHub: no PR created).

## Corner inputs
For a change claimed behaviour-neutral (move, refactor, port, seam):
1. List corner inputs: empty, missing file, unusual cwd, linked worktree, non-ASCII.
2. Run the same command on each input in both checkouts and diff the outputs.
3. A harness that runs CLI commands in process: also run them by real spawn, in the main checkout and in a linked worktree; an in-process run shares cwd, HOME and stdin with the test.
4. A ported playbook: list the skill calls of the original and the port and report each dropped call.
