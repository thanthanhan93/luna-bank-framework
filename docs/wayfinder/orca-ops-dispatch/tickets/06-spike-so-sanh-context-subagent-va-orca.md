# Spike: so sánh context load của subagent và agent Orca

Label: `wayfinder:task` (AFK)
Claimed: `orca-dispatch-map-1106` 2026-11-06

## Question

Subagent (cùng session) và agent Orca (session độc lập) khác nhau gì về context đầu session: mỗi bên được load những block nào (CLAUDE.md, inject bank: rules/knowledge/INDEX/backlog), inject có parity không, và report về coordinator khác nhau thế nào (tool result trực tiếp vs screen/artifact)? Method: hai probe giống hệt brief chạy song song - một subagent trong session map, một agent Orca (`--agent opencode`, worktree throwaway) - mỗi probe tự trích nguyên văn các block context nó thấy trước message user. Kết quả để proposal ghi đúng độ độc lập và chi phí context mỗi dispatch.

Blocked for: [05-viet-proposal-orca-dispatch](05-viet-proposal-orca-dispatch.md)

## Resolution (closed 2026-11-06)

Hai probe cùng brief, song song: subagent (trong session map) và agent Orca `--agent opencode` (worktree `orca-spike-context`). **Inject có parity**: cả hai đều được load đầy đủ ~15-16 block - harness, `~/.claude/CLAUDE.md`, repo/worktree CLAUDE.md, bank glossary, protocol, rules, works (backlog + logs), knowledge INDEX, project SKILLS, Lumen work context. Đầu session Orca: 28.7K tokens (3%).

Ba khác biệt thật (đầu vào cho proposal):

1. **Return path**: subagent trả report về coordinator như tool result trực tiếp; agent Orca trả lời trên screen của nó - coordinator phải đọc `terminal read --screen` một lần (đã chốt ở ticket 04).
2. **Lumen context**: session Orca mới KHÔNG có Lumen work context → model Lumen-backed (`glm-5p3-flash`) bị chặn, phải set context qua picker (gõ ticket ID, vd `CDS-3333`) rồi gửi lại prompt. Subagent thừa hưởng Lumen context của coordinator tự động. Dispatch Orca trong production cần bước set context (tự động hóa hoặc model không Lumen-backed).
3. **Session record**: session Orca là session độc lập hoàn chỉnh - sinh transcript/log riêng cho curate, tách khỏi session coordinator.

Trả lời lo lắng của user về independency: xác nhận - cả hai loại đều load full bank inject; tính độc lập của dispatch Orca là cô lập lịch sử hội thoại + context window, không phải cô lập thông tin. Nếu muốn một dispatch KHÔNG mang bank inject, cả hai cơ chế hiện đều không làm được - đó là tính chất harness, không phải lựa chọn dispatch.
