# Unify hook behavior: probe record

Staging evidence for `2026-11-10-architecture-audit/2026-11-10-unify-hook-behavior-plan-v2.md` slice 0.
No coordinator transport decision has been made.
Raw outputs and executable probe commands are in `/tmp/uhb-scratch/`; these temporary files can disappear.

## Host observations

- Claude Code 2.1.318: in `claude/k1`, a hook flushed deny and was terminated after approximately 3 seconds; the tool proceeded (`claude/k1/log.jsonl`, `claude/k1/out.jsonl`; command in `claude/run.sh`).
- Claude: a separate fast deny survived a stalled sibling in `claude/dA`; a fast allow plus a late deny proceeded in `claude/dB` (same command script and corresponding output directories).
- Claude: a hook with no configured timeout ran for 65 seconds (`claude/k2`); the 600-second documented default in `hooks.txt` was not measured to cutoff.
- opencode v2.2.6 and pi 1.4.0: flushed denies in stalled child stubs were lost at the default adapter timeout; tool execution proceeded (`oc/m1`, `oc/m2`, `pi/p1`, `pi/p2`; commands in `oc/matrix.sh`, `pi/run.sh`).
- opencode and pi: fast deny survived a stalled sibling in both git and guard directions; late deny after a fast allow did not survive (`oc/o1`, `oc/m3`, `pi/shim.log`, `pi/p3`, `r3/oa1`, `r3/ob1`, `r3/pa1`, `r3/pb1`; commands in `oc/matrix.sh`, `pi/run.sh`, `round3.sh`).
- These adapter cases use the real host and unmodified adapter but replace the bank commands with stubs.
Each case is a single run.
The shim can leave orphaned sleep grandchildren, so those processes do not establish host cleanup behavior.
- Claude isolation excluded the luna-bank plugin from the init plugin list (`claude/ctl/out.jsonl`); other plugins were present, and their hooks were not independently audited.

## Guard timings

- Captured Claude event with command and cwd replaced: checkout p50 66 ms/max 402 ms, push with fake gh returning `[]` 61/65 ms, unclaimed worktree reminder 57/60 ms, claimed branch 57/58 ms; 20 runs each (`lat/results2.txt`, `lat/run2.sh`, `lat/bench2.mjs`, `lat/captured-event.json`).
- Fake stalled gh: default timeout produced p50 5091 ms/max 5097 ms over three runs (`lat/results.txt`, `lat/run-all.sh`).
- Fake git stalled for three seconds: default timeout yielded no deny in three runs, p50 2089 ms/max 2090 ms; a 10000 ms override yielded deny, p50 6114 ms/max 6127 ms (`lat/results2.txt`, `lat/run2.sh`).
- Under real Claude and the real git-guard, fake gh returned a merged PR immediately and the push was denied; when fake gh stalled eight seconds, the push proceeded and failed because the scratch repo had no origin (`r3/pc_fast.out.jsonl`, `r3/pc_stall8.out.jsonl`, `r3/gh.log`, `round3.sh`).
These are observed values, not worst-case bounds.

## Agent rewrite

- Claude 2.1.318: a single-hook probe delivered a rewritten prompt to the child (`ag/out.jsonl`).
- In a scratch git repo, a no-hook control created an isolated agent worktree, whereas real three-entry wiring with a `.worktrees/x` prompt ran the child in the repo root (`r3/ac_ctl/out.jsonl`, `r3/ac_real/out.jsonl`, `round3.sh`); one run per case.
- An `additionalContext` token was not reported by the child in one probe; parent visibility was not tested (`r3/ac_ctx`, `r3/ac_ctxctl`).

## Scratch coordinator prototype

- Command: `/tmp/uhb-scratch/r4/run.sh <claude|oc|pi> <case>`; source and raw output: `/tmp/uhb-scratch/r4/coordinator.mjs`, `check.mjs`, and `<host>-<case>/`.
- The prototype starts two stub checks, emits the first deny observed, terminates the checks, and exits; its check deadline was 2 seconds against a host deadline of 5 seconds.
- On each host, the coordinator logged deny for `fastdeny`, `latedeny` (deny after 1 second), and `flushstall`; it logged no deny for `stallallow` (deny after 8 seconds) and the allow control.
The host outputs are in each case's `out.jsonl`.
- This is not a complete coordinator: checks were stubs, and the prototype has no context merge or git-deny precedence.
For opencode and pi the prototype replaced the git-guard process through a shim while the existing adapter continued to run its other check.
Each case ran once, with all cases concurrent.
- A deadline discards a check's later result; this probe does not establish what the product should do when a check times out, nor prove full parity or orphan-free cleanup.

## Remaining limits

- The 600-second Claude timeout was not measured live.
- Real stalled git-guard through opencode and pi was not tested; their cases used stubbed bank commands.
- Hook plugin isolation was not complete for all plugins; most live cases have one sample.
- The earlier combined output probe needs independent re-verification before treating its results as established.
