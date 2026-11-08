# Wayfinder map: Orca trong tầng dispatch của orchestrate và curate

Label: `wayfinder:map` (local markdown tracker). Tickets là các file con trong `tickets/`.

## Destination

Một proposal ghi quyết định: có đưa tầng dispatch của orchestrate và curate - những nơi hiện gọi subagent trong cùng session - sang agent Orca (session độc lập, worktree do Orca quản) hay không, và theo hình nào. Đánh giá theo hai tiêu chí: dễ theo dõi (card, terminal, comment trên worktree) và session độc lập (context riêng cho mỗi agent), không dùng metric chi phí cứng.

## Notes

- Item: chore-orca-dispatch-wayfinder-map
- Domain: vận hành agent của luna. Orca là công cụ cá nhân: framework code không được phụ thuộc Orca CLI, orchestrate giữ nguyên quy ước `.worktrees/`; worktree của agent Orca để Orca tự chọn vị trí.
- Agent Orca dispatch dùng opencode làm agent CLI (không phải claude) - user order 2026-11-06; mọi spike và dispatch sau này chạy `--agent opencode`.
- Đọc `agent-skills/orchestrate/SKILL.md` và `agent-skills/curate/` trước khi làm ticket; lệnh Orca theo skill `orca-cli`.
- Trong giai đoạn spike, agent Orca nhận việc qua demo đã chạy được: `orca worktree create --agent claude --prompt ...`, theo dõi qua `terminal wait --for tui-idle` + `terminal read --screen`.
- Không quan hệ tới các backlog item đang mở: `background-curate-outside-the-main-session`, `feat-episodic-recall-by-time-and-by-file`, `chore-re-measure-subagent-management` (quyết định của user 2026-11-06).

## Decisions so far

- [Spike: dispatch một task implementer qua Orca thay vì subagent](tickets/01-spike-orchestrate-implementer-qua-orca.md): chạy được, sạch - 1m32s, $0.20; brief một lần tự chứa là đủ, kết quả đọc qua `tui-idle` + screen, brief phải quy định cứng format báo cáo.
- [Spike: chạy một stage cơ học của curate như agent Orca nền](tickets/02-spike-curate-stage-qua-orca.md): chưa chạy được isolated - prep ghi thẳng vào bank (`prep.mjs:90`), cần `--out` hoặc copy bank; finding chính của spike.
- [Chốt ranh giới dispatch](tickets/03-chot-ranh-gioi-dispatch.md): implement/fix + proposal + plan → Orca (fix tiếp việc trong cùng worktree, plan launch trong item worktree nhưng plan lưu ở bank chứ không land trên item branch; sequential implement chạy trong item worktree - điều chỉnh do proposal sửa); fact-gathering, review, verify → ở lại; curate stage LLM (extract, writer - thêm bởi proposal, draft; prep ở lại main - điều chỉnh do proposal sửa) `agent launch` tại main checkout ghi thẳng bank, bỏ `--out`. Hai thinker đồng thuận, user duyệt.
- [Chốt đường về kết quả và cách coordinator giám sát](tickets/04-duong-ve-ket-qua-va-giam-sat.md): brief một lần trỏ file + dòng báo cáo cuối cứng; kết quả về qua artifact (plan done lines, files) + một lần đọc screen; card comment cho người nhìn; agent CLI opencode, model theo band orchestrate; proposal cuối ở `docs/proposals/`.
- [Spike: so sánh context load của subagent và agent Orca](tickets/06-spike-so-sanh-context-subagent-va-orca.md): inject có parity (cả hai full ~15 block, 28.7K tokens đầu session); khác biệt là return path, Lumen context phải set tay trong session Orca mới, và session record tách riêng. Independency = cô lập lịch sử hội thoại, không cô lập thông tin bank.
- [Viết proposal Orca dispatch](tickets/05-viet-proposal-orca-dispatch.md): proposal ở `docs/proposals/2026-11-06-orca-dispatch.md` - đích đến đạt khi user duyệt proposal (hiện chờ duyệt).

## Not yet specified

<!-- (trống - mọi mù đã graduate hoặc quyết xong) -->

## Out of scope

- Review flow với worktree linked PR (`worktree create --pr`) - không thuộc phạm vi user chọn.
- Episodic recall bằng Orca session search - thuộc item `feat-episodic-recall-by-time-and-by-file`.
- Automations theo lịch (morning brief, warm-up).
- Chạy curate nền ngoài main session - thuộc item `background-curate-outside-the-main-session` (parked); map này chỉ nhìn tầng dispatch của curate, không hấp thụ item.
