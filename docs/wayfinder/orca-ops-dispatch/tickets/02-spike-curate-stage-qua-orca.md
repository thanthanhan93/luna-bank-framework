# Spike: chạy một stage cơ học của curate như agent Orca nền

Label: `wayfinder:task` (AFK)
Claimed: `orca-dispatch-map-1106` 2026-11-06

## Question

Chạy một stage cơ học của curate (extract hoặc dedup trên một batch log thật) như một agent Orca nền, thay vì subagent cùng session: stage đó cần context gì từ bank, đọc ghi gì, card/terminal theo dõi được bao nhiêu, session độc lập có giúp gì cho pipeline dồn log hay không? Ghi lại ma sát.

Kết quả là đầu vào trực tiếp cho ticket "Chốt ranh giới dispatch". Link evidence vào ticket này.

## Resolution (closed 2026-11-06)

Chưa chạy được stage - và đó là finding. Agent `orca-spike-curate` đọc đúng skill, xác định lệnh là `bank curate prep --project luna-bank-framework --batch N`, nhưng không chạy vì prep ghi run dir cố định tại `$MEMORY_BANK/.cache/curate/<run>/` (`bin/feature/curate/prep.mjs:90`, `bin/entity/run.mjs:9`), không có flag đổi thư mục output - ràng buộc "không chạm bank" của spike khiến stage không chạy isolated được.

- Ma sát gốc: curate stage đọc ghi thẳng vào bank, không có đường output riêng; cách vượt là trỏ `MEMORY_BANK` sang bản copy của bank, hoặc thêm flag `--out` cho prep (agent khuyến nghị flag, sửa nhỏ).
- Với dispatch qua Orca: session độc lập chạy được nhưng stage cần quyền ghi bank hoặc cơ chế output tách biệt - quyết định này về ticket "Chốt ranh giới dispatch".
