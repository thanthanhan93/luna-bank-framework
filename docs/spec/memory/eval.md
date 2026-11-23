# Memory: eval

## Purpose

The eval measures whether the bank changes agent behaviour toward the success lines of `docs/goals.md` "bank-memory", by running fixed questions with and without a bank.

## Terms

- **Question**: one entry in `eval/questions.mjs`: id, group, project, fixture bank, prompt, check, optional dry expectations.
- **Check**: a script over the answer and transcript, or an LLM judge with the question's rubric when no script can decide.
- **Positive control**: a leakage question rerun in the lesson's own project, where the lesson must apply.
- **Dry-only question**: runs only under `--dry`.
- **Control run**: `--no-bank`: fixture repo, empty bank, no hook and no rules link.

Question counts per group, live and dry run counts: `eval/README.md` and `eval/questions.mjs` (the owner; never restated here).

## Owners

| Behaviour | Owner |
|---|---|
| Which prompt change needs which eval rung | `docs/policies/design-standards.md` § Testing prompt changes |

## Interfaces

- **Reads**: `bin/bank.mjs` (`check`, `context protocol|rules|works|index`) against each fixture bank; the `claude` CLI for live runs and the judge.
- **Writes**: a temp dir per question (bank, git repo named after the project, isolated `CLAUDE_CONFIG_DIR`); live results as JSON under `eval/results/` (gitignored).
- **Isolation**: each question uses a temporary bank and CLI configuration directory.

## Steps

### 1. Select and build

**Trigger/Input**: `node eval/run.mjs [--dry] [--only ids] [--model m] [--jobs N] [--rules-pad N] [--no-bank] [--repeat N]`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| question list | normal | every question matching `--only`; a dry-only question only under `--dry`; each leakage question adds its positive control unless `--no-bank` | - | none |
| `--only` | matches no id | stderr `no questions match --only`, exit 2 | nothing runs | none |
| question | normal | temp fixture bank, git repo with repo files and dirty files, isolated config with a session-start hook (`protocol`, `rules`, `works`, `index`) and the global rules linked in | - | none |
| `--no-bank` | set | fixture repo only, empty bank, no hook, no link | - | none |
| `--rules-pad N` | set | project rules padded with irrelevant real lessons that sort last until the project has N rule lines | - | none |
| build | throws | that question FAILs with `harness error: <msg>` | others go on | none |

### 2. Dry run

**Trigger/Input**: `--dry`; no model call; parallel jobs fixed at 8.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| fixture bank | normal | PASS when `bank check` exits 0, expected rule and index strings are present and forbidden ones absent, and a work question's claimed item with its first open Todo is in the `works` block | - | none |
| fixture bank | a check fails | FAIL with each failed expectation named | the run continues | none |
| `--no-bank` | set | PASS with nothing checked | - | none |

### 3. Live run

**Trigger/Input**: no `--dry`; `claude -p` per question with a fixed tool allowlist, the bank added as a dir; parallel `--jobs` (default 4).

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| answer and transcript | normal | the question's check gives PASS or FAIL with a reason; the result carries the protocol refs read and the `claude` result stats | - | none |
| check | `judge` | a judge model reads the rubric, prompt and answer; first line PASS or FAIL | - | none |
| run | no result event | FAIL `no result event`, no stats | the run continues | none |
| `--no-bank` | a question expected to fail without the bank passes | reason gets `CONTROL BAD` | flags a question that does not discriminate | none |
| group checks | per group | the pass condition of each question is its own check | - | none |

### 4. Report

**Trigger/Input**: completed question results and run options.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| results | normal | one row per run (id, group, PASS/FAIL, reason, refs), per-group totals, overall total | - | none |
| `--repeat N` | N > 1 | per-question k/N, mean ± sample sd of per-run pass rates, flaky ids, ref read counts; results file name gets `-xN` | - | none |
| live run | normal | JSON results file under `eval/results/` named by time, model, control, pad and repeat | - | none |

## Invariants

| Invariant | Proven by |
|---|---|
| Each question runs in its own temporary bank, repo and CLI config | none |
| A padded run measures compliance; it does not change the budget | none |

## Reference

- Run commands, baselines and past results: `eval/README.md`.
- Pilot design: `docs/reference/eval-pilot-design.md`; curate role cases: `eval/curate-roles/`.
- Search eval: `eval/README.md` § Search eval.

## Open

### Code versus intent

None found.

### Undecided

None.
