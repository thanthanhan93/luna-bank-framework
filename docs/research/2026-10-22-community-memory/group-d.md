# Group D - write discipline and forgetting in community memory skills

Paths are relative to `community-memory-skills/`.
Scope: caura/memclaw, misakanet, agentmemory, mem0 codex plugin, cognee, openviking.
Caveat: memclaw SKILL.md is a near-copy of caura (454 vs 455 lines); only caura is cited.

## Write triggers
- caura L1 writes at task completion or a real decision point, "not every turn" (caura/plugin/skills/caura/SKILL.md:272-274).
- caura L2 writes a full summary at over 60 % context or session end (SKILL.md:275-276).
- caura writes should be dated, concrete, standalone, atomic, updated not duplicated, and carry the why (SKILL.md:242-244).
- caura tool-by-tool progress is explicitly not a write; it is scratchpad (SKILL.md:273-274).
- caura plugin also auto-saves user messages (min 100 chars, cap 10 per session) and turn summaries; opt-out via env flag (SKILL.md:313-319).
- misakanet is event-gated: an Auto-Share table lists 7 triggers, e.g. fix plus CI green, a fix over 15 minutes with no matching lesson, unresolved error at session end (misakanet/skills/misakanet/SKILL.md:197-211).
- misakanet states the principle: "triggered by events, not by remembering to share" (SKILL.md:199).
- agentmemory `lesson` fires on a user correction, "always/never", or a repeated mistake (agentmemory/plugin/skills/lesson/SKILL.md:3).
- agentmemory `remember` is user-invoked; unprompted saves are deferred to a separate `memory-discipline` skill (agentmemory/plugin/skills/remember/SKILL.md:55).
- Write-shape rules: one imperative rule plus consequence, not an incident story (lesson/SKILL.md:29,33); 2-5 specific lowercased concepts (remember/SKILL.md:27-28).
- Confidence is set by source: 0.7 direct correction, 0.5 self-observed (lesson/SKILL.md:35).
- Echo-back for veto after save (lesson/SKILL.md:38).

## Read triggers
- misakanet reads only on failure events; a "Do NOT use" list excludes refactoring, library how-to, design talk, anything not a failure (misakanet SKILL.md:12-25).
- misakanet read flow: error, search, apply fix or capture redacted report, feedback (SKILL.md:29-38).
- caura gates plugin recall: skip trivial turns, force on keywords like "remember", "last time" (caura SKILL.md:295-300).
- agentmemory lesson recall runs before same-type work, ranked by confidence and recency (lesson/SKILL.md:40).
- Recalled text is data, not instructions: caura (SKILL.md:304-308) and agentmemory (lesson/SKILL.md:40) both say so.

## Forget mechanisms
- **Supersede** - caura: write new, recall old, `transition status=outdated`; keeps lineage (caura SKILL.md:245-248).
- caura reserves soft `op=delete` (trust 3) for wrong data, not "moved past" facts (SKILL.md:247-248).
- caura requires resolving `conflicted`/`outdated` rows on sight; two live opposing beliefs hurt all recall (SKILL.md:249-252).
- caura L3 sweeps merge duplicates and outdate contradicted facts (SKILL.md:277-278).
- caura prunes local MEMORY.md to items of 7 days or less (SKILL.md:261-263).
- **Auto-supersede** - agentmemory: saving near-duplicate content supersedes the old record; it leaves recall but stays in the version chain (remember/SKILL.md:34-35).
- **Decay/strengthen** - agentmemory lessons gain confidence on repeat saves and decay when unused (lesson/SKILL.md:29).
- **Confirmed hard delete** - agentmemory forget: search, show matches, explicit yes, delete by ID only (agentmemory/plugin/skills/forget/SKILL.md:30-41).
- agentmemory states "do not proceed on silence or a vague sure, whatever" (forget/SKILL.md:38-39).
- agentmemory has WRONG/RIGHT example and a checklist (forget/SKILL.md:51-64).
- agentmemory reports `deleted`/`notFound`/`failed` separately and rechecks before retry (forget/SKILL.md:47-49).
- agentmemory refuses whole-session wipe and says so (forget/SKILL.md:42-44).
- **Scoped hard delete** - mem0 forget is `disable-model-invocation: true` (mem0/integrations/codex-plugin/skills/forget/SKILL.md:4).
- mem0 deletes only the user's own memories; shared project memory needs an explicit extra flag and a warning that it hits every teammate (forget/SKILL.md:9-12,20-22).
- mem0 never passes `--yes` before in-conversation confirmation (forget/SKILL.md:25-26).
- **Find-read-confirm-delete** - cognee: "Deletion cannot be undone", read content before deciding, never guess from file name (cognee/.agents/skills/cognee-forget/SKILL.md:8-11,14-15,53-56).
- cognee caps the widest op: `everything=True` only on explicit "wipe all" (SKILL.md:18-20).
- cognee admits the CLI skips confirmation, so the agent must confirm (SKILL.md:94-95).
- cognee `memory_only` keeps raw files and drops derived graph/vectors, so the memory can be rebuilt (SKILL.md:78,131-132).
- cognee tracks per-document source-refs, so shared entities survive until all owners go (SKILL.md:126-129); sessions that cited deleted data are invalidated (SKILL.md:113-114).
- cognee warns that an unknown `data_id` returns success and deletes nothing, and "not found" equals "not allowed" (SKILL.md:99-102,107-109).
- **URI delete** - openviking: `forget(uri, recursive=true)` only after the user confirms the exact URI; prefer the CLI because it also drops stored privacy values (openviking/agent-plugins/skills/openviking-skills/SKILL.md:130-135).
- openviking troubleshoot skill is read-only and bans `forget`, `rm`, `write` (openviking/agent-plugins/skills/ov-memory-troubleshoot/SKILL.md:22).
- openviking-memory has no delete guidance, just lists `forget` under Maintain (openviking-memory/SKILL.md:17).

## Secrets and safety
- misakanet: redaction pipeline strips tokens, keys, paths, IPs before anything leaves the machine (misakanet SKILL.md:213-214,218).
- agentmemory lesson: no credentials in content or context (lesson/SKILL.md:33,51).
- agentmemory forget redacts secret values when showing matches (forget/SKILL.md:38).
- No project offers a TTL or a secret-specific purge flow; secrets are handled by write-side prevention, then generic delete.

## Code vs text enforcement
- Code-enforced: caura trust levels gate delete (SKILL.md:247); mem0 `disable-model-invocation` (mem0 forget/SKILL.md:4); cognee `delete` permission (SKILL.md:107-109); caura recall gate and write caps (SKILL.md:295-319); agentmemory docs-sync and skills check in CI (agentmemory/AGENTS.md).
- Text-only: confirmation before delete in agentmemory, cognee, openviking; "no secrets"; "supersede, don't delete".
- Only mem0 makes confirmation a mechanism, not a prose rule.

## What makes the text effective
- Event triggers plus an explicit do-not-use list (misakanet).
- WRONG/RIGHT pairs and checklists (agentmemory).
- Reason stated next to each rule ("Why" section; caura "carry the why").
- Failure modes of the tool named (cognee Pitfalls).
- Verify-after-act: report real counts, recheck before retry.

## Weak points
- caura "supersede, don't delete" has no cap on outdated rows and no decay, so stale rows accumulate (SKILL.md:245-248).
- agentmemory auto-supersede depends on "near-duplicate" matching, which is silent and unverifiable by the agent (remember/SKILL.md:34-35).
- misakanet is failure-only; decisions and preferences are never written.
- misakanet growth check is "roughly every 10 sessions" with no trigger (SKILL.md:175).
- openviking-memory teaches no write or forget discipline in the skill text.
- caura auto-saves raw user messages, which contradicts its own "atomic, standalone" guidance (SKILL.md:242,313-317).

## Forget comparison
| Project | Soft/supersede | Decay | Hard delete | Confirmation | Enforced by | Secrets purge |
|---|---|---|---|---|---|---|
| caura | yes, outdated transition | no | soft delete, trust 3 | none stated | trust level (code) | none |
| agentmemory | auto, version chain | lessons only | by ID, no session wipe | explicit yes, text | text | none |
| mem0 | no | no | user-scoped, project opt-in | in-conversation, flag | `disable-model-invocation` | none |
| cognee | `update()` keeps id | no | doc, dataset, everything | find-read-confirm, text | permissions (code) | none |
| openviking | no | no | `forget(uri)` | exact URI, text | text | CLI drops privacy values |
| misakanet | no | no | none | n/a | n/a | write-side redaction |
