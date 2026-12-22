# Bank UI: giao diện web cục bộ

!!! abstract "Tóm tắt trong 10 giây"
    `bank ui` mở trang web cục bộ tại `http://127.0.0.1:4777` để duyệt file trong bank, kiểm tra sức khỏe context, theo dõi Kanban backlog, xem cấu hình Guards và mở tài liệu hướng dẫn.
    Giao diện chỉ cho phép commit cục bộ trong bank (không push) và đưa file bị xóa vào thùng rác để khôi phục khi cần.
    Nguồn chính thức: `docs/map/bank-ui.md`, `bin/feature/live/serve.mjs` và `bin/feature/ui/`.

## Mở giao diện

```sh
bank ui              # mở http://127.0.0.1:4777 trên trình duyệt
bank ui 4800 --no-open   # chọn cổng khác và không tự mở trình duyệt
```

Server chỉ lắng nghe trên `127.0.0.1` (cổng mặc định lấy từ `serve.http_port` trong `config/defaults.json`). Nếu cổng đã có một phiên `bank ui` đang chạy, lệnh chỉ mở lại trình duyệt.

## Các khu vực chính trong giao diện

### Thanh đầu trang (Header)

- **Curate notice**: dòng trạng thái từ `curateNoticeLine()` cho biết dự án hiện tại còn bao nhiêu log chờ `/curate`.
- **Unpushed badge**: hiển thị số commit chưa push trong bank (`git rev-list --count @{u}..HEAD`); tự ẩn khi chưa có upstream hoặc bằng `0`.
- **Nút hành động**: mở nhanh khung **Guards** (`#guards`), mở **Guide** (`/guide/`), và nút **Commit** (`POST /api/commit`) để tạo commit snapshot cục bộ trong bank mà không push (file nghi chứa secret được giữ lại).

### Hai thẻ trên Dashboard

<div class="grid cards" markdown>

-   :material-heart-pulse:{ .lg } **Bank check (`GET /api/check`)**

    ---

    Hiển thị lỗi/cảnh báo từ `bank check` cùng thanh 8 phần (`z.session`) so sánh tổng dung lượng context phiên sau với ngưỡng cấu hình `context.total_warn_chars` (mặc định `60,000` ký tự).

-   :material-tune-variant:{ .lg } **Session context (`GET /api/context`)**

    ---

    Liệt kê phần luôn nạp (`protocol`, `glossary`, global rules/skills) và công tắc bật/tắt (`rules`, `index`, `skills`, `works`) kèm hàng công tắc riêng cho subagent (`rules`, `skills`).

</div>

Thay đổi công tắc trên Dashboard ghi cùng file cờ như lệnh `bank context off|on` (áp dụng cho phạm vi dự án hiện tại nếu server mở từ một git repo, ngược lại là global).

### Các tab duyệt nội dung

Thanh tab gồm **All**, **Rules**, **Knowledge**, **Work**, **Docs**, **Skills** và **Kanban**:

- **Duyệt cây và lọc**: lọc theo dự án, tìm kiếm ngữ nghĩa (trên `knowledge/`), lọc chip `curated`/`dead`, trạng thái backlog, `@assignee`, `waits-on:`, `drift:` và loại tài liệu. File `.html` trong `work/<p>/docs/` hoặc `docs/` có nút mở xem riêng trong sandbox CSP (`GET /api/open`).
- **Kanban**: gom các mục backlog theo cột trạng thái. Bạn có thể kéo thẻ sang cột khác — **ngoại trừ cột `done`** — để gọi `POST /api/backlog-status`; quy tắc làn và lý do không cho kéo thẳng sang `done` xem ở [Backlog](backlog.md). Mặc định là swimlane theo mục cha (đổi sang cột hoặc theo tag bằng thanh công cụ); ở swimlane, menu `⚙ Columns n/7 ▾` trên thanh công cụ cho ẩn từng cột trạng thái (mỗi trạng thái kèm số mục, nút `Show all` hiện lại tất cả); cột ẩn biến khỏi lưới, cột cuối cùng không thể ẩn, số đếm trên đầu làn vẫn liệt kê trạng thái ẩn bằng viền nét đứt, và lựa chọn được nhớ riêng cho từng bank; thẻ có chip tag, thêm hoặc bỏ tag ngay trên thẻ. Các thẻ mở lâu còn có chip `idle <n>d`.
- **Guards view (`#guards`)**: mở từ nút **Guards** trên thanh đầu trang (chế độ chỉ đọc). Các guard được nhóm theo thời điểm hook, hiển thị nhãn `block` (đỏ) hoặc `inject` (xanh), số lượt kích hoạt, mô tả hành vi và phần Declaration đóng sẵn; quy tắc viết và chạy guard xem ở [Guards](guards.md).

## Thùng rác và khôi phục

Xóa một file trong `bank ui` không xóa vĩnh viễn ngay mà chuyển file vào thùng rác riêng của bank tại `<bank>/.cache/ui-trash` (có thể ghi đè qua `BANK_TRASH`). Trong giao diện luôn có mục khôi phục (**Restore**) để đưa file về vị trí cũ nếu đích chưa có file trùng tên, hoặc dọn theo loại file. Thùng rác tự dọn các mục quá hạn theo `trash.max_age_days` trong `config/defaults.json`.

## Phục vụ `/guide/` và `/overview/`

- **`/guide/`**: phục vụ bộ trang hướng dẫn tĩnh trong `site/`. Nếu `site/` chưa dựng hoặc có file nguồn mới hơn bản dựng trong `docs/guide/` hay `mkdocs.yml`, `bank ui` thử chạy `uvx --with mkdocs-material --with mkdocs-static-i18n mkdocs build`; nếu máy chưa có `uvx`, cần tự dựng `site/` trước khi mở `/guide/`.
- **`/overview/`**: phục vụ trực tiếp 10 file sơ đồ HTML tự chứa trong `docs/overview/` (dùng chung một nguồn, không nhân bản sang `docs/guide/`).
