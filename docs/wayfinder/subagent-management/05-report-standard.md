---
label: wayfinder:grilling
status: resolved
priority: 2
assignee:
blocked-by: [01-do-subagents-read-global-claude-md.md, 03-what-the-heavy-briefs-said.md]
---
# Report standard

## Question

What one standard does every subagent report follow, and how does main decide to rely on a report?

Today the length is stated four times and differently: global `~/.claude/CLAUDE.md:15` (15 lines), `orchestrate/SKILL.md:28` (15 lines), `agents/implementer.md:32` (15 lines), `agents/critic.md:28` (20 lines); `general-purpose` and `Explore` (63 runs, the research and audit work) have no definition.
Decide:
1. Is 15 lines enough for research and audit if each line is one conclusion with a pointer main can open?
2. What marks a line as measured (from a command) versus judged, so main knows which it may not carry forward unchecked?
3. What does main do before relying on a report: open one cited line, re-run one command, or neither, per agent type?
4. Where the standard lives so the agent sees it (answer of [Do subagents read global CLAUDE.md](01-do-subagents-read-global-claude-md.md)).

The change replaces the four length lines with one; it adds no per-type exception.
Evidence: audit section "Corrections to the reading agents".

## Resolution

User 2026-11-05.
- **Where the standard lives:** in each agent file (`researcher`, `implementer`, `critic`), as its own Return section. No line is added to global `~/.claude/CLAUDE.md`. Reason: agent files run on Claude Code and opencode, sit in the repo, and every agent that has one reads it (transcripts of `implementer`, `critic`, `curate-drafter`, `luna-bank:researcher`: global and project CLAUDE.md both present). `Explore` reads neither (4 transcripts, string count; small sample).
- **What an agent returns:** at most 15 lines for all three types, each line one conclusion with a pointer main can open. Each type keeps its own frame: researcher ANSWER/FINDINGS/UNVERIFIED/SOURCES; implementer commit sha, diff stat, tests, pass/fail, deviations, blockers; critic VERDICT/INVENTORY/findings.
- **What an agent does not return:** no pasted code (use `file:line`); a claim without evidence goes to UNVERIFIED; no account of the journey. `implementer` adds: no report file, the result is the final message.
- **File writes:** `researcher` and `critic` stay read-only (`disallowedTools` unchanged). Detail beyond 15 lines: a second run, or the `research` skill.
- **`general-purpose` and `Explore`:** no agent file for now; they follow the brief rule at `subagent-delegation/SKILL.md:13`. After the definitions land, re-run `2026-11-04-orchestrate-audit-measure.mjs.txt`; create an agent file for `general-purpose` if it still does research or audit work.
- **Lines to change after the proposal is approved:** `agents/researcher.md` (add Return section), `agents/implementer.md:31-32` (keep frame, add two not-returned items), `agents/critic.md:28` (20 to 15, add three items), `agent-skills/orchestrate/SKILL.md:28` (delete).
- **Not checked:** whether opencode loads global CLAUDE.md for subagents or injects a no-report-file note; the community finding that Claude Code blocks `report*.md` names comes from issues #44657 and #101519, not a run here.
