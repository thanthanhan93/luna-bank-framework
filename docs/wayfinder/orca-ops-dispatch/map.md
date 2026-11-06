# Wayfinder map: Orca trong tầng dispatch của orchestrate và curate

Label: `wayfinder:map` (local markdown tracker). Tickets là các file con trong `tickets/`.

## Destination

Một proposal ghi quyết định: có đưa tầng dispatch của orchestrate và curate - những nơi hiện gọi subagent trong cùng session - sang agent Orca (session độc lập, worktree do Orca quản) hay không, và theo hình nào. Đánh giá theo hai tiêu chí: dễ theo dõi (card, terminal, comment trên worktree) và session độc lập (context riêng cho mỗi agent), không dùng metric chi phí cứng.

## Notes

- Domain: vận hành agent của luna. Orca là công cụ cá nhân: framework code không được phụ thuộc Orca CLI, orchestrate giữ nguyên quy ước `.worktrees/`; worktree của agent Orca để Orca tự chọn vị trí.
- Agent Orca dispatch dùng opencode làm agent CLI (không phải claude) - user order 2026-11-06; mọi spike và dispatch sau này chạy `--agent opencode`.
- Đọc `agent-skills/orchestrate/SKILL.md` và `agent-skills/curate/` trước khi làm ticket; lệnh Orca theo skill `orca-cli`.
- Trong giai đoạn spike, agent Orca nhận việc qua demo đã chạy được: `orca worktree create --agent claude --prompt ...`, theo dõi qua `terminal wait --for tui-idle` + `terminal read --screen`.
- Không quan hệ tới các backlog item đang mở: `background-curate-outside-the-main-session`, `feat-episodic-recall-by-time-and-by-file`, `chore-re-measure-subagent-management` (quyết định của user 2026-11-06).

## Decisions so far

- [Spike: dispatch một task implementer qua Orca thay vì subagent](tickets/01-spike-orchestrate-implementer-qua-orca.md): chạy được, sạch - 1m32s, $0.20; brief một lần tự chứa là đủ, kết quả đọc qua `tui-idle` + screen, brief phải quy định cứng format báo cáo.
- [Spike: chạy một stage cơ học của curate như agent Orca nền](tickets/02-spike-curate-stage-qua-orca.md): chưa chạy được isolated - prep ghi thẳng vào bank (`prep.mjs:90`), cần `--out` hoặc copy bank; finding chính của spike.

## Not yet specified

- Cách coordinator gửi brief cho agent Orca và nhận kết quả về: terminal send một lần, ghi file, hay orchestration mailbox - chưa sắc vì phụ thuộc kết quả hai spike.
- Model bands S/M/L hiện tại map lên `--model`/`--effort` của Orca agent ra sao.
- Ranh giới chính xác: những call nào ở lại subagent cùng session (plan, review?) sau khi thấy spike.
- Nơi map này ghi quyết định cuối: proposal nằm ở `docs/proposals/` hay bank `work/<project>/docs/` - quyết lúc viết.
- Spike curate lộ ra một thay đổi code ứng viên: flag `--out` cho `bank curate prep` để stage chạy isolated (agent đề xuất, cần duyệt) - quyết trong ticket ranh giới dispatch xem có thuộc proposal không.
- Spike implementer gợi ý: brief cho agent Orca cần quy định cứng dòng báo cáo máy đọc được (red evidence, pass/fail, sha) - thuộc ticket đường về kết quả.

## Out of scope

- Review flow với worktree linked PR (`worktree create --pr`) - không thuộc phạm vi user chọn.
- Episodic recall bằng Orca session search - thuộc item `feat-episodic-recall-by-time-and-by-file`.
- Automations theo lịch (morning brief, warm-up).
- Chạy curate nền ngoài main session - thuộc item `background-curate-outside-the-main-session` (parked); map này chỉ nhìn tầng dispatch của curate, không hấp thụ item.
