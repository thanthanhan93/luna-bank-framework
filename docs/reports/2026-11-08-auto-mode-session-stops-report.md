# Auto-mode session stops: who caused them

User goal: "kiểm tra các session dùng auto-mode xem các agent có làm tròn việc, lỗi mà cứ dừng lại là do người dùng hay do agent" + "phân tích + discuss + proposal cải thiện".

## Method

- Sessions: the 29 Claude Code transcripts under `~/.claude/projects/*/` with a `/auto-mode` invoke (2026-10-31 to 2026-11-08), excluding `/private/tmp/automode-smoke-*`.
- S07 is not a run (the invoke is a quote inside a tool result); S29 is this session. 27 runs remain.
- Script `/tmp/automode-audit/extract.mjs` cut each transcript into a digest of stop points after the invoke: agent text before each human message, interrupts, tool denials, classifier denials.
- Four researchers (sonnet) classified every stop against `agent-skills/orchestration/auto-mode/SKILL.md`, using the brief at `/tmp/automode-audit/brief.md`. Their reports are pasted verbatim under `## Researcher reports`.
- The main session checked two patterns by script: background waits (`/tmp/automode-audit/stall-check.mjs`) and context warnings.

## Did the agents finish?

Yes, in most runs.
- Done with an open PR: 20 of 27 (S01-03, S05, S06, S08, S09, S11-13, S16-18, S20-23, S25-27).
- Legal Idea-phase stop with a report: 4 (S04, S10, S14, S24).
- Unfinished: 3.
  - S15 misread the dictated word "jev" and the user abandoned the run.
  - S19 handed off before the redesign round.
  - S28 was still mid-run, after a wrong Orca dispatch.

## Who caused the stops

| Cause | Stops (approx.) | What it is |
|---|---|---|
| User | ~100 | Follow-up questions after the final report, new scope, review-depth changes, `/goal`, `/handoff`, `/wayfinder`, interrupts while the agent was in contract |
| User waiting on a background agent | 18 checked | The agent ended its turn with a progress line while a subagent ran. In all 18 the user asked for status before any notification arrived (gap 0.1-45 min). This is working as designed (`orchestrate/SKILL.md:24`, `delegate-to-subagent/SKILL.md:20`); 2 were planners running 45-60 min (S13) |
| Agent asked although auto-mode forbids it | ~20 in 11 runs | It ended the turn on a question about its own choices or an in-goal step (push, open PR, fix into PR, "đồng ý thì tôi cập nhật") |
| Agent stopped for a context handoff | 3 (S06 L926, S13 L5475, S20 L1076) | The context-check hook message preceded each stop in the 80 lines before it |
| Agent did the wrong thing | ~15 | Wrong fact from memory, misread goal, skipped step-5 review, wrong file location, wrong tool (Orca), goal narrowed |
| Agent stopped mid-run with no ask | 2 (S11 L1092, S28 L1268) | S11 waited for a merge before the next item; S28 ended after a plan fix |
| Environment | ~40 | Mostly S01, with 22 classifier-deny records (push, `gh pr merge`, worktree cleanup). In S06 the user ran the blocked pushes with `!`. Also `model_not_found` and a Stop hook that could not see `/goal`. No other run has a classifier-deny record |

## Agent-caused patterns and their instruction source

1. **Asks the user on choices it must make itself** (~20; S01, S02, S06, S08, S11, S12, S15, S19, S24, S28).
   - The sources are always-loaded global rules: `present-decisions.md` ("After the table, ask numbered questions for that problem, then wait"), `hold-until-go-ahead.md` and `pushback.md`.
   - They sit in the system prompt every turn. `auto-mode/SKILL.md:10` suspends them only in general terms ("wait-for-yes, wait-for-go-ahead and stop-for-review steps of discussion mode and other loaded rules") and is read once at invoke.
   - Asks still happen after the 11-08 04:23 fix c56d118 ("asks no follow-up questions"). Example: S24 L141 "Bạn đồng ý thì tôi cập nhật report và Todo của item." There, Idea phase step 3 says a no-file winner means record and stop.
   - S28 L942 asked because the user invoked `/wayfinder` (a grilling skill) inside the run.
2. **A context warning ends the run.**
   - `bin/feature/context-check.mjs:47` injects "Context <N>k tokens. Write bank log, then ask user to run /handoff and /clear."
   - The auto-mode Checkpoints table has no row for it, so the hook wins and the run stops below Done (S20: 8/9 tasks, no PR).
3. **Empty-goal invokes** (S08, S12 with no args; S10 with "hi").
   - With no goal there is no finish line, so the run became a discussion with asks.
   - `auto-mode/SKILL.md` has no empty-goal line. S10 handled it correctly by asking once for a goal.
4. **Wrong actions** (wrong facts, skipped review, Orca misuse).
   - These are general agent quality, not auto-mode contract gaps.
   - Out of scope here except the Orca case: the `orca-dispatch` skill fired while the feature under build was what Orca would run (S28 L1186).

## Not agent-caused, no change proposed

- **Progress-line waits.** The design is that the notification resumes the turn. Users asked before it came.
- **Classifier blocks.** These are known (`knowledge/global/claude-code-auto-mode-classifier.md`) and absent in later runs.
- **User follow-ups after the final report.**

## Researcher reports

### S01-S07

S07 is not an auto-mode run: its only invoke text is a quote inside a tool result at L324 of the audit session. Source: `/Users/than/an/.claude/projects/-Users-than-an-workspace-luna-bank-framework/56634d25-ad4e-4b52-b679-3a7843d01c79.jsonl`. I did not classify its stops.

Digest stop lines carry the user message that follows them. The skill version live in Nov 1 sessions is `09b13bc`, which has "A push or PR to the item's own branch is within the goal" at line 10. Sessions after Nov 7 got other versions.

S01 | 10-31..11-01 | Code-architecture refactor through to PRs | outcome: done, PRs #205, #206 and #209-218 merged; steps 6-8 unfinished | stops: ask-legal 4, agent-asked 4, stalled 3, user-correct 1, user-redirect 3, env ~35, run-done 1
- L119/L140 env: `model_not_found` (`tier-lead`) before work started [digest-only].
- L1214 ask-legal: PR #205 open, asks merge approval.
- L1247 agent-asked: three open questions with recommendations, "Bạn duyệt các khuyến nghị này". User: "Cho critic quyết". Contract says use thinkers.
- L1451 interrupt user-redirect: user denied a verify call on #198, said "tóm tắt đang làm gì" [digest-only].
- L1658 agent-asked: step 2b "cần bạn chốt một điểm" (split of `paths`). User: "đồng ý phương án".
- L1957 agent-asked: "Bạn cho phép push và mở PR không?" Verified: push and PR are in the goal.
- L2095/L2126/L2160 env: classifier blocked worktree and branch cleanup and push; agent handed the commands to the user.
- L2816, L2913, L4131 stalled: "Waiting for it" or "tiếp tục chờ". The user then asked "còn bao lâu?" and "h còn làm gì nữa?".
- L3519 and L4657 env: context compaction, with a summary injected.
- L4181 env: push denied by the classifier; the agent asked the user to run the push.
- L4591 user-redirect: user rejected the one-shot 7-PR creation (`gh pr create` x7). User: "làm lại" (do it again).
- L5213/L5219 ask-legal: merge approval for the whole chain.
- L5245 env: classifier blocked `gh pr merge`; the user ran it with `!`.
- L5351 user-correct: after the merge, the agent listed "Việc bạn cần làm" (claim and worktree cleanup). User: "Việc bạn cần làm là bạn làm not me". Cause is the agent plus the classifier.
- L8330 interrupt agent-asked: AskUserQuestion "giữ hay bỏ" on the parked item. L8320 shows a Stop-hook feedback message from the user's `/goal` that forced the ask. The user interrupted.
- L8439..8759: new tasks (`/archify`, PR #226, merge). Final is run-done.

S02 | 11-01 | Fix orchestrate skill from the Oct 31 audit | outcome: done, PR #240 merged | stops: run-done 1, user-correct 1, agent-asked 1
- L368 run-done: final report for PR #240. The next messages are follow-up questions.
- L468 user-correct: agent closed the backlog item and said PR #240 was "chưa merge" from memory. User: "bạn check chưa". L505: the PR was already merged, "câu đó sai".
- L505 agent-asked: "Bạn muốn tôi làm luôn không?" for own worktree removal and `bank setup`. This is borderline; deleting your own merged worktree is routine.

S03 | 11-01 | Context-limits warn-only feature | outcome: done, PR #241 merged | stops: stalled 4, user-redirect 1, user-correct 1, run-done 1
- L378, L458, L486, L561 stalled: each ended with a wait line, e.g. "Waiting on L critic". The user then asked "Session này lỗi gì", "Còn high finding nào ko" and "Kiểm tra coi sub agent kẹt gì". The cause may be a background wait not resumed [digest-only].
- L458 user-redirect: "Opencode ko có giới hạn... bỏ warning đi" (new constraint).
- L486 user-correct: the plan still held the 20000 total as a hard limit. User: "20000 chỉ warning".
- L1388 progress line ("Standards and Spec reviews are running"), then the user asked how many critic rounds. The agent ran 6 or more plan rounds, which matches the Nov 1 cap of 8.
- L1685 run-done: PR #241 open, merge approval asked.

S04 | 11-01 | List what Syzon artifacts carry over, plus action plan | outcome: idea-stop (answer-only goal) | stops: run-done 1
- L584 run-done: carry-list doc written, no repo change. Every later stop is a user follow-up question. END L757 is a conclusion.

S05 | 11-01..11-02 | Guard engine plan, implement, PR | outcome: done, PR #252 merged, PR #259 open awaiting merge | stops: stalled 4, env 3, user-redirect 5, ask-legal 2
- L838 stalled: "Planner is still running ... I'll wait". User: "kiểm tra xem planner ra sao".
- L884 env: planner hit the 32k output cap, then re-split. Source: `model_not_found` `tier-2` at L1808, also env.
- L2310 stalled: "Critic M is still running". L4776 stalled: "Còn chờ báo cáo của code-review". The user nudged both times ("Kiểm tra xem review bị sao", "đang ở phase review?").
- L2716 user-redirect: "ok dừng review sau round 4" (user cut review short).
- L3952 interrupt: user interrupted a parallel spawn of tasks 19 and 22. Reason unclear.
- L5331 ask-legal: merge approval for #252 and #259. User-redirect: "phải thêm review vì bạn mới chạy 1 vòng".
- L5915 ask-legal plus user-redirect: "thêm 1 vòng review độc lập nữa".
- L6879 stalled: "lỗi gì mà lâu vậy" (slow) [digest-only].
- L7789 interrupt user-redirect: the user undid the branch rewrite. The agent stopped at L7853 because the branch had been reset.
- L8057 onward: split-off PR #265, ticket housekeeping, "end session" (run-done).

S07 | 11-04 | Not an auto-mode run | invalid invoke | stops: n/a

## Patterns
**1. agent-asked, 5 stops.**
- Sessions: S01 L1247, L1658, L1957, L8330; S02 L505.
- Instruction source: `09b13bc:agent-skills/auto-mode/SKILL.md:10` already allows push and PR. The "ask numbered questions then wait" behaviour matches the present-decisions rule in the loaded global context, but I did not open that file [digest-only]. L8330 came from a Stop-hook feedback message at L8320 (observed).
- Representative: "Bạn cho phép push và mở PR không?"

**2. agent-stalled, about 11 stops.**
- Sessions: S01 L2816, L2913, L4131; S03 L378, L458, L486, L561; S05 L838, L2310, L4776.
- Instruction source: none found. It looks like the agent ends its turn on "waiting for agent" and background notifications do not resume it, but I did not verify that.
- Representative: "Kiểm tra coi sub agent kẹt gì".

**3. user-correct, 3 stops.**
- S02 L468: the agent claimed "PR chưa merge" from memory, and it had merged.
- S03 L486: the agent kept a 20000 hard limit.
- S01 L5351: the agent handed work back to the user after a classifier block.
- Instruction source: none found.
- Representative: "Việc bạn cần làm là bạn làm not me".

**4. env, not agent-caused.**
- The classifier denied about 30 actions in S01: push, `gh pr merge`, worktree deletion, backlog edits. This forced user-run `!` commands.
- `model_not_found` hit `tier-lead` and `tier-2`.
- Context compaction happened twice in S01.

**5. user-redirect and review depth.**
- In S05 the user asked for more review rounds twice and for fewer once, so the one-round review default did not match what the user wanted.
- In S03 the user asked about review cost.

**Overall:** every run reached a legal Done (PR open or an answer-only stop). Only S01 stopped on an unresolved block, the parked item (L8330, Stop-hook driven).

SOURCES: `/tmp/automode-audit/brief.md`, `/tmp/automode-audit/digests/S01-S05.txt`, `S07.txt`, `/Users/than.an/workspace/luna-bank-framework/agent-skills/orchestration/auto-mode/SKILL.md`, `git show 09b13bc:agent-skills/auto-mode/SKILL.md`, and transcript lines in `c07d8d6d`, `56634d25`, `4c787df7`, `4adeb203` (`.jsonl`).

### S06-S12

**S06** | 2026-11-03 | Plan 4 plans, review to no high, implement (yenpham-store-management) | outcome: done-PR #5 (then #6, merged on user approval); the audited run was 67 human messages, most of them post-PR user chat | stops: env 6, user-redirect 7, user-correct 5, agent-asked 4, agent-stalled 2, run-done 1
- L512 user-redirect: user cut cost: "sau run này ko dùng opus critic chỉ dùng để review sau khi code xong".
- L926 agent-stalled: agent ended its turn proposing "dừng ở đây để bạn /handoff rồi /clear" at 160k context, with no question and no final report. The user kept asking questions instead [digest-only].
- L1660 user-redirect: budget change: "using M review for now, we out of budget".
- L1947 user-correct: user asked "review đầy đủ hết chưa". Agent admitted full branch code review was not run, only `npm run verify` and self-read diffs. User: "chạy review nhiều vòng tới khi ko có high/medium". Step 5 review had been skipped.
- L2587, L2636, L2776, L4526 env: classifier denied `git push` 2-3 times. Agent asked the user to run `! git push`. Each time the user ran it by hand.
- L2611 env: agent asked what permission it needed. User: "bạn mở PR đi".
- L2684 run-done: PR #5 open (48 files). Agent reported Vercel check failing on author permission. User supplied the cause ("deployment block because you are not thanthanhan93").
- L2824 agent-stalled: "Tôi đang chờ kết quả deploy", then ended the turn. User moved on to a new topic [digest-only].
- L2900 user-correct: agent had written "sandbox không có Docker". User: "Tôi không chạy được A vì sandbox không có Docker ý bạn là sao". Agent: "Tôi nói sai... không kiểm tra lại".
- L3011 user-correct: user: "tôi thấy các chức năng tạo đơn vận vẫn còn?". Agent: "Còn sót trong UI (lỗi của tôi)", stale text at `ShippingCard.tsx:134`.
- L4234 user-redirect: user interrupted and invoked `/orchestrate "bắt đầu theo plan"` for the cleanup.
- L4558 agent-asked: "bạn muốn tôi kiểm tra lại sau không?" (Vercel pending). The user did not answer it.
- L4632, L4699 env: `SUPABASE_ACCESS_TOKEN` had the wrong format, then the CLI hung on the prod DB password. Agent asked the user to run it.
- L6183/L6190 agent-asked: "cần bạn quyết trước khi bắt đầu". User: "bạn đã có khi thì test hết đi".
- L6362, L6537 agent-asked: agent asked the user to look at the VTP portal. User: "bạn ko get list đơn coi đc sao?". Agent then reported Cloudflare 403 and 405 responses [digest-only].
- L6851/L6855 user-redirect: interrupts while the agent cleaned up probe functions. User: "huỷ, chốt trước các backlog hiện có".
- L7098, L7120 user-correct: agent said both backlog items were done. User: "sao nó vẫn hỏi tôi chốt", then "vẫn còn mở". END L7168: `bank backlog done` left the source file, the `.claim` and the log `Open:` line. Agent cleaned up.
- Remaining stops: about 25 user questions or follow-ups after the PR was open, counted as user-redirect or run-done.

**S08** | 2026-11-05 | Empty goal; cost and signal analysis, session-analysis skill | outcome: done-PR #274 (merged on user "merge") | stops: agent-asked 5, user-redirect 6, run-done 1
- L84: `/auto-mode` invoked with empty args, so there was no checkable goal. The run was a discussion with a PR at the end.
- L202-L213: user asked follow-ups, then repeated one query three times.
- L372, L513: agent-asked. L503 ended on "Câu hỏi: 1. Bạn có cần xem xu hướng chi phí dài hơn 30 ngày không?" plus a 4A/4C option table.
- L867: agent-asked, "Còn một quyết định trước khi mở PR" (cache-ratio source), and "push và mở PR khi bạn đồng ý". Push and PR are in-goal.
- L1116: agent-asked, "Tôi sửa luôn vào PR #274 nhé?". Likely source: the global rules `present-decisions.md` ("ask numbered questions for that problem, then wait") and `hold-until-go-ahead.md`. Auto-mode only suspends the latter explicitly (SKILL.md:10) [digest-only on the source].
- L1215: agent-asked, "1. Bạn đồng ý bộ cột này không? 2. Nhóm critic nên tách...".
- L407 user-redirect: interrupt. User typo "bỏ thêm 3A..." (meant "lấy thêm"); agent re-asked.
- L1085 run-done: PR #274 open, "chờ bạn duyệt". Legal merge ask.
- L1085 user-correct: "phần report hơi sai mục tiêu".
- L1159: "bạn trình bày khó đọc".
- L1466: PR was already merged before the agent's command ran.
- USER-DENY L469: tool rejection, no reason shown (cause unclear).

**S09** | 2026-11-05 | Claim and do feat-tool-call-cap-guard | outcome: done-PR #271 (5 review rounds) | stops: run-done 2, user-redirect 1, env 1, follow-up Q&A 7
- L1953 agent-ask-legal: final report asking merge approval, PR #271 open. The digest shows the agent's reasoning text leaked into the report ("Cần tuân thủ quy tắc BLUF...") [digest-only].
- L1953 user-redirect: `/goal "give reviews with opus and sonnet until not High/medium"`. User added a review requirement that SKILL.md step 5 caps.
- L2695 run-done: round 5 clean, merge awaited.
- L2733 env: model error "selected model (tier-lead[1m])", user repeated the question.
- After L2695, the user asked about the $38 cost and the guard design, then asked for a PR #271 vs #272 comparison. These are follow-ups, not stops of the run.

**S10** | 2026-11-06 | `/auto-mode hi`, no goal | outcome: idea-stop | stops: none
- L125 END: agent spawned nothing and asked for a concrete goal. Legal, not a stop.

**S11** | 2026-11-07 | Run 1-2 thinker rounds on the Orca dispatch proposal | outcome: done-PR #299 and #302; live smoke found 3 skill defects, user not asked to merge | stops: agent-asked 1, agent-stalled 1, user-redirect 11, env 1, run-done 3
- L189 user-redirect: user ran `/goal "tôi ko quan tâm auto-mode tới khi nào có proposal cuối cho tôi"`.
- L816 env: Stop hook could not see the user's `/goal`, so it could not verify the condition. Agent reported delivered.
- L963/L972: user pushed from "sẵn sàng implement" to "nói tóm tắt là ticket sẽ làm gì". Agent had said "chưa tạo ticket" and described a plan before creating it, so the user asked for a summary.
- L1029 agent-asked: "Mình làm tiếp luôn nhé?" (merge origin/main, open PR). Push and PR are in-goal. User: "ok".
- L1092 agent-stalled: "Chưa merge gì, cả hai chờ bạn". Agent did not continue to the implement item. User: "merge xong làm tiếp đi chứ".
- L1809 user-correct: skill written into the bank's `skills/global/`. User: "tá skill trong agent-skills chứ". Agent moved it.
- L2316 END: smoke with `glm-5p3-flash` ran 4 steps and found 3 skill defects. Agent: "Mình chưa sửa gì, đợi bạn quyết". Stops short of fixing its own defects.

**S12** | 2026-11-07 | Empty goal; why review cost so much, then change auto-mode review rounds | outcome: done-PR #304 (merged by user before the agent ran merge) | stops: agent-asked 2, user-correct 0, user-redirect about 12, run-done 3
- L216: `/auto-mode` invoked with empty args. The run was an audit and discussion.
- L692 agent-ask-legal: "Merge PR 304 không?" (legal). Before that, L546 reported the branch done and asked "mở PR?". User: "có". Opening the PR is in-goal, so that ask was agent-asked [digest-only on the ask text].
- L310-L315 agent-asked: agent proposed a flow and asked "1. bạn thấy sao? ... 2. yes".
- L713-L745: user's meaning was unclear to the agent. Agent answered a different question and the user repeated "ý tôi là 2 reviewers nhưng ý là mấy vòng review?" 3 times. Cause: agent misread and answered the question as asked, user-correct-adjacent.
- L810 user-redirect: user challenged the post-PR review round ("có make sense ko?"). Agent agreed it was redundant and edited. This is a finding in auto-mode itself (L40 at the time).
- L1064: PR merged by the user first. L1105 and L1229: user asked for cleanup, which agent did. Cleanup is outside the original goal.

## Patterns
Agent-caused classes in my 6 sessions:
1. **agent-asked on in-goal steps.** Count 7, sessions S06 (L4558, L6183, L6362, L6537), S08 (L867, L1116, L1215), S11 (L1029), S12 (L546, L310). Sources: `present-decisions.md` ("ask numbered questions... then wait") and `hold-until-go-ahead.md` (global rules, content in the system reminder, not opened as files). SKILL.md:54 ("Ask the user nothing except under Still asks") and line 10 are the counter-text; opened this run. Quote (S08 L1116 agent): "Tôi sửa luôn vào PR #274 nhé?"
2. **Contract-empty invokes.** Count 2 (S08, S12), and S10 with `hi`. Auto-mode was called with no goal, so the run became discussion and agent-asked stops followed. Source: none found; SKILL.md has no empty-goal rule.
3. **Skipped step 5 review.** Count 1 (S06 L1947). Quote: "Chưa. Mới chỉ có `npm run verify`... Review code đầy đủ cho từng nhánh vẫn chưa chạy."
4. **agent-stalled, ended turn mid-run.** Count 3: S06 L926, S06 L2824, S11 L1092. Source: none found. Quote (S11 user): "merge xong làm tiếp đi chứ". Possible source: SKILL.md:59 "Merge: the final report asks for explicit approval", read as pausing all work [inferred].
5. **user-correct, agent wrong fact or incomplete work.** Count 5 plus 1: S06 L2900 (false "no Docker", not rechecked), L3011 (stale UI text), L7098 and L7120 (backlog item "done" but file left behind); S11 L1809 (skill in the wrong place); S12 L713-L745 (misread the question 3 times). Quote (S06 user): "sao tôi thấy VTP draft waybill step vẫn còn mở?"
6. **env stops (non-agent).** Count 8: S06 push denials x4, Supabase credentials x2; S09 model error; S11 Stop hook could not see `/goal`. For S06, `git push` is "within the goal" per SKILL.md:11, but the classifier blocked it; the user had to type `! git push` each time (4 times).

User-redirect stops (about 36, mostly follow-up questions) are not agent-caused.

### S13-S20

Digests only, plus spot checks of the transcripts for S19 (L693-694) and S15 (L14, L258). Unmarked claims below are from digests; `[digest-only]` marks the ones I did not check.

S13 | 2026-11-06/07 | Guard engine v2: plan, implement slices 1-6, PR | outcome: done-PR #308 (merged on user "merge") | stops: user-redirect 14, user-correct 4, agent-stalled 2, agent-ask-legal 2, run-done 2
- L2141 agent-stalled: planner/reviewers ran over 1h with no result; the user asks "đã làm tới đâu". `[digest-only]`
- L2212 user-correct: agent was about to hand tasks to the implementer before the level-1 review. User: "wait nếu ko review level 1 plan làm sao qua level 2".
- L2316/L2372 user-correct: reviewer tool-call limits were wrong. User: "cho giới hạn 40 tool call cho các reviewer chứ" and "reviewer đã gọi nhiu tool turn rồi".
- L2579 user-correct: agent admitted "tôi đang chạy lệch" orchestrate; the user had asked for the fix to be made "liền trên main".
- L3225 user-correct: slice 1 summary left out two tasks. User: "ko làm … slice 1 xong đã review rồi phải ko".
- L3553-3605 user-redirect: "các task này chỉ cần 1 sonnet review là đc". Also "reviewer chạy effort gì vậy".
- L3787/L3814/L4115 user-redirect: "dừng sau khi xong task 2" and "dừng sau khi xong slice 2". The agent stopped as told and asked what to do with 7 dirty files. Contract-legal.
- L4532 agent-stalled: planner ran over an hour; user: "đã 1h forcing plan ghi xuống … tạo agent mới".
- L5160 user-redirect: probe failed on an expired key; user: "Dùng model role-fast".
- L5475 user-redirect: agent suggested /handoff at 161k context; user: "Cứ chạy tiếp các slice sau khi xong".
- L6728, L6879, L6975 agent-ask-legal: PR #308 waits for merge approval, repeated three times. The user asked questions in between.
- L7394 run-done: merged after "đồng ý!".
- L7599 onward: about 20 user follow-ups (smoke tests, tool-cap docs, moving guards to the bank, thinkers on guard placement). These are new work after the run ended, so user-redirect.
- L8128 agent-asked: for the dispatcher-reads-both-roots change the agent said "mình cần hiểu ý bạn trước khi sửa", then the user ordered thinkers. This was a new request, not the original goal. Likely source: hold-until-go-ahead.
- END: log closed.

S14 | 2026-11-07 | Ideas to help wife's sales business / personal assistant (hermes-agent) | outcome: idea-stop | stops: user-redirect 2, run-done 1
- L76 user-redirect: user found the ideas dull. "bình thường quá, research community họ dùng hermes làm gì".
- L127 user-redirect: still not good enough. "mọi ng dùng hermes làm gì hay hơn ko ngoài bán hàng".
- END L164: final answer-only report; legal Idea-phase stop.

S15 | 2026-11-07 | Research local "jev model" systems | outcome: abandoned | stops: user-correct 2, user-redirect 1, agent-asked 1, run-done 0
- L126 user-correct: agent misread "jev" as a TTS model, and said it was running research on that. User: "tôi kêu bạn tìm hiểu jev bạn tìm hiểu gì vậy?"
- L152/L154 user-redirect: the user interrupted and switched task: "xoá cho tôi voice-mode". The agent did it.
- L258 user-correct: agent says "Tôi đã hiểu sai chữ jev" and stopped research.
- END L262 agent-asked: ends with "Bạn có muốn sửa skill này không, và sửa ngay hay đưa vào backlog?" That question is not in the contract. It also says it guessed instead of asking because of the "Blocking ambiguity" row of the Checkpoints table (`SKILL.md:34`). Cause: the dictation typo got a guess instead of a question.

S16 | 2026-11-07 | Could Luna use a system-one model "Jev"; if so, how | outcome: done-PR #320 (awaiting merge) | stops: none, run-done 1
- END L553: final report with PR #320 and an ask for merge approval, which is legal. The same "jev" term, but the run read it correctly. Whether that is luck or search is `[digest-only]`.

S17 | 2026-11-07 | Ideas from other memory systems to improve Lunar Band | outcome: done-PR #319; then PR #322 merged | stops: user-redirect 5, agent-ask-legal 2, run-done 1
- L745 run-done: report in PR #319, asks for merge.
- L745-L855: four user questions ("step 0 là sửa db embedding ah", "rank các ý tưởng", "sửa fixture là sao"). They are explanations the report did not make clear, so I classed them user-redirect. Whether this is a report-clarity gap is unclear.
- L855 user-redirect: "tạo ticket cho task đó sẽ làm liền". New scope.
- L1058 agent-ask-legal: PR #322 waits for merge; the user says "merge".
- L1131 agent-ask-legal: after merging #322, agent asks "Should I merge #319 as well?". Legal merge ask.
- END: user asks "còn các suggestion nào".

S18 | 2026-11-07 | Rework all work-layer entities; propose a solution | outcome: done-PR #317 (proposal, merged) | stops: user-redirect ~25, agent-ask-legal 1, run-done 2
- L1103 stalled? The proposal was not ready: opus review had high-severity findings and no PR existed. User set `/goal "continue until you propose me a solution"`. Per the digest alone this is agent-stalled: the turn ended mid-run and the user needed a goal hook to push it on. `[digest-only]`
- L1304 run-done: proposal in PR #317, awaiting merge.
- L1320-L2040: about 20 user questions and design inputs (kind as metadata, 4 types, definitions). These are user-redirect: new information and scope.
- L1493, L2265 agent-stalled? Agent says "Hai reviewer đang chạy… mình sẽ báo", and the turn ended with the user typing the next topic. Not a clear nudge. `[digest-only]` unclear.
- L1883 agent-ask-legal: "đang chờ bạn duyệt merge".
- L2376: user "tôi đồng ý merge"; L2457 merged. END: handoff.

S19 | 2026-11-08 | pstack: learn from it to improve Luna; grilled proposal + PR | outcome: unfinished (PR #331 open; redesign round not started, handed off) | stops: user-correct 5, agent-asked 2, agent-stalled 1, user-redirect 2, env 0
- L97 agent-stalled: "Three researchers running… Waiting for their reports", turn ended; a `/goal` was then set by the user. `[digest-only]`
- L693/L694 agent-asked + user-deny: I checked this. The agent called AskUserQuestion ("Stall without an error: should W1 allow one same-brief retry…"). The user rejected it. The agent's own text says "only you can settle them". The contract says it must resolve these itself (thinkers).
- L753 agent-asked: final report lists 4 decisions for the user (retry, philosophy doc, drop 3 skills, merge). The user: "rút cuộc đã quyết gì? mang toàn bộ pstack qua framework?"
- L822/L825 user-correct: the agent restated the goal and waited for confirmation: "bạn xác nhận hoặc sửa, rồi tôi mới chạy tiếp". User: "5 vùng là gợi ý, tôi muốn tổng quan cải thiện luna … rõ tiêu chí?" The agent had narrowed the goal to 5 areas and its filter was too strict. It admitted the filter was wrong: "lỗi do tôi".
- L1104/L1135 user-correct: user said "ko lấy đc ý tưởng hay redesign hay mở rộng luna?". The agent replied that it parked all big ideas, because two rules pushed them down: the tie-break "hai thinker khác nhau thì lấy thay đổi nhỏ hơn" (the version before the b9c4500 fix, `SKILL.md:28`) and its own park rule. This is an instruction-source cause.
- L1154/L1155 user-correct: the user asked twice whether rejected or skipped ideas were listed ("còn list reject hay bỏ qua ko").
- L771 note: second /auto-mode invoke asked "bước 1 hãy nói mục tiêu vs tôi". The user asked for this wait.
- END L1234: handoff done; the proposal is not mature.

S20 | 2026-11-07/08 | Idea to improve episodic recall; feature + tests + PR | outcome: done-PR #329 (open, MERGEABLE CLEAN) | stops: agent-stalled 1, user-redirect 6, env 2, agent-ask-legal 1, run-done 1
- L1076 env: context hit 151k; the agent stopped itself for /handoff with slice 1 at 8/9 tasks. Context limit, not a user cause. The user then wrote "report".
- L1092 agent-stalled: 8/9 tasks, no review, no push, no PR, so the run ended early. The user: "đã smoke test coi agent biết gì?"
- L1141 user-redirect: second invoke "hoàn thiện tính năng + có test + các round cải thiện tới khi có PR". The user had to restart the run.
- L1188 agent-stalled: "Đang chạy song song hai việc", turn ended, `/goal` set. `[digest-only]`
- L1388 agent-stalled: "Chạy 2 turn nối tiếp vẫn cần làm" then ended without finishing; the user: "tạo PR cho tôi coi diff".
- L1829 agent-ask-legal: PR #329 awaits merge.
- L2033-L2328 user-redirect: user asked for conflict resolution, a test-impact check, and a handoff after other PRs renamed backlog to item. New info.
- L2090/L2288 interrupt user-redirect: user pressed Esc during impact analysis.
- END L2403: handoff.

## Patterns

1. **Agent asks or waits for the user on its own choices.** 4 stops across S15, S19, S13. These are S15 L262 (asks whether to edit the skill), S19 L693 (AskUserQuestion), S19 L753 (decision list), S13 L8128 (new request). The sources:
   - `agent-skills/orchestration/auto-mode/SKILL.md:10` suspends wait-for-go-ahead. It does not suspend the numbered-questions rule in present-decisions, or hold-until-go-ahead outside the run.
   - `SKILL.md:34` sends ambiguity to thinkers even for a dictation typo.
   - Quote (S15): "tôi kêu bạn tìm hiểu jev bạn tìm hiểu gì vậy?"
2. **Turn ends with a progress line and no report.** 5 stops across S13, S19, S20 (S18 `[digest-only]` unclear). Examples: "Waiting for reports", "Planner chạy nền" and "Đang chạy song song hai việc". The user then needs `/goal` or a nudge. Source: none found in `SKILL.md`; a background task whose notification does not resume the turn. Quote (S13): "đã 1h forcing plan ghi xuống…".
3. **Agent narrows the goal and asks for confirmation.** 2 across S19 (L822, L825). The agent asked the user to confirm the goal it had read, then waited. Quote: "5 vùng là gợi ý, tôi muốn tổng quan cải thiện luna".
4. **Tie-break picks the smaller change for an idea or redesign goal.** 1 in S19 (L1135). The old version at `SKILL.md:28` applied the "smaller change" rule to design as well as fixes. The fix commit `b9c4500` (2026-11-08 07:19) limits it to fixes. Quote: "ko lấy đc ý tưởng hay redesign hay mở rộng luna?"
5. **Early stop below Done.** 2 across S20 (L1076, L1092), at the context limit, with 8/9 tasks and no PR. The Done clause at `SKILL.md:50` ends only at "PR open". Context stops are not listed, so the agent stopped itself.
6. **Wrong fact or misreading.** 5 across S13 (L2212, L2316, L2579, L3225) and S15 (L126). Quote: "wait nếu ko review level 1 plan làm sao qua level 2".

**Totals.** User-redirect is the biggest class: S13 about 20, S18 about 25, S17 5, S20 6, S14 2. Most are new questions or scope after the run finished its report. The only forced agent-asked stops are S15 and S19. S13 shows no agent stop at merge other than the legal merge asks.

### S21-S29

SKILL.md was read at `/Users/than.an/workspace/luna-bank-framework/agent-skills/orchestration/auto-mode/SKILL.md`, HEAD version, 60 lines. I opened the S27 and S28 transcripts at selected lines only. Everything else is read from digests and marked `[digest-only]`. I judged all sessions against HEAD wording, because the Nov 7-8 versions differ only in small ways.

S21 | 2026-11-07..08 | Implement work-layer rework proposal, 6 slices | outcome: done, PRs #323-327, 330, 332, then #333 | stops: user-redirect 3, unclear 1, agent-stalled 1, run-done 1
- L234, L248, L266 user-redirect: the user typed `/goal` commands ("hoàn thiện proposal + xong implementation + tạo PR"), then "viết plan hay implement thì dùng effort medium thôi nha". The agent was waiting on the reviewer. [digest-only]
- L992 unclear: the user denied a tool call that was a transcript-reading node script. Reason not given. [digest-only]
- L3646 agent-stalled: the agent ended its turn with "Slice 6 đang lập plan... Chưa có kết quả" plus a merge-approval list. The user then asked "còn nhiêu slice". [digest-only]
- L4239 run-done: all 6 slices have PRs, with a merge ask (legal). The rest are follow-ups: merge approvals, explain PRs, migration. The follow-up tasks were user-driven.

S22 | 2026-11-08 | Proposal and smoke for slow curate-writer | outcome: done, PR #336 | stops: user-redirect 1, run-done 1
- L386 user-redirect: the agent's turn ended on a progress line. The user added a requirement: "nâng model cũng là 1 option". [digest-only]
- L729 run-done: PR #336 is open, and the agent picked the sonnet model. The user then asked "ngoài option đổi model còn các option khác ko", which is a follow-up. After that, "ok chấp nhận merge".

S23 | 2026-11-08 | Widen the pstack-gap proposal to reject/park options | outcome: done, PR #331 | stops: user-redirect 2, run-done 1
- L254 user-redirect: the agent was waiting for researchers. The user invoked `/wayfinder đc sử dụng`, which is a new skill call, not a nudge. [digest-only]
- L717 run-done: PR #331 is pushed and not merged.
- L793 user-redirect: "sửa auto-mode trong cùng PR". The user added scope. Later turns (merge, `/goal`, PR #337 for `bank backlog list`) are separate work.
- L1013 INTERRUPT and L1012 deny: after the run ended, in the backlog-PR listing. Not a stop of the run.

S24 | 2026-11-08 | Re-measure subagent management, one week after PR 268 | outcome: idea-stop, report only | stops: agent-asked 1, user-redirect 1
- L151 agent-asked: the final report left 3 decisions "vẫn chờ bạn" (general-purpose agent file, 5-call threshold, cap 50/60). The user answered "update docs sẽ quay lại sau nữa". This is not a legal ask. The thinker step should have resolved them. [digest-only]
- L173, L180 user-redirect: the user asked "nói rõ mục tiêu ticket là gì" and "chúng ta kết luận đc gì ko". These are questions about the report.

S25 | 2026-11-08 | Remove pre-migration dead code | outcome: done, PR #338 merged | stops: run-done 1
- L473 run-done: the PR is open and the merge ask is legal. All later turns are user follow-ups: a question, "ok merge", a smoke request, "đóng ticket end session". No agent-caused stop.

S26 | 2026-11-08 | Fix PR 329 drift; refine proposal; implement; smoke | outcome: done, PRs #329 (merged), #339, #340 | stops: run-done 3, user-correct 1, unclear 1
- L642 run-done: PR 329 is ready and waiting for a merge approval (legal). The user replied with a `/goal` ("smoke test + sửa toàn bộ"). [digest-only]
- L801 unclear: the user denied a tool call that was a node probe script. [digest-only]
- L2820 user-correct: the agent put "context cao ~215k" in a warning. The user said "cảnh báo đó sai vì tôi đã compact". The agent admitted it reused a stale pre-compact number. This was after the main run.
- L4081 run-done: PR 340 opened for the second invoke. The merge ask is legal.

S27 | 2026-11-08 | Check Orca dispatch still works; align proposal; smoke | outcome: done, PR #302 open | stops: user-redirect 4, agent-ask-legal 1, run-done 1
- L465 run-done: the proposal is pushed to PR 302. The user then asked "hoạt động vs hệ thống backlog mới ko".
- L541, L549, L600, L609, L612 user-redirect: the user interrupted twice while the agent described a backlog-obligation gap. The user ran `/handoff` twice and re-invoked `/auto-mode` ("toàn quyền cho bạn"). The agent was following the contract. I did not open the transcript at the interrupt. [digest-only]
- L816 and L817 user-redirect: the user denied a tool call and interrupted at "Next is the live smoke". Reason unknown, so this could be unclear. [digest-only]
- L2844 and L2850 agent-ask-legal: the agent called `AskUserQuestion` "Merge PR 302 now?" (L2840-2845, observed). The user rejected it, which is a legitimate ask. The user then asked for an explanation of the loop and context.

S28 | 2026-11-08 | Redesign background curate to be CLI-neutral | outcome: unfinished; the last digest line shows branch cleanup mid-run | stops: agent-asked 3, user-correct 1, agent-stalled 1, user-redirect 3, run-done 1
- L318 user-redirect: the agent's turn ended at "Chờ thinker opus". The user added scope: "ngay cả đề xuất cron hay lúc trong session". [digest-only]
- L501 run-done: the goal was "đề xuất... để tôi quyết", so the proposal stop is allowed. The user then interrupted (L526) with several design questions.
- L646 user-redirect: the user invoked `/wayfinder`, which started grilling questions Q1-Q7.
- L942 and L957 agent-asked: observed at transcript L940-942. The text says "Vẫn chờ bạn trả lời Q1-Q7. Tôi không có việc nào khác làm được... Trả lời `yes all`". The agent was in auto mode and ended its turn on a wait. The user denied a tool call and interrupted.
- L1063 and L1065 agent-asked: the agent repeated "Còn chờ bạn trả lời Q1, Q2 và Q4-Q7". The user answered "Tôi đồng ý các điểm trên còn lại cho thinker vào" and then had to clarify "Ý là 2 điểm về curate và user duyệt".
- L1186 user-correct: the agent dispatched plan-writing to an Orca agent. The user said "Tại sao dùng orca? Chức năng đang build mà". The agent agreed it was wrong. The Orca path also failed: no `launch.outcome` field, a Lumen prompt blocked input, and no plan was written. The agent said the `orca-dispatch` skill told it to use Orca. [digest-only]
- L1268 agent-stalled: the agent fixed the plan with a subagent and ended its turn. The user had to type "Thực hiện tiếp goal", and `/auto-mode` was re-invoked at L1313. [digest-only]

S29 | 2026-11-08T10:18 | this analysis session | in-progress, skipped

## Patterns

**1. Ended turn waiting for user answers to decisions or grilling Q's (agent-asked): 3 stops (S24, S28 ×2) plus S28 L1065, which is the same wait.** The likely source is the `/wayfinder` skill, or the global grilling rule `present-decisions.md` ("ask numbered questions for that problem, then wait"). I did not open either. For S24, none found. `SKILL.md:54` and `SKILL.md:57-60` forbid these asks. In S28 the user invoked `/wayfinder`, and the grilling flow won over auto-mode. User quote: "Mỗi lần chạy là claim log?... Tôi chỉ duyệt khi tôi muốn". Another S28 user line: "Ý là 2 điểm về curate và user duyệt".

**2. Wrong action the user had to stop (user-correct): 2 (S28 L1186, S26 L2820).**
- S28: using Orca to build the Orca-independent feature. The likely source is the new `orca-dispatch` skill from PR 302, which tells the agent to replace subagents. It was never opened. The skill has no condition for "this feature is the thing being built".
- S26: reusing a stale context number after compaction. The agent said no rule told it to, and PR 339 fixed the hook.

**3. Turn ended on a progress line while a subagent was still running (agent-stalled): 2 to 3 (S28 L1268, S21 L3646, maybe S22 L386 and S28 L318).** All are digest-only. The cause looks like the main session going idle during a background wait. `SKILL.md` has nothing on resuming after a background agent. Nudge quotes: "Thực hiện tiếp goal", "còn nhiêu slice".

**4. User-caused stops are the majority.** They are user-redirect, new `/goal` messages, added requirements, `/handoff`, `/wayfinder`, and questions after the final report. S27 has 5 interrupts in a mostly in-contract run, and S23 and S21 have several. In all, 10 or more across these sessions. Every final report in S21-S26 ended with the PR open and a legal merge ask, so the agents did finish the job.

**Unverified in transcripts:** classifications marked `[digest-only]`, the L992, L801 and L816 tool-denial reasons, and the sources named in pattern 1.

## Decision

Two thinkers (sonnet, opus) ranked fixes for the agent-caused patterns. Goal is a fix for recorded misses, so on a tie the smaller change wins.

**Winner: two one-line-class changes.**
1. **P1, asks on its own choices.** Add an exception to the always-loaded global rules that cause the stop: `rules/global/present-decisions.md` (numbered questions then wait) and `rules/global/hold-until-go-ahead.md` (wait for go-ahead, wait for yes). Text: in an `/auto-mode` run take the recommendation and continue. Both thinkers picked this. Reason: commit c56d118 fixed it on the skill side and asks came back (S24 L141); `fix-forbidding-rule-first` says fix the forbidding rule.
2. **P2, context warning ends runs.** Change the message at `bin/feature/context-check.mjs:47` so in an `/auto-mode` run the agent continues and names `/handoff` in the final report. Thinkers differed: sonnet chose a Checkpoints row in `auto-mode/SKILL.md`, opus the hook text. Same size, so the evidence decides: the P1 miss shows a distant skill line loses to a fresh injected instruction. Hook text wins.

**Rejected:**
- P1 skill-side wording in `auto-mode/SKILL.md:10`: already tried in c56d118, asks continued.
- P1 Stop hook that blocks question endings: about 40 lines, false positives on legal asks, and Stop-hook feedback caused an ask in S01 L8330.
- P2 Checkpoints row in `auto-mode/SKILL.md`: loses to the injected hook text.
- P2 hook silent in auto mode: needs auto-mode detection and hides the real context limit.
- P3 empty-goal line (opus only): asking once is correct (S10); the follow-on asks are P1.
- P4 `orca-dispatch` scope line (opus only): one occurrence, skill unmerged (PR 302); revisit on a second.

**Unverified, checked by the live smoke:** the model recognises "in an `/auto-mode` run" from the conversation; asks stop after the rule edit over at least two turns past an Option choice.
