# Luna Bank Framework: hướng dẫn hành vi

Hướng dẫn giúp bạn nắm hệ thống chạy ra sao mà không phải đọc code hay spec.
Mỗi trang bắt đầu bằng cái nhìn nhanh, rồi đi sâu vào các nhánh hành vi khi bạn cần.
Spec và protocol vẫn là nguồn định nghĩa chính thức; mỗi trang nêu nguồn của mình.

## Chọn trang theo câu hỏi

| Bạn muốn biết | Trang |
|---|---|
| Bank lưu gì và lưu ở đâu? | [Memory Bank](memory-bank.md) |
| Code trong `bin/` được tổ chức theo các layer nào, và thêm lệnh mới ở đâu? | [Kiến trúc code](architecture.md) |
| Agent nhận gì khi mở phiên, và hook làm gì? | [Hooks](hooks.md) |
| Việc nào đang chờ, và Kanban hoạt động ra sao? | [Backlog](backlog.md) |
| Log được xử lý thành tri thức thế nào? | [Curate](curate.md) |
| Việc được chia cho agent khác ra sao, và tôi chờ gì? | [Orchestration](orchestration.md) |
| pstack có những playbook, skill, principle nào và chạy qua lead/dispatcher ra sao? | [pstack](pstack.md) |
| Hệ thống đo chính nó thế nào? | [Audit](audit.md) |
| Hành vi nào được kiểm tra tự động? | [Guards](guards.md) |
| Tìm thông tin trong bank thế nào, và khi tìm lỗi thì sao? | [Search](search.md) |
| Hệ thống kiểm chứng code, hành vi và prompt thế nào? | [Verification](verification.md) |

Mỗi topic có một tab trên thanh header.
Khi thêm trang, thêm một dòng trong bảng này và một dòng trong `mkdocs.yml`.
