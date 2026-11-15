# Auto-mode override: one mechanism instead of an exception per rule

User goal (their words): "Có cách nào khi chạy auto mode overwrite ko vì như vậy mọi thứ add vào rules skills phải nhớ auto mode"

Builds on docs/reports/2026-11-08-auto-mode-session-stops-report.md (stop patterns, influence scan: ~11 texts still push a stop with no exception).

## Research 1

**Kết luận:** Docs không có precedence giữa CLAUDE.md, rules, skill và hook text. Text chỉ là context. Cơ chế enforce duy nhất có tài liệu là hook, nên giải pháp khả thi là Stop hook gate theo marker, không phải thêm text. Chi tiết dưới đây.

1. **Skill frontmatter `hooks`: có, nhưng lifetime là session.** Hook đăng ký khi skill được invoke và "keeps running for the rest of the session, on turns after the skill's own turn as well". Không có unload khi skill xong, nên phải tự gate bằng marker. `once: true` xóa hook sau lần chạy thành công đầu tiên. Danh sách event được phép trong skill frontmatter: UNVERIFIED (trang skills chỉ ghi "the limits on skill hooks" và trang hooks-guide chưa đọc được). Nguồn: https://code.claude.com/docs/en/skills.md

2. **Stop block: có.** `decision: "block"` cùng `reason` ngăn agent dừng; reason trở thành lời nhắc tiếp theo. `stop_hook_active` là `true` khi Claude đang tiếp tục vì stop hook. Docs khuyên kiểm tra field này "to avoid blocking on a condition that will never resolve". Có thêm cap: 8 lần tiếp tục liên tiếp, áp dụng cả cho `additionalContext`. Nguồn: https://code.claude.com/docs/en/hooks.md (Stop input, Stop decision control)

3. **additionalContext: có trên UserPromptSubmit, PostToolUse, Stop, SubagentStop, SessionStart, SubagentStart và các event khác.** Docs: "Claude Code wraps the string in a system reminder and inserts it into the conversation at the point where the hook fired. Claude reads the reminder on the next model request, but it doesn't appear as a chat message." Vị trí so với CLAUDE.md: UNVERIFIED. Nguồn: https://code.claude.com/docs/en/hooks.md

4. **Precedence: không có tài liệu.** Docs nói: "Claude treats them as context, not enforced configuration", và "if a user rule and a project rule conflict, Claude may follow either one". Docs khuyên dùng PreToolUse hook để chặn action. Nguồn: https://code.claude.com/docs/en/memory.md

5. **Phát hiện skill đang active.**
   - `PreToolUse` matcher khớp "any tool name except `EndConversation`", nên Skill tool nằm trong đó theo văn bản.
   - `tool_input` của Skill: UNVERIFIED (docs chỉ liệt kê Bash, Write, Edit, Read, Glob, Grep, WebFetch, WebSearch, Agent, AskUserQuestion, ExitPlanMode).
   - Gõ `/skillname` trực tiếp bỏ qua PreToolUse; `UserPromptExpansion` bắt đường này.
   - `transcript_path` có trong common input, nhưng format parse để tìm skill: UNVERIFIED.
   - Env var báo skill active: UNVERIFIED.
   - Nguồn: https://code.claude.com/docs/en/hooks.md

6. **Subagent: có.** Frontmatter hooks chạy "only while that subagent is active and are cleaned up when it finishes". Stop tự chuyển thành SubagentStop. Bị bỏ qua với plugin subagents. Project subagent cần trust folder; `-p` không tính. Subagent load CLAUDE.md và path-scoped rules trừ khi đặt `omitClaudeMd: true`. Field `skills` preload toàn bộ nội dung skill, tối đa 32. Nguồn: https://code.claude.com/docs/en/sub-agents.md

**Chưa có trong docs:**
- Thứ tự ưu tiên giữa CLAUDE.md, rules, skill và hook context.
- Danh sách event hợp lệ trong skill frontmatter.
- Field `tool_input` của Skill tool.
- Cách đọc trạng thái skill active (env var, field, file).
- Vị trí chính xác của UserPromptSubmit context so với CLAUDE.md.

**Hướng đề xuất (một lựa chọn):** Stop hook gate theo marker, đặt trong `~/.claude/settings.json`, không trong skill frontmatter. Lý do: skill frontmatter hook chỉ đăng ký sau khi skill được invoke, nên không thể dùng để bật marker lần đầu.
- Hook `UserPromptExpansion` (cho `/auto-mode`) và `PreToolUse` matcher `Skill` ghi marker theo session.
- Stop hook đọc marker. Khi marker có và `stop_hook_active` là `false`, nó đọc `last_assistant_message`. Nếu agent đang hỏi user ngoài danh sách được phép (merge, hành động không thể hoàn tác hoặc hướng ra ngoài), trả `decision: "block"` kèm reason "Auto mode: decide and continue; ask only for merge or irreversible or outward action."
- Xóa marker khi kết thúc auto mode.
- Rủi ro: hook chặn cả câu hỏi hợp lệ. Cần danh sách ngoại lệ rõ.

Thay đổi hướng nếu cần một điều kiện khác: nếu auto mode nên chạy trong subagent thay vì main session, dùng frontmatter hooks của subagent (mục 6), vì chúng chỉ chạy khi subagent active.

## Research 2

ANSWER: A per-bank flag store (`context-off`) exists but it is global, not session-scoped, and holds only fixed layer names. The only per-turn injection points are the `prompt-submit` guard and the opencode `context` hook (system prompt) and pi's `before_agent_start`. No adapter on any CLI blocks a turn end. Not probed: whether Claude's `Stop` hook can block. Its `context-check` use only warns.

FINDINGS:
**(a) Per-turn injection points**
- Claude: `UserPromptSubmit` runs `context-check` and `guard run prompt-submit --cli claude` (`hooks/hooks.json:100-117`). `PostToolUse` runs after-tool inject (`:132`). `SubagentStart` runs subagent-start inject (`:90`). SessionStart runs once per session (`:3-50`) - observed.
- opencode: the `context` hook (`adapters/opencode/bank.js:61-85`) pushes `e.system` text on every model request. That text is the cached session-start output plus the context-check warning. A child session's first request also gets the subagent-start guard (`:81-83`) - observed.
- opencode prompt-submit: `session.hook('prompt')` appends the guard's inject to `e.prompt.text` (`:89-101`). after-tool inject goes through `execute.after` (`adapters/opencode/bank.js:102-107`, spec `adapters.md:71`) - observed.
- pi: `before_agent_start` appends cached context plus the context-check warning to `systemPrompt` on every run (`adapters/pi/bank.ts:138-154`). The `input` event handles prompt-submit inject via `transform`, on interactive and rpc sources only (`adapters.md:92`). after-tool inject goes through `tool_result` - observed.
- The six guard cells are `prompt-submit` block/inject, `before-tool` block, `after-tool` inject, `pre-compact` block, `subagent-start` inject (`protocol/guard.md:66-73`). A guard's body is capped at 2000 chars (`:76`) - observed.
- Global rules: Claude loads them natively through the symlink `~/.claude/rules/bank` → `/Users/than.an/bank/rules/global` (`adapters.md:33`; `ls -la`, observed). SessionStart's `context rules` does not print rules/global on Claude, which only adds rules plus works and index (`adapters.md:58`). The opencode and pi adapters print it with `context rules --global`. Whether the Claude SessionStart hook also prints global rules is not shown in the hook config: `hooks.json:30` runs plain `context rules`, with no `--global` - inferred.

**(b) Session-scoped flag store**
- Only a global store exists: `bin/entity/context-switch.mjs:5-19` (observed).
  - It is a single file `<bank>/.cache/context-off`, one name per line.
  - Names are filtered against `SWITCHABLE` (rules, index, skills, works), so it cannot carry an arbitrary flag.
  - It is bank-wide, not keyed by session id.
  - `bank context off|on|status` (`bin/feature/context.mjs:129-136`) takes effect only at the next SessionStart, `/clear` or `/compact`.
  - It is read by the `context <sub>` commands (`:161`), not by guards.
- Per-session state that does exist:
  - Guards get `ctx.state.dir`, which `tool-cap-block/check.mjs:19-24` uses as a per-agent counter file (`count-<agent_id>`) - observed. The state-dir definition in `bin/cmd/guard.mjs` was not opened.
  - `context-check` marks `os.tmpdir()/bank-ctx-guard-<session_id>` (`bin/feature/context-check.mjs:34-35`) - observed.
- A guard's `check.mjs(event, ctx)` can read any file, so it could read a flag file. `event` carries `session_id` on Claude and opencode (`bank.js:97` payload) - observed.

**(c) Blocking a turn end**
- Claude: the `Stop` hook is wired only to `context-check` (`hooks.json:119-127`), which warns and does not block. No guard cell exists for `Stop` - observed.
- opencode: "Not routed: pre-compact, turn end" (`adapters/opencode/bank.js:~98` comment) - observed.
- pi: "no turn-end guard and no `ask` path" (`adapters.md:92`) - observed.
- Nothing can block a turn end.

**(d) Setting and clearing a flag**
- An agent can run any `bank.mjs` command through Bash. `context off|on` is the existing set/clear command, but it is limited to `SWITCHABLE` names, is not session-keyed, and applies only at the next start - observed.
- No command stores a mode flag today.

**Overlap with luna-bank-framework-32**
- Its per-session context switch for subagent bank context would very likely extend `context-switch.mjs` and `context off|on`. That is the file a mode flag would also use - inferred (that session was not opened).

UNVERIFIED: how `ctx.state.dir` is keyed (session or guard); whether Claude's Stop hook output can block (not used here); the contents of the Claude SessionStart `context rules` output.

SOURCES: hooks/hooks.json; bin/feature/context.mjs; bin/entity/context-switch.mjs; bin/entity/cache.mjs; bin/feature/context-check.mjs; adapters/opencode/bank.js; adapters/pi/bank.ts; docs/spec/memory/adapters.md; docs/spec/memory/guards.md; protocol/guard.md; ~/bank/guards/global/tool-call-inject/GUARD.md; ~/bank/guards/global/tool-cap-block/check.mjs

## Decision

Two thinkers (sonnet, opus) compared: A per-text exceptions, B flag plus prompt-submit reminder, C Claude-only Stop gate, D B then C, E reminder injected after every tool call.

**Winner: E (opus pick).** One session-scoped "auto-mode overrides" block, injected after every tool call of the main agent (Claude PostToolUse, opencode `execute.after`, pi `tool_result`) and once at invoke. Text names the class of behaviour: any rule, skill or hook text that tells the agent to ask, wait, confirm, stop for review or hand off is suspended; decide by Option choice; ask only for merge or an irreversible or outward-facing action. Authors of future rules and skills need not remember auto mode.

**Pick reason, on the user's goal (one mechanism, no per-text exception):** B fires on prompt-submit, and an unattended run has about one user prompt, the invoke; it repeats c56d118's failure (text read once). After-tool is the only point on all 3 CLIs that fires every turn and lands next to the turn-ending message. Sonnet's pick was B then C; its own E1 note (PostToolUse recency) is this winner. Disagreement kept: sonnet would ship the cheaper reminder first and add the Stop gate on measured leakage.

**Rejected:**
- A per-text exceptions: 11 open texts, 3 patched, every author must remember.
- B alone: prompt-submit does not fire mid-run.
- C Stop gate now: Claude-only, needs a new turn-end cell in the guard engine, a question classifier with false positives (18 progress-line stops are by design), cap of 8 continuations. Add only if the live smoke still shows the ask pattern.
- D: C is not built before E is measured.

**Open design points, to settle in the proposal:** invoke detection per CLI (raw `/auto-mode` in the prompt, or one Bash line in the skill that sets the flag); flag clearing (final-report command, next non-auto prompt, or TTL); skip subagents (`agent_id` present); throttle option if token cost per tool call is too high.

**Does not touch** `context-switch.mjs` or the adapters, so no collision with session luna-bank-framework-32 (subagent bank context).
