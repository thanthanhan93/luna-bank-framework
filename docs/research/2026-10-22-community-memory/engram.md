# engram memory skill - instruction-design analysis

Source: community-memory-skills/engram/plugin/claude-code/skills/memory/SKILL.md (S), commit 41f1254.
Hook code read from /tmp/cms-src/engram/plugin/claude-code (H).

## 1. Write
- Trigger: "Call `mem_save` IMMEDIATELY and WITHOUT BEING ASKED" (S:24).
- Event list in 4 groups: decisions/conventions (S:26-30), completed work (S:32-36), discoveries (S:38-42), user confirm/reject/preference (S:44-49).
- Confirmation phrases are enumerated, "or the equivalent in the user's language" (S:45-47).
- Even a decision the agent proposed counts once the discussion ends in a clear direction (S:49).
- Store: one MCP store (engram server, SQLite+FTS5 per S:77), scope `project` | `personal` | `global` (S:57).
- Format: title "Verb + what" (S:55), type enum of 7 (S:56), optional `topic_key` like `architecture/auth-model` (S:58), content What/Why/Where/Learned (S:59-63).
- Upsert: same `topic_key` updates instead of creating (S:68); unsure key means call `mem_suggest_topic_key` first (S:69); known ID means `mem_update` (S:70).
- Session close: `mem_session_summary` with 6 fixed headings, "NOT OPTIONAL" (S:89-112).
- Secondary: a "## Key Learnings:" numbered section at task end (S:118-131).

## 2. Read
- Explicit recall: "remember", "recall", "what did we do", "how did we solve", any language, or references to past work (S:74-75).
- Order: `mem_context` (cheap) then `mem_search` (FTS5) then `mem_get_observation` for full text (S:76-78).
- Non-question triggers (S:80-83): starting work that may have been done before; a topic with no context; the FIRST message mentions project/feature/problem, so search with its keywords before replying.
- Post-compaction (S:134-141): 1 `mem_session_summary` with the compacted summary, 2 `mem_context`, 3 only then continue.
- Code also pushes context at start: SessionStart fetches `/context?...compact=1&pinned=20&max_bytes=16384` (H session-start.sh:164).

## 3. Forget / supersede
- No delete or forget rule in S; notes.md says "Forget: none in skill".
- Supersede is only the `topic_key` upsert (S:68) and `mem_update` (S:70).
- Tool list names `mem_pin`, `mem_unpin`, `mem_review`, `mem_judge`, `mem_compare`, `mem_doctor` (S:16-20) but no rule says when to use them.
- The PreToolUse matcher also lists `mem_delete` and `mem_merge_projects` (H hooks.json), absent from S.

## 4. Code vs text
| Behaviour | Enforced by |
|---|---|
| Server start, session create, git-chunk import | code (H session-start.sh:4-8) |
| Protocol text + memory context injected each start | code (H session-start.sh:177-228) |
| Tool loading on first prompt ("CRITICAL FIRST ACTION") | code (H user-prompt-submit.sh:79) |
| Save nudge: >=15 min since last save, per-session debounce 900s | code (H user-prompt-submit.sh:538-548, 782) |
| Compaction recovery: summary then context | code re-states S (H post-compaction.sh:122-124) |
| Subagent output sent to passive capture | code, async (H subagent-stop.sh:27) |
| Session end closure | code (H session-end.sh:30-38) |
| `session_id` bound to Claude's id before write tools | code (S:145-148; PreToolUse hook) |
| When to save a decision, what to search, summary content | text only |
- Text admits the limit: capture "does not guarantee storage" (S:121-123).
- Text delegates lifecycle to code: "SessionEnd hook owns lifecycle closure" (S:113-114).

## 5. Writing technique
- Size: 154 lines, 1127 words (wc).
- Frontmatter description is itself a trigger: "ALWAYS ACTIVE ... Do NOT wait for the user to ask" (S:3).
- Heavy caps imperatives: REQUIRED, IMMEDIATELY, MUST, NOT OPTIONAL (S:22, 24, 112).
- Triggers are events ("After X"), not abstract goals; each is a short noun phrase.
- Self-check as a quotable question run "after EVERY task" (S:51-52).
- Examples: title examples (S:55), topic_key example (S:58), Key Learnings example (S:125-129).
- Consequence stated for the critical steps: "next session starts blind" (S:112), "everything ... is lost" (S:141).
- Fixed templates (summary headings, What/Why/Where/Learned) make output uniform.
- Hooks repeat the key rules at the moment of need (post-compaction, nudge), so the text need not carry them alone.

## 6. Weak points
- Trigger list is broad with no skip list (notes.md): risk of noisy, low-value saves and a growing store.
- No forget, expiry, conflict or contradiction rule; stale observations persist, `topic_key` is optional ("recommended").
- Two parallel save paths (`mem_save`, passive Key Learnings) add confusion, and the section does not guarantee storage (S:121).
- Tool list is long (18 names, S:16-20) with no usage guidance for most.
- Mixed host concerns in one file (session binding, setup repair, S:143-154) cost tokens every load.
- Save-on-every-task plus session summary plus nudges: token and latency cost; the nudge exists because the text alone is not reliably followed.
- Hook scripts are large (user-prompt-submit.sh 804 lines) for Windows/timeout edge cases: enforcement complexity.
- Hard-coded recall trigger on the first message may search before it is useful.

## Top transferable lessons
- Enumerate user confirmation phrases as save triggers (S:44-49).
- Self-check question after every task (S:51-52).
- Upsert by stable key with a suggest-key helper (S:65-70).
- Fixed post-compaction order, backed by a hook (S:134-141; H post-compaction.sh:122).
- Backstop the text with a timed, debounced nudge (H user-prompt-submit.sh:538-548).
