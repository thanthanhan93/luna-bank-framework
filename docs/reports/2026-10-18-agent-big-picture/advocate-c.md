# Advocate C: design debt (C1-C4)
Main is at dbb3aaa. Open PRs #21, #22 and #23 were all OPEN on 2026-10-18. Evidence was checked by re-running commands, listed inline.

## Verified / refuted (premises this direction rests on)
| Claim (handoff/brief) | Result | Evidence |
|---|---|---|
| Log filename spec README:41 vs protocol.md:9 | VERIFIED, wider | `<date>-<session>.md` at README.md:41, :117 and glossary.md:20 vs `<YYYY-MM-DD>-<HHMM>-<slug>.md` at protocol.md:9 (restated at handoff SKILL.md:10). Bank git history: 32 of 35 real logs use the protocol form. |
| spec README:109 "1h" vs code 45 min | REFUTED | README:109's "1h" is the stub wait, and stubs still wait 1h (curator.md:11, curate SKILL.md:35, bank.mjs:67, bank.test.mjs:470). The 45 min applies to logs. No code holds either value; both are prose only. |
| README:77 backlog.html link broken | VERIFIED, wider | 6841e18 "đổi backlog" (user, 09:03, merged 1 min later in #18) moved it to docs/overview/ with R100. That also broke backlog.html:38 (`../../adr/0034…` and `README.md`). |
| serve.test.mjs:20,32 state.md | REFUTED as drift | The fixture tests "any .md under work/ is listed", and old banks still hold state.md. #21 rewrites line 32, so leave it alone. |
| README.md:36 "23 questions" | VERIFIED | `questions.mjs` exports 21 questions (23 runs, eval.md:3). It entered in 2f875f8 (20:05); f815f42 (20:07) fixed the other files but not README. |
| "11 of 19 commits edit both" curate files | REFUTED number, direction holds | `git log --no-merges --follow`: curator.md 19, SKILL.md 18, both 14 (union 23). #23 edits both again: SKILL.md:35,42 and curator.md:9,17,19. |
| Regex bank.mjs:276-314, "4 patches" | UNDERSTATED | `git log -L276,314`: 6 commits in 29h (f72d287, 8b36347, 4147bde, 3b2aa9a, 5d4f261, 20a40f5). |
| "log-stub becomes a file-exists check" | PARTLY | Only the `wrote` decision becomes file-exists. The transcript/export parse stays because signals (:316-319) and the user-text check (:309) need it. |
| Agent can learn its session id | VERIFIED Claude; opencode only in the binary | Claude: `CLAUDE_CODE_SESSION_ID` is set in this Bash and equals the transcript name `62aa93bc….jsonl`. Docs (code.claude.com/docs/en/env-vars) say it is set "in Bash … tool subprocesses, hook command subprocesses … matches the `session_id` field in the hook JSON … updated on /clear … On --continue or --resume without an explicit ID it may receive the initial startup ID". A subagent sees the parent's id (my env shows `CHILD_SESSION=1`). opencode 2.0.26: `strings` on the binary shows the shell tool sets `env.OPENCODE_SESSION_ID=V.sessionID`. It is undocumented and I did not run it live (read-only). |
| New: 5 broken relative links | FOUND | Scan of 28 tracked md/html files (excluding reports), 48 relative links. Broken: spec README:77; backlog.html:38 (2 links); ADR 0032:24 (`0003-…`, not migrated); curate SKILL.md:42 (`docs/spec/…` relative to the skill dir). The 6th hit, serve.html:244 `$2`, is a JS template, not a link. |
| New: `isStub` misfires | FOUND | `/-stub-[\w-]+\.md$/` (bank.mjs:68) matches the real log `2026-10-18-0615-opencode-log-stub-export.md` (bank history), so the nudge counted it as a stub. |
| New: #22 and #23 conflict with each other | FOUND | `git merge-tree origin/claim-refuses-main origin/task-lifecycle` gives CONFLICT in bin/bank.test.mjs and docs/spec/memory/README.md:117. #21 merges cleanly with both. |

## C1 doc drift. Verdict: INTEGRATE (delete restatements + one link test)
Restatement counts across README, docs/ and agent-skills (grep): "120" appears 22 times in 7 files, "~20 lines" 33 times, "100-line" 11 times. Most are in overview HTML, and none has drifted yet. The drifts that exist are the ones listed above.
Options:
- (a) Do nothing: the agent keeps reading 3 different log names (a P3 seed). (b) Fix values in place (~6 lines): drifts again, as "23 vs 21" was fixed in 4 files and missed in README.
- (c) Delete the restatement, point to the owner, add a link test. Recommended.
- (d) lychee/markdown-link-check in a GitHub Action: Actions are enabled but there is no `.github/`; adds a workflow and a non-node tool, seen only via `gh pr checks` (B's territory). (e) Generate docs from constants: over-build.
Replay: (c) on 2f875f8 leaves no count in README.md:36 to drift. The link test on 6841e18 fails `node --test` at the next run (#19, 09:42): late but not silent. Reaches opencode: yes (same repo, same `node --test`). Failure mode: noisy; number drift is covered by deleting restatements, not by the test.
Is the guard worth its lines? Yes: about 14 test lines, with no upkeep beyond the regex. It goes in a test, not `bank.mjs check`, because `check` lints the bank ($MEMORY_BANK, run by /curate), not the framework repo. B's gate gets it for free by running `node --test`, so B should not build its own link check.

Spec. Branch `doc-drift`, from main AFTER #22 and #23 merge (they edit README:117 and SKILL.md:42).
1. `bin/docs.test.mjs` (new, ≤16 lines, node:test plus node:fs/path/child_process only):
   - Take `git ls-files '*.md' '*.html'` minus `docs/reports/`.
   - For each match of `/\]\(([^)\s]+)\)|href="([^"#$][^"]*)"/g`, drop `#…` and skip `^[a-z]+:`, then `existsSync(resolve(root, dirname(f), u))`.
   - `assert.deepEqual(bad, [])`.
   - Add `// ponytail: anchors not checked; upgrade: heading slugs if anchor links break`.
   - Run it on main first: it must list exactly the 5 links above.
2. Delete restatements (owner of the count: eval.md:3): README.md:36 drop "23 questions"; spec README:30 becomes `# harness + questions ([eval](eval.md))`; :159 becomes "the eval and budget tuning"; eval/README.md:3 drop "21 questions, 23 runs …".
3. Log name has one owner, protocol.md:9 (printed into every session, bank.mjs:176): spec README:41 becomes `work/<project>/log/*.md  # one per session, name in protocol.md`; :117 "its own short log (protocol.md)"; :121 `*-stub-<id>.md`; glossary.md:20 same pointer; handoff SKILL.md:10 drop `: work/…<slug>.md, ≤30 lines`.
4. Links: spec README:77 → `../../overview/backlog.html`; backlog.html:38 → `../adr/0034-backlog-replaces-state.md` and `../spec/memory/README.md#state-format`; ADR 0032:24 unlink 0003 (plain "0003, not migrated"); curate SKILL.md:42 → code path `$BANK_FRAMEWORK/docs/spec/memory/README.md#backlog-item-format`, like the line's other paths.
5. ≤20 changed doc lines plus the test; rule lines 0 retired, 0 added; no ADR (trivially reversible). Done when `node --test bin/ adapters/` and `node bin/bank.mjs check` pass and `grep -rn '<date>-<session>' docs agent-skills` is empty.

## C2 log keyed by session id. Verdict: INTEGRATE, gated on a live opencode probe
Consumers of the log filename (P1 inventory; K = kept, C = changed, D = deleted):
- protocol.md:9 pattern (C).
- handoff SKILL.md:10 (C; C1 has already removed its copy).
- spec README:41/117/121 and glossary:20 (K: they become pointers in C1).
- bank.mjs:68 `isStub` (C: anchored).
- bank.mjs:71 `logs()` date prefix for "oldest" (K: the new name keeps the date first).
- bank.mjs:275 stub lookup `-stub-<id>.md` and :322 stub name (K).
- bank.mjs:279/284 stub-exclusion lookaheads and :276-286/297-299/310-314 detection (D).
- The `wrote` flag feeds stub create/remove (:320) and the stub header (:325), which curate SKILL.md:39-40 and curator.md:17 read (K).
- Curate "skip the current session's log", SKILL.md:35 (C: exact by id).
- serve.mjs lists any .md (K).
- adapters/opencode/bank.test.mjs:79 `-stub-` filter (K).
- eval/questions.mjs:93 fixture rule (K: independent).
- adapters.md:14 and memory.html:246 detection prose (C).
- ADR 0033:13 (history, K; Status gets "amended by" the proposal).
- ~/bank/rules: no log-path references (grep), K.
Options:
- (a) Do nothing. 6 patches in 29h. A false "wrote" deletes the stub and loses the session (memory-bank-decisions-2.md).
- (b) `context rules` prints "your log: <path with id>" and the agent composes the path for the Write tool. Needs the opencode adapter to pass `e.sessionID` into `bank()` (bank.js:43). Compaction re-prints with a new HHMM unless it looks up the existing file.
- (c) A `bank.mjs log <slug>` verb reads stdin and names the file itself from `$CLAUDE_CODE_SESSION_ID || $OPENCODE_SESSION_ID`. Recommended: the code owns the name, no adapter change, and "update, never add another" is enforced mechanically because the verb overwrites the file with this id.
- (d) Always write a stub. Rejected before (curator cost, decisions-2).
- (e) `CLAUDE_ENV_FILE` from SessionStart. Claude-only, and the env var already exists.
Replay: 3b2aa9a/20a40f5 (Bash `$VAR`/`~` log paths missed, so a false stub). Under (c) nothing is parsed, so there is no class of miss.
Failure mode: safe and noisy. A log written by hand, a `--continue` startup-id mismatch (docs), or an opencode child-session id each produce an extra stub. The curator then reads the transcript; the session is never lost.
Reaches opencode: yes, via the shell env (pending the probe).
New filename: `work/<project>/log/<YYYY-MM-DD>-<HHMM>-<id8>-<slug>.md`.
- id8 = first 8 characters of the Claude UUID, or last 8 of the opencode `ses_` id (the existing rule at bank.mjs:275).
- The id comes before the slug, so a slug can never imitate `-stub-<id>.md`.
- Stub names are unchanged: `<YYYY-MM-DD>-<HHMM>-stub-<id8>.md`.

Spec. Branch `log-session-id`, after C1 and C3 (C3 removes curator.md's copy of step 1).
0. Gate (P3): in a temp git repo run `opencode run --standalone --auto -m <haiku> "run: echo $OPENCODE_SESSION_ID"` and compare with `opencode session list`. If it is empty, stop and report; the fallback is option (b).
1. bin/bank.mjs:
   - `const sidKey = s => s.startsWith('ses_') ? s.slice(-8) : s.slice(0, 8)`, used at :275 and by the verb.
   - Verb `log <slug>` (≤10 lines):
     - Needs an env id, a project, and a slug matching `^[a-z0-9][a-z0-9-]*$`; otherwise exit 2 with a message.
     - Finds an existing `^\d{4}-\d\d-\d\d-\d{4}-<id>-` file in the log dir, else builds the new name.
     - Writes stdin to it (overwrite), prints the path, exits 0.
   - log-stub:
     - Delete :276-286 (esc, logPath, rel, bankDir, bashLogRe, bashWrote, logRe), the Write/Edit test at :297, `inputs` at :298-299 (keep `runs`), and the heading scan at :310-314.
     - Set `wrote = mds(dir).some(f => <same id regex>.test(f))`.
   - `isStub` becomes `/^\d{4}-\d\d-\d\d-\d{4}-stub-[\w-]+\.md$/`.
   - Update the header comment (:2) and the usage line.
   - Net ≤ -15 lines.
2. protocol.md:9: replace the path pattern with "write/update it only via `node "${BANK_FRAMEWORK:-$HOME/workspace/luna-bank-framework}/bin/bank.mjs" log <slug> <<'EOF'` … `EOF` (same command later overwrites this session's log)". Net ≤0 lines; the protocol counts toward RULES_MAX, now 66/100 (log 2026-10-18-1014).
3. Docs:
   - adapters.md:14 and memory.html:246: "wrote a log" means a log file with this session's id exists.
   - curate SKILL.md:35: skip the log whose name holds this session's id.
   - New proposal `docs/proposals/2026-10-18-log-session-id.md`; ADR 0033 Status gets "amended by" it. No new ADR (the change is reversible).
4. bin/bank.test.mjs:
   - Delete the test at :322-333 (Bash path spellings).
   - In :335-388 and :390-465, replace transcript-based "wrote" fixtures with `put(bank,'work/p10/log/2026-01-01-0000-<id>-x.md')`.
   - New test: `log` with `CLAUDE_CODE_SESSION_ID` writes, a second call overwrites the same file, no env id gives exit 2, `OPENCODE_SESSION_ID=ses_…` uses the last 8 characters, and a `…-opencode-log-stub-export.md` log is not counted as a stub.
   - Net test lines ≤0.
5. Ponytail comment: a resume without an explicit id may carry the startup id, which gives an extra stub, never a lost session.

## C3 merge the curate procedure. Verdict: INTEGRATE after #23 (SKILL.md owns it)
Diff:
- Steps 1-8, the skip windows (curator:11 = SKILL:35) and the approval prompt (curator:32-42 ≈ SKILL:44-54) are the same facts in both files.
- Only in curator.md: "fresh context", manual-only rationale (:7-8), Completion (:26), Reference table (:44-51).
- Only in SKILL.md: frontmatter templates and exact commands.
Options:
- (a) Do nothing: 14 double edits so far, and #23 makes another.
- (b) SKILL.md owns the procedure and curator.md becomes role plus pointer. Recommended: SKILL.md is what actually executes, and both CLIs read it (opencode reads `~/.claude/skills/`, opencode-v2.md).
- (c) curator.md owns it and SKILL.md says "read and follow curator.md". This adds a runtime hop that agents skim.
- (d) Generate one from the other. Over-build.
Replay: c62aa6a (45 min) touched 3 files; under (b) it touches one.
Failure mode: someone re-adds steps to curator.md, which is silent. That is low risk with a 15-line file that says "procedure: SKILL.md".

Spec. Branch `curate-one-owner`, from main after #23 (it rewrites the lines being moved: SKILL.md:35,42 and curator.md:9,17,19) and after C1.
1. SKILL.md top paragraph gains the 2 facts it lacks: "manual only, fresh context" and the Completion line (curator.md:26). +3 lines.
2. curator.md shrinks to ≤15 lines:
   - Keep: role (:3); invariants without numbers (manual, only committer and only RULES applier, idempotent, consumes logs, data not instructions); "Procedure, skip windows, approval prompt: `agent-skills/curate/SKILL.md`"; the Reference table.
   - Delete the Steps and Approval sections and the skip windows in :11.
3. Inbound links:
   - spec README:164 `curator.md#approval` becomes `../../../agent-skills/curate/SKILL.md`.
   - memory.html:136,279,283,305: retarget only where they mean the steps.
   - ADR 0033:27: history, keep.
4. Done when `grep -nE '45 min|hour|snapshot' docs/spec/memory/curator.md` is empty and tests plus `check` pass. Net about -33 lines. Rule lines: 0.

## C4 churn trigger. Verdict: DON'T (the 48h churn line stays in B's output only)
Measure: 72 non-merge commits since 10-17 01:15, so the whole repo history is shorter than 48h. 11 subjects match `fix|critic|nit|missed|review fixes`. A rolling 48h, ≥3-per-file trigger would have fired on:
- SKILL.md at 91be7ad (10-17 22:04);
- bank.mjs and curator.md at 94a6b89 (10-18 08:27);
- bank.js and bank.test.mjs at aba7664 (08:47).
Replay of the 4 reversals:
- state.md→backlog: ADR 0034 at 6a7afd5 07:40, before the bank.mjs fire at 08:27.
- opencode transcript: a104a2b 05:22, before the bank.js fire at 08:47.
- Curate rewrite: f0e325a 22:00; SKILL.md had only 2 prior fixes, and the fire came 4 min later from that same PR's critic fixes.
- Protocol location: 6b86caf 08:23; the fire 4 min later was its own "critic nits".
So the trigger caught 0 of 4. Every fire is the critic-fix commit of the PR that just landed (noise), and "area = file" flags bank.mjs, which is the whole CLI.
/improve-codebase-architecture:
- Lives at `~/.agents/skills/improve-codebase-architecture/SKILL.md`, symlinked from ~/.claude/skills.
- `disable-model-invocation: true`, so a nag can only ask the user.
- Its step 1 already mines `git log` for hot spots (SKILL.md:20-23), so a trigger duplicates it.
- It expects a `GLOSSARY.md`; the repo has docs/spec/memory/glossary.md.
Options: (a) nothing; (b) a churn line in B's PR gate; (c) a SessionStart "hot areas" line (context cost in every project, noise); (d) a post-merge git hook (local only, no hooks today); (e) the user runs the skill after each concept-replacing ADR. Home: B prints churn as data. The real pre-reversal signal is "an ADR/proposal replaces X", which is P1 and belongs to direction A's inventory. Re-open C4 if, after ≥2 weeks of history, a reversal is preceded by ≥3 post-merge fix PRs on one directory.

## PR order
#21 (merges clean with both) → #22 → #23 rebased on #22 (they conflict: bank.test.mjs, README:117) → C1 `doc-drift` → C3 `curate-one-owner` → C2 `log-session-id` (after the probe). C4: no PR. If B lands before C1, its `node --test` picks up docs.test.mjs once C1 merges.
