# Luna Bank Framework: hướng dẫn hành vi

Hướng dẫn giúp bạn nắm hệ thống chạy ra sao mà không phải đọc code hay spec.
Mỗi trang bắt đầu bằng cái nhìn nhanh, rồi đi sâu vào các nhánh hành vi khi bạn cần.
Spec và protocol vẫn là nguồn định nghĩa chính thức; mỗi trang nêu nguồn của mình.

## Chọn trang theo câu hỏi

### Bắt đầu

| Bạn muốn biết | Trang |
|---|---|
| Bank lưu gì và lưu ở đâu? | [Memory Bank](memory-bank.md) |

### Bộ nhớ

| Bạn muốn biết | Trang |
|---|---|
| Tìm thông tin trong bank thế nào, và khi tìm lỗi thì sao? | [Search](search.md) |
| Log được xử lý thành tri thức thế nào? | [Curate](curate.md) |
| Hệ thống đo chính nó thế nào? | [Audit](audit.md) |

### Tự động trong session

| Bạn muốn biết | Trang |
|---|---|
| Agent nhận gì khi mở phiên, và hook làm gì? | [Hooks](hooks.md) |
| Hành vi nào được kiểm tra tự động? | [Guards](guards.md) |

### Công việc và điều phối

| Bạn muốn biết | Trang |
|---|---|
| Việc nào đang chờ, và Kanban hoạt động ra sao? | [Backlog](backlog.md) |
| Việc được chia cho agent khác ra sao, và tôi chờ gì? | [Orchestration](orchestration.md) |
| pstack có những playbook, skill, principle nào và chạy qua lead/dispatcher ra sao? | [pstack](pstack.md) |

### Chất lượng

| Bạn muốn biết | Trang |
|---|---|
| Hệ thống kiểm chứng code, hành vi và prompt thế nào? | [Verification](verification.md) |
| Code trong `bin/` được tổ chức theo các layer nào, và thêm lệnh mới ở đâu? | [Kiến trúc code](architecture.md) |

Mỗi topic có một tab trên thanh header.
Khi thêm trang, thêm một dòng trong bảng này và một dòng trong `mkdocs.yml`.
