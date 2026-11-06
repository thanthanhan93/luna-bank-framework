# Chốt đường về kết quả và cách coordinator giám sát

Label: `wayfinder:grilling` (HITL)
Claimed: `orca-dispatch-map-1106` 2026-11-06

## Question

Với những call đã quyết chuyển sang Orca: coordinator nhận kết quả về bằng đường nào (đọc terminal, agent ghi report/file, orchestration mailbox), giám sát tiến độ bằng gì (card comment, `worktree ps`, `tui-idle`), và quy trình orchestrate sửa chỗ nào (commit ownership, verify, resume) để khớp session độc lập? Cách gửi brief cho agent cũng chốt ở đây.

Blocked by: [03-chot-ranh-gioi-dispatch](03-chot-ranh-gioi-dispatch.md)

## Resolution (closed 2026-11-06)

User duyệt đủ 4 điểm 2026-11-06.

- **Gửi brief**: một lần lúc launch (`worktree create --prompt` cho implement, `agent launch` trong item worktree cho plan/proposal); prompt ngắn, trỏ tới file đã có trên đĩa (item, proposal, rulings, plan task) + quy định cứng dòng báo cáo cuối. Không kể lại context bằng prose.
- **Đường về kết quả**: kênh chính là artifact (`Task <N>: done <sha>` trong plan, file proposal/plan, commit); kèm đúng một dòng báo cáo cuối trên terminal (red evidence, pass/fail, sha), coordinator đọc `terminal read --screen` một lần lúc `tui-idle` - phương án (a), không dùng report file, không cần mailbox. Giao việc tiếp = brief mới qua `terminal send`. Verify thật: coordinator chạy test trong worktree Orca, exit code là thật (giữ verifier-only).
- **Giám sát + model**: agent tự cập nhật card comment tại mốc (đang implement, xong, blocker) cho người nhìn; coordinator giám sát máy móc bằng `tui-idle` + `worktree ps`. Agent CLI là **opencode** (user order 2026-11-06, Notes của map): launch `--agent opencode`, model bands theo bảng model của orchestrate - S = `glm-5p3-flash`, M = sonnet pool (vd `claude-sonnet-5-5`), L = `glm-5p3` - truyền qua `--model` lúc launch.
- **Proposal cuối của map**: nằm ở `docs/proposals/` trong repo, theo chuẩn các proposal orchestrate trước.

Corrected by `docs/proposals/2026-11-06-orca-dispatch.md` (decision 2): `worktree create --prompt` applies to parallel implement tasks only; sequential implement, plan and proposal use `agent launch` in the item worktree.
The M band is the same model pool as S per the orchestrate model table, not a sonnet pool.
