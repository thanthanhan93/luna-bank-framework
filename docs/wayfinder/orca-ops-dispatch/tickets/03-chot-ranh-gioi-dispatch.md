# Chốt ranh giới dispatch: call nào sang Orca, call nào ở lại

Label: `wayfinder:grilling` (HITL)
Claimed: `orca-dispatch-map-1106` 2026-11-06

## Question

Dựa trên hai spike: những call loại nào của orchestrate và curate chuyển sang agent Orca (session độc lập, theo dõi qua card), những call nào ở lại subagent cùng session (vd: plan, review cần context của coordinator), và tiêu chí phân biệt là gì? Quyết định này khóa mọi ticket sau.

Blocked by: [01-spike-orchestrate-implementer-qua-orca](01-spike-orchestrate-implementer-qua-orca.md), [02-spike-curate-stage-qua-orca](02-spike-curate-stage-qua-orca.md)

## Resolution (closed 2026-11-06)

Hai thinker độc lập (`glm-5p3`, `claude-sonnet-5-5`) về cùng một split; user duyệt 2026-11-06.

**Sang agent Orca:**
- Implement call và parallel task call - worktree riêng do Orca tạo; fix call chạy tiếp trong cùng worktree Orca qua `terminal send` để giữ chuỗi commit (spike 1 chứng minh cơ chế).
- Proposal writing - điều kiện: rulings đã chốt nằm trong file, brief trỏ tới file thay vì kể lại prose; proposal ngắn hoặc draft xoắn ruling mới với user → ở lại.
- Plan writing - ứng viên tốt nhất: input đã là file (proposal + item), retelling ~0; dùng `agent launch` ngay trong item worktree để plan land đúng chỗ không cần merge/copy.

**Ở lại subagent cùng session:** fact-gathering S-tier, plan review (findings `[high]` nuốt thẳng revise call), code/doc review (triage cần context coordinator), verify (verifier-only). **HITL luôn ở main session.**

**Curate:** stage cơ học (prep, extract per batch, draft) chạy bằng `agent launch` trong main checkout, ghi thẳng bank `.cache/curate/<run>/` (ghi bình thường của curate, không cần flag `--out`); apply và mọi bước có user ở main session. Có thể dùng cùng worktree vì worktree không đổi việc session load bank - tính independent cần thiết là cô lập context + run dir + role prompt, không phải cô lập thông tin bank.

Điều kiện mở (theo dõi sau, không block): review thường xuyên >10 phút → cân nhắc chuyển sang Orca để có card.

Corrected by `docs/proposals/2026-11-06-orca-dispatch.md` (decisions 1 and 3): sequential implement runs in the item worktree, the plan is saved to the bank, prep stays in the main session, and the curate writer is added as a stage.
