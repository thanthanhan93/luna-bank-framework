# Memory: eval

## Purpose

The eval measures whether the bank changes agent behaviour toward the success lines of `docs/goals.md` "bank-memory", by running fixed questions with and without a bank.

## Terms

- **Question**: one entry in `eval/suites/memory-protocol/questions.mjs`: id, group, project, fixture bank, prompt, check, optional dry expectations.
- **Check**: a script over the answer and transcript, or an LLM judge with the question's rubric when no script can decide.
- **Positive control**: a leakage question rerun in the lesson's own project, where the lesson must apply.
- **Dry-only question**: runs only under `--dry`.
- **Control run**: `--no-bank`: fixture repo, empty bank, no hook and no rules link; the agent gets no protocol dir, no bank dir and no `MEMORY_BANK`, and Claude Code auto-memory is off.

Question counts per group, live and dry run counts: `eval/README.md` and `eval/suites/memory-protocol/questions.mjs` (the owner; never restated here).

## Owners

| Behaviour | Owner |
|---|---|
| Which eval to suggest for which prompt change | `prompts/skills/evaluation/evaluate-prompt-change/SKILL.md` § Pick the method |

## Interfaces

- **Reads**: `bin/bank.mjs` (`check`, `context protocol|rules|index`) against each fixture bank; the `claude` CLI for live runs and the judge.
- **Writes**: a temp dir per question (bank, git repo named after the project, isolated `CLAUDE_CONFIG_DIR`); live results as JSON under `eval/suites/memory-protocol/results/` (gitignored).
- **Isolation**: each question uses a temporary bank and CLI configuration directory.

## Steps

### 1. Select and build

**Trigger/Input**: `node eval/suites/memory-protocol/run.mjs [--dry] [--only ids] [--model m] [--jobs N] [--rules-pad N] [--no-bank] [--repeat N] [--old] [--new]`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| question list | normal | every question matching `--only`; a dry-only question only under `--dry`; each leakage question adds its positive control unless `--no-bank` | - | test: eval/suites/memory-protocol/run.test.mjs "select and build: --only filters ids, dryOnly runs only under --dry, and leakage adds +pos unless --no-bank" |
| `--only` | matches no id | stderr `no questions match --only`, exit 2 | nothing runs | test: eval/suites/memory-protocol/run.test.mjs "--only with no matching id prints error to stderr, exits 2, and runs nothing" |
| question | normal | temp fixture bank, git repo with repo files and dirty files, isolated config with auto-memory off, a session-start hook (`protocol`, `rules`, `index`) and the global rules linked in; the agent gets the bank dir and protocol dir and `MEMORY_BANK` | - | test: eval/suites/memory-protocol/run.test.mjs "build: creates temp fixture bank, git repo with committed repoFiles and uncommitted dirtyFiles, SessionStart hook, and global rules symlink" |
| `--no-bank` | set | fixture repo only, empty bank, auto-memory off, no hook, no link, no bank or protocol dir, no `MEMORY_BANK` | - | test: eval/suites/memory-protocol/run.test.mjs "--no-bank builds fixture repo only: empty bank, auto-memory off, no hook, no rules symlink, no bank or protocol dir, no MEMORY_BANK" |
| `--rules-pad N` | set | project rules padded with irrelevant real lessons that sort last until the project has N rule lines | - | test: eval/suites/memory-protocol/run.test.mjs "--rules-pad N pads project rules with zz-pad lessons sorting last until at least N lines" |
| build | throws | that question FAILs with `harness error: <msg>` | others go on | test: eval/suites/memory-protocol/run.test.mjs "one: build error yields FAIL with harness error message while other questions continue" |

### 2. Dry run

**Trigger/Input**: `--dry`; no model call; parallel jobs fixed at 8.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| fixture bank | normal | PASS when `bank check` exits 0, expected rule and index strings are present and forbidden ones absent, and a work question's claimed item with its first open Todo is in `backlog show` | - | test: eval/suites/memory-protocol/run.test.mjs "dryRun: passes when bank check exits 0, rule and index expectations hold, and work question first open Todo appears in backlog show" |
| fixture bank | a check fails | FAIL with each failed expectation named | the run continues | test: eval/suites/memory-protocol/run.test.mjs "dryRun: fails naming each failed expectation and run continues for remaining questions" |
| `--no-bank` | set | PASS with nothing checked | - | test: eval/suites/memory-protocol/run.test.mjs "dryRun: --no-bank passes with nothing checked even on invalid dry expectations" |

### 3. Live run

**Trigger/Input**: no `--dry`; `claude -p` per question with a fixed tool allowlist, the bank added as a dir; parallel `--jobs` (default 4).

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| answer and transcript | normal | the question's check gives PASS or FAIL with a reason; the result carries the protocol refs read and the `claude` result stats | - | test: eval/suites/memory-protocol/run.test.mjs "live run: grades answer and transcript, records protocol refs read and claude result stats" |
| check | `judge` | a judge model reads the rubric, prompt and answer; first line PASS or FAIL | - | test: eval/suites/memory-protocol/run.test.mjs "live run: judge check sends rubric, prompt and answer to haiku judge and parses first-line PASS or FAIL" |
| run | no result event | FAIL `no result event`, no stats | the run continues | test: eval/suites/memory-protocol/run.test.mjs "live run: missing result event fails with no result event and no stats while other questions continue" |
| `--no-bank` | a question expected to fail without the bank passes | reason gets `CONTROL BAD` | flags a question that does not discriminate | test: eval/suites/memory-protocol/run.test.mjs "--no-bank: passing a controlExpect question appends CONTROL BAD; failing appends control ok" |
| group checks | per group | the pass condition of each question is its own check | - | test: eval/suites/memory-protocol/run.test.mjs "group checks: each question in a group runs its own check independently" |

### 4. Report

**Trigger/Input**: completed question results and run options.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| results | normal | one row per run (id, group, PASS/FAIL, reason, refs), per-group totals, overall total | - | test: eval/suites/memory-protocol/run.test.mjs "report: prints header, one row per run with id, group, verdict, reason and refs, per-group totals and overall total" |
| `--repeat N` | N > 1 | per-question k/N, mean ± sample sd of per-run pass rates, flaky ids, ref read counts; results file name gets `-xN` | - | test: eval/suites/memory-protocol/run.test.mjs "--repeat N: prints per-question k/N, mean and sample sd of per-run pass rates, flaky ids, ref read counts, and adds -xN to results file" |
| live run | normal | JSON results file under `eval/suites/memory-protocol/results/` named by time, model, control, pad and repeat | - | test: eval/suites/memory-protocol/run.test.mjs "live run: writes JSON results file under eval/results/ named by time, model, control, pad and repeat" |

## Invariants

| Invariant | Proven by |
|---|---|
| Each question runs in its own temporary bank, repo and CLI config | test: eval/suites/memory-protocol/run.test.mjs "invariant: each question runs in its own temporary bank, repo and CLI config" |
| A padded run measures compliance; it does not change the budget | test: eval/suites/memory-protocol/run.test.mjs "invariant: a padded run does not change the rules output budget" |

## Reference

- Run commands and suites map: `eval/README.md`; baselines and past results: `eval/suites/memory-protocol/README.md`.
- Pilot design: `docs/reference/eval-pilot-design.md`; curate role cases: `eval/suites/curate/`.
- Search eval: `eval/suites/search/README.md`.

## Open

### Code versus intent

None found.

### Undecided

None.
