# Commands và Skills của framework

!!! abstract "Tóm tắt trong 10 giây"
    Framework cung cấp **7 slash command** trong `prompts/commands/` (để người dùng gọi trực tiếp vai trò hoặc thao tác định kỳ) và **9 framework skill** trong `prompts/skills/` (cho tác vụ kiểm toán, đánh giá prompt, chuẩn tài liệu và tiện ích).
    Tất cả được `bank setup` symlink vào thư mục skill/command của CLI; kỹ năng học từ dự án nằm riêng trong `<bank>/skills/`.
    Nguồn chính thức: `prompts/commands/*/SKILL.md` và `prompts/skills/**/SKILL.md`.

## Slash commands (`prompts/commands/`)

Mỗi thư mục dưới `prompts/commands/` là một lệnh có thể gọi bằng `/<tên>` trong phiên làm việc:

| Lệnh | Mục đích |
|---|---|
| `/curate` | Xử lý log phiên thành rule hoặc skill trong bank; chỉ chạy khi người dùng gọi hoặc yêu cầu rõ ràng. |
| `/handoff` | Ghi các mục Settled, Pending và Next vào file handoff (log phiên hoặc `memory/<YYYY-MM-DD>-<HHMM>-handoff.md`), trả về đường dẫn và in một dòng `/compact` sẵn dùng. |
| `/lead` | Chạy trọn một backlog item từ đầu đến cuối: giao implementer/reviewer, kiểm tra diff và mở PR (không tự merge). |
| `/log` | Ghi hoặc cập nhật session log hiện tại vào `work/<project>/log/` trong bank ngay lập tức. |
| `/map` | Viết hoặc làm mới `docs/map.md` (bản đồ dự án cho agent); chỉ chạy khi gọi `/map`. |
| `/overview` | Viết hoặc viết lại note tổng quan con trỏ của một dự án trong memory bank; chỉ chạy khi gọi `/overview`. |
| `/shot` | Đọc ảnh chụp màn hình đang nằm trong clipboard (chụp vùng bằng `Cmd+Ctrl+Shift+4` trước). |

## Framework skills (`prompts/skills/`)

Các skill dưới `prompts/skills/` đi kèm mã nguồn framework để phục vụ kiểm toán, đánh giá và tiện ích dùng chung:

| Skill | Nhóm | Mục đích |
|---|---|---|
| `audit-knowledge` | `audit` | Kiểm toán chất lượng knowledge note (nhánh ghi) và hiệu quả tìm kiếm `search`/INDEX (nhánh đọc) qua hai cửa sổ thời gian liền kề. |
| `clean-rules` | `audit` | Rà soát, gom trùng, nén gọn hoặc đối chiếu `rules/<scope>/` và `skills/<scope>/` với prompt của framework. |
| `session-analysis` | `audit` | Đo chi phí, mức dùng context và lãng phí theo từng agent từ transcript phiên, rồi giải thích các agent bị gắn cờ. |
| `evaluate-prompt-change` | `evaluation` | Chọn phương pháp eval, chạy kiểm tra tĩnh (`Static`) và đề xuất kiểm tra mô hình khi sửa prompt, skill, command, agent hoặc hook output. |
| `9router-web-tool` | `utility` | Cổng tìm kiếm web và đọc URL qua 9Router (điều phối tới `9router-web-search` và `9router-web-fetch`). |
| `gemini-research` | `utility` | Nghiên cứu câu hỏi, tài liệu ngoài, so sánh thư viện hoặc phản biện qua ứng dụng Gemini trên macOS mà không tốn quota Antigravity. |
| `project-standard` | `utility` | Chuẩn nội dung khi viết hoặc sửa tài liệu `goal`, `spec`, `ADR`, `map` hoặc `measures` của dự án. |
| `switch-agy-account` | `utility` | Đổi tài khoản Antigravity (`agy`) đang hoạt động khi lead hoặc worker chạm quota và còn tài khoản khác có quota. |
| `ui-verification` | `utility` | Kiểm tra giao diện đã render (`bin/feature/ui/`, mock, hoặc `docs/guide/`) bằng số đo trước và chỉ chụp ảnh khi cần nhìn bằng mắt. |

!!! tip "Phân biệt với `pstack` và bank skills"
    - Bộ playbook, skill và principle của plugin `pstack` nằm ở trang [pstack](pstack.md).
    - Skill riêng do bạn hoặc `/curate` tạo cho từng dự án được lưu trong kho bank (`<bank>/skills/<project>/` hoặc `skills/global/`), không nằm trong `prompts/skills/` của framework.
