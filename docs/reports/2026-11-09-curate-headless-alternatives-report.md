# Curate runner: claude headless issues and alternatives

Goal (user): "pick up curate issues ticket. I want to have better solution since claude headless have lots of issues".
Ticket: `work/luna-bank-framework/backlog/curate-extractor-model-fails.md`.

## Report 1: claude headless failures (researcher, verbatim)

ANSWER: Two runs in the ticket stopped at extract because Claude reported `claude-haiku-5-5` unusable; the exact root cause (model resolve step vs access) is not established - `.cache/curate/20261109-091255-luna-bank-framework/status.json:1`, `.cache/curate/20261109-091341-luna-bank-framework/status.json:1` - observed.
FINDINGS:
- **Model resolution:** Runner passes alias `haiku` to both the agent and `--model`; the error names `claude-haiku-5-5`. `claude --help` says `--model` takes an alias or full name - `bin/feature/curate/runner.mjs:12-16,25-32,53-59`; `claude --help` - observed.
- **9router:** Current config has combo `role-fast` holding `ag/gemini-3.8-flash-medium`, `cc/claude-haiku-5-5`, `cx/gpt-6-luna[1m]`; env sets `ANTHROPIC_DEFAULT_HAIKU_MODEL=role-fast`. A later run succeeded with model `role-fast`, so `haiku` does not always fail - sqlite `combos` query on `~/.9router/db/data.sqlite`; `printenv`; `.cache/curate/20261109-092947-luna-bank-framework/roles.jsonl:1` - observed.
- **Permissions:** The later run still failed: drafter twice reported being denied reading a framework skill, though the agent is told to read skills regardless of owner; runner allows Read only in the bank and the extractor transcript - `role-drafter-1.json:1`, `role-drafter-2.json:1`; `agent-skills/user-invoked/curate/agents/curate-drafter.md:33-37`; `runner.mjs:52-59` - observed.
- **False success:** Those two denials still carry `subtype: success`, `is_error: false`; verify then reports `drafts.json` missing both times - `role-drafter-1.json:1`, `role-drafter-2.json:1`, `roles.jsonl:5-8` - observed.
- **Malformed output:** Same run: `writer/manifest.json` does not parse after the run and the retry, though the writer reports success - `roles.jsonl:3-8` - observed.
- **Bare mode:** Probes record no Write tool, agents not auto-loaded, symlink paths may be denied; runner uses Edit, inline `--agents` and realpath - `knowledge/global/claude-bare-tool-surface.md:5-7`; `knowledge/global/claude-bare-print-mode-9router.md:8-9`; `runner.mjs:22-36` - observed.
- **Diagnostics:** The real model error has `subtype: success` but `is_error: true`; runner must read the result text too. JSON output seen both as object and as array - `role-extractor-1.json:1`; `runner.mjs:68-80` - observed.
- **Budget:** An older extractor run stopped with `error_max_budget_usd`; a later commit raised the extractor cap from $0.5 to $5 - `.cache/curate/20261108-192815-luna-bank-framework/roles.jsonl:5`; `git show 0810bf85 -- bin/feature/curate/runner.mjs` - observed.
- **Other probes:** A prompt not directly after `-p` gives "Input must be provided"; an old probe saw `--bare` silent with `role-fast`, a later probe succeeded - `docs/wayfinder/bg-curate-cli-neutral/01-probe-claude-runner-children.md:13-17`; `knowledge/global/claude-p-role-model-probe.md:5-6` - observed.
UNVERIFIED: env and 9router config at the time of the two failed runs; specific reason the model was refused; full list of models CLI/router accept; cause of malformed manifest. No paid job run.

## Report 2: alternatives (researcher, verbatim)

ANSWER: All three directions have a working path, but evidence does not yet show which is a safe replacement for curate.
FINDINGS:
- **Today:** Runner passes role prompt, limits Read/Edit by path, blocks Bash, parses the result and kills the process group on timeout - `runner.mjs:26-37,53-66,69-115` - observed.
- **OpenCode:** `opencode run --standalone --format json --auto -m 9router/role-fast`, stdin closed; probe returned `OK`, JSON events carry tokens and cost `0` - `opencode run --help`; probe - observed. Cost `0` does not prove real cost is 0.
- **OpenCode pitfalls:** Open stdin can hang with no output; scratch config needs `--standalone`; `--auto` does not approve explicitly denied permissions - `~/.claude/skills/run-opencode-headless/SKILL.md:3-18`; `opencode run --help` - observed.
- **Pi:** `pi -p --mode json --provider 9router --model <id>` supports disabling or allowlisting tools; this machine's config uses 9router `openai-completions` - `pi --help`; `~/.pi/agent/models.json:655-659` - observed.
- **Pi probe:** Model `mmg/MiniMax-M3.1-Flash-Preview` reached the router but returned `404 No active credentials for provider: minimax-code-global`; JSON had `stopReason: error` though the command reported success. Must check error events, not only exit code - probe - observed/inferred.
- **Pi adapter:** Has a `tool_call` hook that blocks by guard, but guard errors fail open; adapter also injects context and starts background tasks, not a dedicated curate sandbox - `adapters/pi/bank.ts:162-184,284-305` - observed.
- **Direct API:** Node `fetch` to `/v1/chat/completions`, `stream:false`, model `role-fast` returned HTTP 200, `OK` and token usage; a probe without `stream:false` got SSE instead of JSON - observed.
- **Runner change:** OpenCode/Pi need a new spawn, role prompt passing and event parsing; direct API needs own tool loop or pre-read and write-by-runner, validation, timeout and cost. Writer/drafter create several files, not one JSON - `runner.mjs:53-115`; `docs/spec/memory/curator.md:50-52` - inferred.
- **Timeout/budget:** Runner has process-group timeout kill and a USD budget for Claude; direct probe used `AbortSignal.timeout`. Equivalent budget enforcement or path sandbox for the alternatives is not shown - `runner.mjs:53-60,88-114` - observed.
UNVERIFIED: real path-scoping of OpenCode/Pi; JSON schema enforcement, tool calling and real cost per model/router; direct Anthropic endpoint; pi success with a credentialed model; timeout when a child tool hangs; quality for all three roles.

## Option choice

Thinker M (sonnet) and thinker L (opus) both ranked "keep `claude -p --bare`, patch it" first.
Neither disagreed on the winner; L added that the observed failures are config and output problems every runner shares.

## Decision

Winner: keep `claude -p --bare` behind `runRole` and patch three observed failures.
1. Model: pass accessible ids (`role-fast`, `role-strong`) or set `ANTHROPIC_DEFAULT_*_MODEL` in `runnerEnv()`, instead of aliases `haiku`/`sonnet` that the child process may not map.
2. Read scope: add the framework and system skill dirs to the drafter's allowed Read paths.
3. Output check: after each role exits, fail the role when its expected output file is missing or does not parse, and pass the result text into the retry (false success seen in `role-drafter-1.json`, manifest junk in the writer).

Rejected:
- **opencode run**: path-scoping and real cost unverified, fixes none of the observed root causes.
- **pi -p json**: probe reported success on `stopReason: error`, guard fails open.
- **Direct 9router call**: rebuilds an agent loop to escape one; drafter reads files on demand so pre-reading is the largest change; reversal conditions of `docs/wayfinder/bg-curate-cli-neutral/02-pick-runner.md` not met.

Would change the pick: a patched driven run still fails for a claude-specific reason, or a live opencode probe shows confined reads/writes and real cost.
Open: env of the two failed runs (was `ANTHROPIC_DEFAULT_HAIKU_MODEL` missing in the child?); which `role-strong` member appends junk after the manifest JSON.
