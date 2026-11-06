# Spike: so sánh context load của subagent và agent Orca

Label: `wayfinder:task` (AFK)
Claimed: `orca-dispatch-map-1106` 2026-11-06

## Question

Subagent (cùng session) và agent Orca (session độc lập) khác nhau gì về context đầu session: mỗi bên được load những block nào (CLAUDE.md, inject bank: rules/knowledge/INDEX/backlog), inject có parity không, và report về coordinator khác nhau thế nào (tool result trực tiếp vs screen/artifact)? Method: hai probe giống hệt brief chạy song song - một subagent trong session map, một agent Orca (`--agent opencode`, worktree throwaway) - mỗi probe tự trích nguyên văn các block context nó thấy trước message user. Kết quả để proposal ghi đúng độ độc lập và chi phí context mỗi dispatch.

Blocked for: [05-viet-proposal-orca-dispatch](05-viet-proposal-orca-dispatch.md)
