# Luna Bank Framework: hướng dẫn hành vi

Hướng dẫn giúp bạn nắm hệ thống chạy ra sao mà không phải đọc code hay spec.
Mỗi topic là một tab trên thanh header. Đọc theo thứ tự bảng dưới: từ "bank chứa gì" đến "bank được cập nhật thế nào".

## Đọc theo thứ tự

| # | Topic | Loại trang | Trả lời câu hỏi |
|---|---|---|---|
| 1 | [Memory Bank](memory-bank.md) | Cấu trúc | Bank có những layer và loại file nào, file nào được vào layer nào? |
| 2 | [Hooks](hooks.md) | Quy trình (một session) | Mỗi sự kiện của session kích hoạt gì, chặn gì, để lại gì? |
| 3 | [Backlog](backlog.md) | Quy trình (một item) | Một item đi qua các lane nào, ai đổi trạng thái, Kanban hiển thị gì? |
| 4 | [Curate](curate.md) | Quy trình (một log) | Log trở thành rule, skill, note trong bank bằng cách nào? |

## Sắp có

| Topic | Loại trang | Trả lời câu hỏi |
|---|---|---|
| Orchestration và Orca | Theo vai | Dispatcher, brainstormer, lead, worker, reviewer làm gì; pstack điều phối ra sao? |
| Audit và measures | Đo lường | Đo gì, dữ liệu từ đâu, đọc kết quả thế nào? |
| Guards | Cấu trúc | Guard là gì, chạy lúc nào, làm sao biết nó hoạt động? |
| Search | Quy trình (một truy vấn) | Tìm ra note bằng cách nào, khi nào hỏng? |

## Cách đọc một trang

- **Trang quy trình:** mở đầu bằng tóm tắt 3 dòng, một sơ đồ, rồi mỗi giai đoạn một bảng (khi nào chạy, ai làm, gì chặn, để lại gì, measure nào phủ, cách kiểm).
- **Trang cấu trúc:** mở đầu bằng sơ đồ các phần, rồi mỗi phần một bảng (giữ gì, đường dẫn, ai ghi, ai đọc, điều kiện để được vào, cách kiểm).
- **Mọi trang:** claim nào chưa kiểm chứng được đều ghi "chưa kiểm chứng"; đường dẫn file và số dòng chỉ nằm ở mục Nguồn cuối trang.

Quy tắc viết và cập nhật trang: `docs/policies/behavior-guide.md`.
