# Spike: dispatch một task implementer qua Orca thay vì subagent

Label: `wayfinder:task` (AFK)
Claimed: `orca-dispatch-map-1106` 2026-11-06

## Question

Chạy một task implementer thật của orchestrate (task nhỏ, rõ Files/Interfaces) như một agent Orca trong worktree riêng thay vì subagent cùng session: brief gửi bằng cách nào, kết quả lấy về thế nào, card/terminal cho thấy gì, lệch gì so với subagent về quy trình (commit, red-green, report)? Ghi lại ma sát gặp phải.

Kết quả là đầu vào trực tiếp cho ticket "Chốt ranh giới dispatch". Link evidence (card comment, terminal output, diff) vào ticket này.

## Resolution (closed 2026-11-06)

Chạy được, sạch. Agent Orca `orca-spike-implementer` (worktree riêng, session độc lập) hoàn thành task red-green trong 1m32s, $0.20, 45.9k tokens: test fail trên assertion trước khi thêm code, suite pass sau, commit `3d583441` local.

- Brief một lần khi tạo worktree (`worktree create --agent ... --prompt`) là đủ cho task nhỏ, tự chứa.
- Kết quả lấy bằng `terminal wait --for tui-idle` + `terminal read --screen`: báo cáo 3 dòng (red evidence, test pass/fail, sha) đọc được ngay.
- Ma sát: kết quả nằm trong UI của TUI khi đọc màn hình - brief phải quy định cứng format dòng báo cáo để coordinator phân tích được; verify thật (run test) vẫn phải làm ở phía coordinator vì tin Screen không bằng tin exit code.
