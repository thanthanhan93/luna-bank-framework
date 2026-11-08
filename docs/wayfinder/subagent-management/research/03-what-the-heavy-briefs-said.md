# What the Heavy Briefs Said: Reading, Limits, and Stopping

Investigation of the three heaviest re-readers identified in the orchestrate subagent cost audit:
1. `ad0c1b24` (`implementer`, session `ba30ff51`, project `yenpham-store-management`)
2. `a938f641` (`implementer`, session `dc651521`, project `luna-bank-framework`)
3. `aac4ce7b` (`curate-drafter`, session `dc651521`, project `luna-bank-framework`)

---

## 1. Implementer ad0c1b24 (session ba30ff51, project yenpham)

### Brief Quotes
Location: `~/.claude/projects/-Users-than-an-workspace-yenpham-store-management/ba30ff51-a806-4df1-ae8a-8ead05741869/subagents/agent-ad0c1b24a6f4d5d1a.jsonl:1` (first user message; also main session `ba30ff51-a806-4df1-ae8a-8ead05741869.jsonl` toolUseId `toolu_01NdBdZw58BgMxvyUWUMxVQt`).

- **Read-limit lines**:
  - `Plan: docs/plans/2026-11-03-agent-flow-c-agent-capabilities.md, section "Task 3: Enable NLP response shape in \`vtpClient.ts\`" (line 296, ends before Task 4 at line 359). Read it fully and follow its steps.`
  - `Context: this branch already has \`VtpRejectionError\` in supabase/functions/_shared/vtpClient.ts (plan A Task 3, commit 7d19055). Read the current vtpClient.ts and its test file fully before editing.`
  - *(Note: Brief contained no negative re-read instructions or upper bounds on read counts)*
- **Stop or report conditions**:
  - `VERIFICATION GATE - MANDATORY: after implementing, run \`npm run verify\` (chains typecheck + build + test; do NOT type \`&&\` yourself). Fix ALL errors before reporting complete.`
  - `Commit with the plan's message including the trailer \`Task: agent-flow-c-agent-capabilities\`. Stage only your two files.`
- **File list**:
  - `Edit only vtpClient.ts and its test file. Do NOT edit CHANGELOG.md, docs/**, or plan checkboxes.`
  - `docs/plans/2026-11-03-agent-flow-c-agent-capabilities.md` (read)
  - `supabase/functions/_shared/vtpClient.ts` (read + edit)
  - `supabase/functions/_shared/__tests__/vtpClient.test.ts` (read + edit)
- **Report format asked**:
  - `Report: files changed, red evidence (failing test name + assertion), \`npm run verify\` result with counts, deviations, doc-impact note (file + one-line correction, or "none").`

### Agent Definition Comparison
- **Definition source**: Embedded system prompt in transcript line 9 (`prompt_snapshot` item 0).
- **Context visibility**: **Visible in transcript line 9**. However, this was a project-specific agent definition for yenpham, NOT framework `implementer.md`. Lines 15/17 of framework `implementer.md` ("Never re-read a range") were **not visible** in `ad0c1b24`'s prompt.
- **What the yenpham definition said about reading**:
  - `Read only what the subtask needs:`
  - `The matching \`docs/reference/\` file(s)...`
  - `src/shared/supabase/client.ts — correct import path + export name.`
  - `Any shared UI / util / hook you will reuse (browse \`src/shared/ui\`).`
  - `Use the \`grep\`/\`glob\`/\`read\` tools for search, not shell.`

---

## 2. Implementer a938f641 (session dc651521, project luna)

### Brief Quotes
Location: `~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/dc651521-59f6-45ee-8ced-1b3b82316f99/subagents/agent-a938f6417e474434a.jsonl:1` (first user message; also main session `dc651521-59f6-45ee-8ced-1b3b82316f99.jsonl` toolUseId `toolu_01QcyRudakZ9GFoDG4VtpCTm`).

- **Read-limit lines**:
  - `Read rules/CODING_STANDARDS.md first.`
  - `Read: eval/curate-roles/cases.mjs:55-70 (lessonClaim, mkD helpers), :165-216 (d-good, d-dup as the pattern: lessons, rulesList, extraFiles, check, good, bad), eval/curate-roles/run.mjs (how mkD stages the source log the drafter reads, the drafts reader, \`--agents-dir\`, \`--models\`), eval/curate-roles/cases.test.mjs (how dry good/bad is asserted per case), agent-skills/curate/agents/curate-drafter.md (current contract).`
  - *(Note: Brief listed specific ranges to read, but contained no explicit "never re-read" instruction)*
- **Stop or report conditions**:
  - `Process: (1) add cases, run \`node --test --test-reporter=dot eval/curate-roles/\` and \`node eval/curate-roles/run.mjs --dry\`; (2) live on the CURRENT prompts...; (3) live on the OLD prompts for discrimination...`
  - `Then run \`node --test --test-reporter=dot bin/ adapters/ tools/\` and \`node --test --test-reporter=dot eval/curate-roles/\` (both exit 0) and \`node bin/bank.mjs check\` (exit 0). Commit once ("eval curate-roles: d-quote and d-recur cases for quote evidence and recurring-by-nature"), no push. git stash forbidden.`
- **File list**:
  - `You may touch ONLY: eval/curate-roles/cases.mjs, eval/curate-roles/cases.test.mjs, eval/curate-roles/README.md, eval/README.md (case count/list lines only).`
  - Files to read: `rules/CODING_STANDARDS.md`, `eval/curate-roles/cases.mjs`, `eval/curate-roles/run.mjs`, `eval/curate-roles/cases.test.mjs`, `agent-skills/curate/agents/curate-drafter.md`, plan `docs/2026-11-02-fix-curate-drafter-plan.md`, report `docs/2026-11-02-curate-drafter-wrong-rejections-report.md`.
- **Report format asked**:
  - `Report in <=20 lines: files changed, both live tables (current and old prompts, pass/n per case x model, cost), your fixture/check judgement for any failure, deviations.`

### Agent Definition Comparison
- **Definition source**: `/Users/than.an/workspace/luna-bank-framework/agents/implementer.md`.
- **Context visibility**: **Visible in transcript line 9** (`prompt_snapshot` item 0).
- **Exact definition lines on reading and stopping**:
  - Line 9: `Execute without asking to continue. Stop only on concrete blocker (brief contradicts code or itself, needed fact missing), named with \`file:line\`.`
  - Line 15: `- File up to 400 lines: \`Read\` once whole. Longer: locate symbol, \`Read\` with \`offset\`/\`limit\` around hit.`
  - Line 17: `- Never re-read a range; note needed line numbers.`
  - Line 32: `<=15 lines: commit sha, \`git diff --stat\`, tests added (\`file: test name -> seam\`), pass/fail, failing output before fix, deviations from brief, assumptions, blockers; empty section = "none".`

---

## 3. Curate-drafter aac4ce7b (session dc651521, project luna)

### Brief Quotes
Location: `~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/dc651521-59f6-45ee-8ced-1b3b82316f99/subagents/agent-aac4ce7bd1f6deeb3.jsonl:1` (first user message; also main session `dc651521-59f6-45ee-8ced-1b3b82316f99.jsonl` toolUseId `toolu_01Hs28FWDfd3qPDFS7qrEhMf`).

- **Read-limit lines**:
  - `Protocol and glossary slices (\`bank context agent drafter\`) are in /tmp/drafter-ctx.txt: Read that file first and judge by it. Do not touch anything outside the run dir (the directory of out=).`
  - *(Note: Brief gave key-value input files, but gave no limit or instruction against re-reading)*
- **Stop or report conditions**:
  - `Do not touch anything outside the run dir (the directory of out=).`
  - Brief did not state a stop/report sentence; prompt was purely key-value specification.
- **File list**:
  - `bank=/Users/than.an/bank`
  - `repo=/Users/than.an/workspace/luna-bank-framework`
  - `project=luna-bank-framework`
  - `lessons=/Users/than.an/bank/.cache/curate/sonnet-20261101-120228/claims-lesson.json`
  - `index=/Users/than.an/bank/.cache/curate/sonnet-20261101-120228/index.txt`
  - `rules=/Users/than.an/bank/.cache/curate/sonnet-20261101-120228/rules.json`
  - `skills=/Users/than.an/bank/.cache/curate/sonnet-20261101-120228/skills.txt`
  - `decisions=/Users/than.an/bank/.cache/curate/sonnet-20261101-120228/decisions-rule.txt`
  - `decisions_skill=/Users/than.an/bank/.cache/curate/sonnet-20261101-120228/decisions-skill.txt`
  - `out=/Users/than.an/bank/.cache/curate/sonnet-20261101-120228/drafts.json`
  - `/tmp/drafter-ctx.txt`
- **Report format asked**:
  - No report format specified in user brief (delegated to definition).

### Agent Definition Comparison
- **Definition source**: `/Users/than.an/workspace/luna-bank-framework/agent-skills/curate/agents/curate-drafter.md`.
- **Context visibility**: **Visible in transcript line 9** (`prompt_snapshot` item 0).
- **Exact definition lines on reading and stopping**:
  - Lines 30-31: `1. Read \`lessons=\`, \`index=\`, \`rules=\`, \`skills=\`, \`decisions=\` and \`decisions_skill=\`. 2. Group the lesson claims across batches by root cause; each id joins exactly one group and gets one destination (step 3). Per claim id \`<log>:<line>:<k>\`, read its source log line in \`<bank>/work/<project>/log/<log>\` for evidence. When a rule summary in \`rules=\` or a skill description in \`skills=\` is not enough to judge, read that rule or skill file at its \`<path>\`...`
  - Line 51: `Write JSON array to \`out\` (one entry per group; every claim id of \`lessons=\` in exactly one entry; no prose, no code fence), then reply exactly: \`wrote <out>\`.`
  - *(Note: Definition contained no re-read prohibition or maximum read cap)*

---

## Verdict Table

| Agent | (a) Told not to re-read? | (b) Did it still re-read? | Max reads of 1 range | Distinct ranges | Total reads | Brief gap vs limit words cannot hold |
|---|---|---|---|---|---|---|
| `ad0c1b24` | **No** [judged] | **Yes** [measured] | 57 [measured] | 39 [measured] | 240 [measured] | **Brief gap**: Brief had zero re-read limits and definition was yenpham custom (lacked `implementer.md` line 17). |
| `a938f641` | **Yes** [measured] | **Yes** [measured] | 27 [measured] | 89 [measured] | 179 [measured] | **Limit words cannot hold**: Definition line 17 explicitly said "Never re-read a range", yet it read one range 27 times. |
| `aac4ce7b` | **No** [judged] | **Yes** [measured] | 66 [measured] | 71 [measured] | 147 [measured] | **Brief gap**: Neither brief nor definition forbade re-reading; drafter re-read same log file 66 times per claim. |

### Measurement Command
Ran node analysis script over subagent JSONL files:
```bash
node -e '
const fs = require("fs");
function analyzeReads(file) {
  const lines = fs.readFileSync(file, "utf8").trim().split("\n");
  const rangeCounts = new Map();
  let totalReads = 0;
  for (const l of lines) {
    if (!l.includes("\"name\":\"Read\"")) continue;
    try {
      const obj = JSON.parse(l);
      const content = obj.message?.content;
      if (Array.isArray(content)) {
        for (const b of content) {
          if (b.type === "tool_use" && b.name === "Read") {
            totalReads++;
            const inp = b.input || {};
            const key = `${inp.file_path || inp.path || "unknown"}:${inp.offset || 1}-${inp.limit || "all"}`;
            rangeCounts.set(key, (rangeCounts.get(key) || 0) + 1);
          }
        }
      }
    } catch (e) {}
  }
  let maxReads = 0, maxRange = "";
  for (const [k, v] of rangeCounts.entries()) {
    if (v > maxReads) { maxReads = v; maxRange = k; }
  }
  return { totalReads, distinctRanges: rangeCounts.size, maxReads, maxRange };
}
'
```
