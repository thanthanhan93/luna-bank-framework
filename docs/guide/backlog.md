# Backlog và Kanban hoạt động như thế nào

**Backlog** (danh sách đầu việc mở của một dự án trong **bank**) theo dõi mọi mục công việc vượt quá một phiên làm việc, từ lúc còn là ý tưởng thô cho tới khi PR được merge hoặc đóng thủ công.
Luồng trạng thái chạy mỗi khi agent, **dispatcher** (phiên điều phối giao việc) hoặc bạn gọi lệnh `bank backlog`, kéo thẻ trên tab **Kanban** trong `bank ui`, hoặc khi hook đầu phiên chạy `backlog sync --bg` để đối chiếu PR trên GitHub.
Bạn theo dõi tiến độ trên bảng Kanban hoặc `backlog list`, gỡ các mục `blocked`, xử lý cảnh báo lệch trạng thái (**drift**) và đóng các mục không đi qua PR.

## Vòng đời của một mục backlog

Mỗi mục đi qua 7 làn (**lane** — giá trị trường `status:` trong phần đầu file).
Người duy nhất được phép chạy `backlog status` là **status mover** (dispatcher nếu đang điều phối mục đó, ngược lại là phiên đang giữ liên kết nhánh); mọi phiên khác chỉ ghi nhận tiến độ bằng `backlog comment`.

```mermaid
flowchart LR
    triage["triage<br/>Ý tưởng"] -->|"Có Intent"| ready["ready<br/>Sẵn sàng"]
    todo["todo<br/>Chờ điều kiện"] -->|"Xong chờ"| ready
    ready -->|"Mover:<br/>claim + assign"| running["running<br/>Đang làm"]
    running -->|"Mover:<br/>mở PR"| review["review<br/>Chờ review"]
    running -.->|"Cần bạn<br/>duyệt"| blocked["blocked<br/>Chờ bạn"]
    review -.->|"Chờ bạn"| blocked
    blocked -.->|"Gỡ chặn"| running
    review -->|"PR merge /<br/>done"| done["done<br/>Hoàn thành"]
```

## Từng giai đoạn của một mục

### 1. Tạo mục mới và phân làn đầu vào (`triage`, `todo`, `ready`)

Khi một công việc kéo dài qua nhiều phiên hoặc mở PR chưa merge ngay trong phiên, agent tạo file mục dưới `work/<p>/backlog/<id>.md` bằng `bank backlog add`.
Mỗi mục bắt buộc có `kind` thuộc một trong 4 loại: `fix` (khôi phục hành vi đúng), `feat` (thêm hành vi mới), `chore` (tài liệu, tái cấu trúc, dữ liệu không đổi hành vi), hoặc `decision` (đích đến là một quyết định được ghi lại).

Hệ thống tự tính làn đầu vào theo hàm `deriveLane()`:

- Thiếu `Intent:` (một dòng nêu lý do và đích hoàn thành kiểm chứng được): vào `triage`.
- Có `Intent:` và có `waits-on:` (trỏ tới một mã mục đang mở hoặc một điều kiện chờ dạng văn bản): vào `todo`.
- Có `Intent:` và không có `waits-on:` (hoặc mã mục trong `waits-on:` đã nằm trong `done/`): vào `ready`, không cần có `assignee:` trước.

Mục có thể khai báo thêm `Parent:` (liên kết tới mục cha đang mở hoặc đã đóng), `Measure:` (mã chỉ số audit mục này nhắm tới), và với `kind: fix` cần có `Cause:` (vị trí đầu tiên hệ thống sai) cùng `catchable: yes|no` (quy trình có nên bắt được lỗi này không) trước khi đóng.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Khi tạo việc mới bằng `bank backlog add`, hoặc cập nhật `--intent` / `--waits-on` qua `bank backlog status` không chỉ định làn đích |
| **Ai làm** | Phiên làm việc hoặc dispatcher gọi `backlog add`; `deriveLane()` tự quyết định `triage`, `todo` hoặc `ready` |
| **Điều kiện chặn** | Thiếu `--kind`, tiêu đề rỗng hoặc quá `5` từ, mã `id` sai định dạng hoặc quá `60` ký tự, trùng `id`, `--waits-on` thiếu `--intent` hoặc trỏ chính mình / mục đã đóng |
| **Để lại gì** | File `work/<p>/backlog/<id>.md` với `created:`, `kind:`, `status:`, mục `Todo:` rỗng và một dòng `backlog:add` trong `work/<p>/ledger/<YYYY-MM>.jsonl` |
| **Measure phủ** | Chưa kiểm chứng (không có script đo riêng cho bước tạo mục) |
| **Cách kiểm** | `node bin/bank.mjs backlog list` hoặc `node bin/bank.mjs backlog show <id>` |

---

### 2. Nhận việc và thực thi (`claim`, `assign`, `running`)

Trước khi bắt đầu sửa mã hoặc gọi worker, **status mover** gắn mục với một nhánh làm việc riêng bằng `backlog claim <id>`, ghi người phụ trách bằng `backlog assign <id> <agent>`, rồi chuyển làn sang `running` (kèm `--dispatch <ctx_id>` nếu một Orca worker nhận chạy).

- **Item link** (`work/<p>/backlog/<id>.claim`): file 3 dòng ghi tên nhánh (dòng 1), đường dẫn tuyệt đối tới git common dir `checkout:` (dòng 2) và mốc thời gian ISO `linked:` (dòng 3).
- Chạy `backlog claim <id>` không kèm cờ chỉ được phép trong một **worktree** (thư mục làm việc git tách nhánh dưới `.worktrees/<slug>-<MMDD>`); lệnh từ chối main checkout và trạng thái detached HEAD.
- Dispatcher đứng ngoài worktree có thể nhận thay bằng `backlog claim <id> --branch <b> --checkout <dir>`.
- Trong lúc làm, tiến độ từng bước nhỏ trên nhánh được cập nhật bằng `backlog todo <id>` (`--add`, `--done <n,...>`, `--replace <n> "<text>"`).
- Chỉ số các dòng Todo mở (`1..N`) được đánh lại sau mỗi lần gọi, nên cần chạy `backlog show <id>` trước mỗi lượt `--done` và gộp tất cả chỉ số đã xong vào một lệnh.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Ngay khi có người nhận làm mục `ready` và trước khi khởi chạy worker |
| **Ai làm** | Status mover gọi `backlog claim`, `backlog assign`, `backlog status <id> running`; phiên làm việc cập nhật `backlog todo` và `backlog comment` |
| **Điều kiện chặn** | Chạy `claim` ở main checkout hoặc detached HEAD, mục đã có nhánh khác giữ, chuyển `running` khi thiếu `assignee:` hoặc `waits-on:` vẫn trỏ mục đang mở |
| **Để lại gì** | File `<id>.claim`, frontmatter cập nhật `assignee:`, `status: running`, `dispatch:`, `touched:`, dòng lịch sử trong `## Comments` và sự kiện `backlog:claim` / `backlog:assign` / `backlog:status` trong sổ hành động |
| **Measure phủ** | `backlog-throughput-and-merge-time`, `orchestrate-handoff-to-merge-hours-median` |
| **Cách kiểm** | `node bin/bank.mjs backlog show <id>` và `node bin/bank.mjs backlog list` |

---

### 3. Mở PR và chờ review (`review`)

Trước khi mở PR, phiên làm việc đánh dấu xong các dòng `Todo:` đã hoàn thành trên nhánh.
`Todo:` chỉ chứa các bước làm trên nhánh trước khi merge; không ghi bước merge hay `backlog done` vào `Todo:`, còn việc phải chạy sau merge được tách thành mục riêng trước khi mở PR.

Sau khi PR mở (hoặc khi dispatcher nhận `worker_done` báo đã mở/cập nhật PR), status mover chuyển mục sang `review` bằng `backlog status <id> review`.
Ở mỗi lượt kiểm tra trạng thái (**reconcile**), dispatcher đối chiếu `backlog list` với danh sách PR mở để đẩy mục `running` có PR mở sang `review` và đẩy mục `ready` đã có link + người làm sang `running`.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Ngay sau khi mở PR (hoặc cập nhật PR sau vòng sửa) và khi đối chiếu trạng thái |
| **Ai làm** | Status mover chạy `backlog status <id> review` |
| **Điều kiện chặn** | Mục chưa có `Intent:` (lỗi rời `triage`) hoặc bị khóa ghi đồng thời vượt quá `10` giây |
| **Để lại gì** | Frontmatter `status: review`, `touched:`, cache `backlog-sync.json` ghi `prState: "OPEN"` kèm số PR sau lần `backlog sync` kế tiếp |
| **Measure phủ** | `backlog-throughput-and-merge-time` |
| **Cách kiểm** | `node bin/bank.mjs backlog list` (hiển thị `[review]` và `PR <n>` nếu cache đã đồng bộ) |

---

### 4. Tạm dừng chờ bạn quyết định (`blocked`)

Làn `blocked` dùng khi mục cần quyết định trực tiếp từ bạn (duyệt kế hoạch, duyệt merge PR hoặc chọn phương án).
Khi chuyển vào `blocked`, lệnh `backlog status <id> blocked --comment "<việc cần bạn làm>"` bắt buộc phải kèm `--comment` để giải thích rõ bạn cần làm gì; `backlog list` sẽ in dòng bình luận cuối cùng đó ngay dưới tên mục.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Khi công việc dừng chờ duyệt kế hoạch, duyệt merge hoặc quyết định từ bạn |
| **Ai làm** | Status mover chạy `backlog status <id> blocked --comment "..."`, hoặc bạn kéo thẻ vào cột `blocked` trong `bank ui` |
| **Điều kiện chặn** | Thiếu `--comment` (trong CLI), hoặc mục chưa có `Intent:` |
| **Để lại gì** | Frontmatter `status: blocked`, `touched:`, một dòng mới trong `## Comments` và sự kiện `backlog:status` trong sổ hành động (riêng kéo thả trong `bank ui` không ghi sổ hành động) |
| **Measure phủ** | Chưa kiểm chứng (không có script đo riêng cho thời gian chờ ở làn `blocked`) |
| **Cách kiểm** | `node bin/bank.mjs backlog list` (hiện dòng `blocked: ...` ngay bên dưới mục) |

---

### 5. Đóng mục và tự mở khóa mục chờ (`done` và `backlog sync`)

Một mục chuyển sang `done` theo một trong hai đường:

1. **Tự động qua `backlog sync`:** Chạy nền (`backlog sync --bg`) mỗi khi mở phiên ở Claude Code, OpenCode, Antigravity, hoặc chạy trực tiếp bằng tay.
   Hệ thống dùng `gh` kiểm tra **landing PR** (PR có nhánh nguồn trùng dòng 1 của `<id>.claim` và nhánh đích là nhánh mặc định của repo).
   Nếu không có landing PR nào đang mở và có landing PR đã merge **sau thời điểm `linked:`**, `closeItem()` chuyển file sang `work/<p>/backlog/done/<id>-<YYYY-MM-DD>.md`, đặt `status: done`, xóa `waits-on:`, thêm dòng `Done: PR <n> merged <date>, branch <b>`, xóa file `.claim`, xóa mục cache và ghi sự kiện `merge` vào sổ hành động.
   Ngay sau đó, `sync` quét mọi mục `todo` có `waits-on:` trỏ tới mã mục vừa đóng, xóa `waits-on:` và tự đẩy chúng sang `ready`.
2. **Đóng thủ công qua `backlog done <id> [--evidence <path>] [--force]`:** Dùng cho quyết định không cần PR, mục cha đã xong hết mục con, PR gộp hoặc merge ngoài GitHub.
   Theo giao thức, trước khi đóng tay phải `git fetch` và xác nhận commit đã nằm trên nhánh mặc định của `origin`.

!!! warning "Cảnh báo khi đóng mục `kind: fix`"
    Nếu một mục `kind: fix` đóng (qua `backlog done` hoặc `backlog sync`) mà thiếu `Cause:` hoặc `catchable: yes|no`, hệ thống in cảnh báo `warn:` nhưng vẫn hoàn tất việc đóng mục.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Tự động ở nền đầu mỗi phiên (`backlog sync --bg`), hoặc chạy tay `backlog sync` / `backlog done` |
| **Ai làm** | Hook đầu phiên gọi `backlog sync --bg`; bạn hoặc mover gọi `backlog done` khi đóng tay |
| **Điều kiện chặn** | Mục đang bị nhánh khác giữ mà không có `--force` (`backlog done`), file `done/<id>-<today>.md` đã tồn tại, hoặc `gh` lỗi / PR chưa merge sau mốc `linked:` (`backlog sync`) |
| **Để lại gì** | File `work/<p>/backlog/done/<id>-<YYYY-MM-DD>.md` (`status: done`, dòng `Done:`), xóa `<id>.claim`, xóa mục trong `backlog-sync.json`, ghi sự kiện `merge` hoặc `backlog:done` vào sổ hành động, và mở khóa các mục `todo` phụ thuộc |
| **Measure phủ** | `backlog-throughput-and-merge-time`, `orchestrate-handoff-to-merge-hours-median`, `fix-prs-per-merged-pr` |
| **Cách kiểm** | `node bin/bank.mjs backlog list` (mục biến khỏi danh sách mở; mục đóng trong `2` ngày gần nhất còn `Todo:` mở sẽ hiện ở khối `Cleanup`) |

## Liên kết nhánh, cờ `drift`, quá hạn và dọn dẹp

### Các cờ lệch trạng thái (`drift`) và `gh as of`

Khi `backlog list` hoặc `bank ui` đọc trạng thái, `itemState()` đối chiếu `status:` trong frontmatter với file `.claim`, danh sách worktree git hiện tại và bản ghi gần nhất trong `bank:.cache/backlog-sync.json`.
Nếu hai bên không khớp, mục được gắn nhãn `[drift: <lý do>]`.

| Nhãn hiển thị | Ý nghĩa dễ hiểu | Cách bạn xử lý |
|---|---|---|
| `drift: no worktree` | Mục đang ở `running` nhưng chưa có file `.claim` (chưa gắn nhánh/worktree) | Tạo worktree và chạy `backlog claim <id>`, hoặc đổi làn về `ready` / `blocked` |
| `drift: worktree missing` | Có `.claim` và repo gốc tồn tại, nhưng worktree của nhánh đó đã bị xóa và chưa có PR mở/đóng/merge tương ứng | Tạo lại worktree cho nhánh đó, chạy `backlog release <id>` nếu bỏ nhánh, hoặc đóng bằng `backlog done` nếu đã hoàn tất |
| `drift: checkout missing` | Đường dẫn `checkout:` trong `.claim` không còn tồn tại trên máy | Chạy `backlog release <id> --force` rồi `claim` lại từ checkout hợp lệ |
| `drift: closed PR` | PR nhắm nhánh mặc định đã bị đóng mà chưa merge (với mục `review`/`blocked`, hoặc mục có link mất worktree) | Mở lại / tạo PR mới, hoặc chạy `backlog release <id>` và chuyển làn phù hợp |
| `drift: PR into <base>, not default` | Có `.claim`, mất worktree, và PR chỉ nhắm vào nhánh `<base>` (nhánh xếp chồng) chứ không phải nhánh mặc định | Đổi nhánh đích của PR sang nhánh mặc định, hoặc đóng tay bằng `backlog done` sau khi đã gộp |
| `drift: landing PR merged before link time` | PR của nhánh đó đã merge trước mốc `linked:` trong `.claim` (tái sử dụng tên nhánh cũ) | Tạo nhánh mới và `claim` lại, hoặc `release` / `done` nếu mục đã xong |
| `drift: in worktree` | Mục đang ở `triage`, `todo` hoặc `ready` nhưng đã có `.claim` và worktree đang mở | Đẩy làn sang `running` (nếu đang làm) hoặc `backlog release <id>` (nếu chưa làm) |
| `drift: open PR` | Mục đang ở `triage`, `todo` hoặc `ready` nhưng nhánh gắn link đã có landing PR đang `OPEN` | Đẩy làn sang `review` bằng `backlog status <id> review` |
| `drift: not in done/` | Frontmatter ghi `status: done` nhưng file vẫn nằm ở `backlog/<id>.md` | Chạy `backlog done <id>` để di chuyển file vào `backlog/done/` đúng chuẩn |
| `drift: done` | File đã nằm trong `backlog/done/` nhưng frontmatter `status:` khác `done` | Sửa `status: done` trong file đã đóng |
| `gh as of <age>` | Lần chạy `backlog sync` gần nhất không gọi được `gh` (lỗi mạng, hết thời gian chờ hoặc thiếu quyền); hệ thống giữ lại cache cũ và không tự đóng mục | Kiểm tra `gh auth status` và mạng, sau đó chạy `node bin/bank.mjs backlog sync` |

### Nhãn quá hạn (`idle`) và khối `Cleanup`

- **Nhãn `[idle <n>d]`:** Tính theo số ngày nguyên kể từ mốc mới nhất trong 3 nguồn: `touched:` (tự ghi mỗi lần chạy `status`, `assign`, `comment`, `todo`), mốc thời gian trong `## Comments`, và `created:`.
  Hệ thống chia 3 ngưỡng cấu hình trong `idle.*_days`: `amber` từ `7` ngày, `orange` từ `14` ngày, `red` từ `30` ngày.
  `backlog list` thêm `[idle <n>d]` từ mốc `7` ngày trở đi; mục `done` không bao giờ bị gắn nhãn này.
- **Khối `Cleanup` cuối `backlog list`:** Liệt kê 3 nhóm việc cần dọn: liên kết ở trạng thái `idle` (kèm gợi ý `backlog release <id>`), mục cha có toàn bộ mục con đã `done`, và tối đa `5` dòng `Todo:` còn mở của các mục vừa đóng trong `2` ngày gần nhất (`windows.backlog_done_days`).

## Tab Kanban trong `bank ui`

Mở trình duyệt kho trí nhớ bằng `node bin/bank.mjs ui` (mặc định `http://127.0.0.1:4777`) và chọn tab **Kanban** (`#kanban`).

### Những gì bảng Kanban hiển thị

- **7 cột trạng thái** theo thứ tự `triage`, `todo`, `ready`, `running`, `review`, `blocked`, `done`.
  Các cột `triage`, `done`, hoặc bất kỳ cột nào đang trống được tự động thu gọn thành thanh dọc (**rail**) để nhường chỗ cho các cột đang có việc.
- **Cột `done`** mặc định chỉ hiện các mục hoàn thành trong `14` ngày gần nhất (nhãn `<số mục> / 14d`), kèm nút `show all <n> done` ở đáy cột để mở toàn bộ.
- **Mỗi thẻ (card)** hiển thị: mục cha (`↳ <parent>`), tên mục, tóm tắt, chip dự án, chip `kind`, chip chi tiết trạng thái và `PR <n>`, chip `@<assignee>`, chip `waits-on:`, chip `drift:`, chip `gh as of <age>`, dòng lý do chặn `⛔` (khi mục ở `blocked` và có `(blocked: ...)` trong `Todo:`), ngày (`created` hoặc `mtime` theo tùy chọn sắp xếp), chip `idle <n>d` theo màu mức độ, và số file khác đang tham chiếu tới mục (`↩ <n>`).

### Những gì bạn có thể bấm và kéo thả

| Thao tác trên UI | Hệ thống làm gì | Lưu ý |
|---|---|---|
| **Kéo thả thẻ sang cột khác** | Gửi `POST /api/backlog-status?p=...&status=...`, gọi cùng hàm `applyStatus()` của CLI với `--by "bank ui"` | Không kéo được vào cột `done` (phải đóng bằng `backlog done` hoặc PR merge). Thả vào `todo` khi thiếu `waits-on` sẽ tự điền `owner moved it to todo in bank ui`; thả vào `blocked` tự ghi bình luận `moved to blocked in bank ui`. Nếu vi phạm luật chuyển làn (HTTP `409`), trình duyệt báo lỗi và giữ thẻ ở cột cũ. |
| **Bấm vào thẻ (hoặc `Enter`/`Space`)** | Mở xem nội dung đầy đủ của file mục; nút đóng `✕` đưa bạn quay lại đúng `#kanban` | — |
| **Bấm `✕` ở đầu cột hoặc bấm vào thanh dọc (`rail`)** | Thu gọn hoặc mở rộng cột đó | Trạng thái thu gọn được lưu trong `localStorage` riêng cho từng bank |
| **Đổi bộ lọc trên thanh tiêu đề** | Gom nhóm theo mục cha (`group by parent` / `no grouping`), lọc một mục cha (`parent: all`), lọc theo dự án, hoặc bật `stale only` (chỉ hiện thẻ có chip `idle`) | Các tùy chọn `group`, `parent`, `stale` cũng được lưu trong `localStorage` |

## Khi lệnh backlog bị từ chối

### Lỗi đầu vào khi tạo mục (`backlog add`)

| Lý do bị từ chối | Ý nghĩa | Cách sửa |
|---|---|---|
| Thiếu hoặc sai `--kind` | Bắt buộc chọn một trong `fix`, `feat`, `chore`, `decision` | Truyền đúng `--kind <loại>` |
| Tiêu đề rỗng hoặc quá `5` từ | Số từ tính sau khi chuyển tiêu đề sang dạng slug không được vượt quá `5` | Rút ngắn tiêu đề còn tối đa `5` từ; đưa câu mô tả đầy đủ vào `--intent` |
| Mã `id` không hợp lệ hoặc quá `60` ký tự | `id` phải khớp `[a-z0-9][a-z0-9-]*` và dài tối đa `60` ký tự (`ID_MAX`) | Đổi tiêu đề hoặc truyền `--id <slug-hợp-lệ>` |
| Trùng `id` (`<id> exists`) | Đã có mục đang mở dùng cùng `id` (kể cả khi tạo đồng thời) | Chọn `--id` khác |
| `--parent` không tồn tại | Giá trị `--parent` không khớp mục đang mở hay đã đóng nào trong dự án | Kiểm tra lại tên mục bằng `backlog list` |
| `--waits-on` sai quy tắc | Thiếu `--intent`, truyền dạng mảng `[...]`, trỏ chính mình hoặc trỏ mục đã `done` | Truyền thêm `--intent` và chỉ định đúng một mã mục đang mở hoặc một chuỗi điều kiện |
| `--measure` hoặc `--catchable` sai | Mã `--measure` không có trong danh sách chỉ số audit, hoặc `--catchable` khác `yes`/`no` | Dùng mã chỉ số hợp lệ và `--catchable yes` hoặc `no` |

### Lỗi chuyển làn (`backlog status`)

| Lý do bị từ chối | Ý nghĩa | Cách sửa |
|---|---|---|
| Chuyển sang `done` | `backlog status` không cho đóng mục | Dùng `bank backlog done <id>` hoặc để `backlog sync` đóng sau khi PR merge |
| Rời `triage` khi chưa có `Intent:` | Mọi làn ngoài `triage` bắt buộc phải có `Intent:` | Truyền kèm `--intent "<đích hoàn thành>"` |
| Chuyển sang `running` khi thiếu `assignee:` | Mục đang chạy phải có người phụ trách | Chạy `bank backlog assign <id> <agent>` trước |
| Chuyển sang `blocked` khi thiếu `--comment` | Làn `blocked` bắt buộc ghi rõ bạn cần làm gì | Truyền kèm `--comment "<việc cần bạn làm>"` |
| Chuyển sang `todo` khi thiếu `--waits-on` hoặc trỏ sai | `todo` cần một `waits-on:` hợp lệ (không trỏ chính mình hay mục đã `done`) | Truyền `--waits-on <item-id\|điều-kiện>` |
| Chuyển sang `ready`/`running` khi `waits-on:` vẫn mở | Mục đang chờ một mục khác chưa đóng | Đợi mục kia đóng (rồi `backlog sync`), hoặc đổi trạng thái mục kia trước |
| Dùng sai phạm vi cờ `--waits-on` / `--dispatch` | `--waits-on` chỉ dùng cho `todo` hoặc sửa trước dispatch; `--dispatch` chỉ dùng khi chuyển `running` | Bỏ cờ thừa hoặc chuyển đúng làn tương ứng |

### Lỗi liên kết, quyền sở hữu và thao tác (`claim`, `release`, `drop`, `done`, `todo`)

| Lý do bị từ chối | Ý nghĩa | Cách sửa |
|---|---|---|
| `claim` ở main checkout hoặc detached HEAD | Không cho gắn link trực tiếp vào checkout chính hay HEAD rời (thoát `1`) | Tạo worktree bằng `git worktree add .worktrees/<branch> -b <branch>` rồi `claim` từ đó, hoặc truyền đủ `--branch` và `--checkout` |
| Truyền lẻ `--branch` hoặc `--checkout` | Hai cờ này bắt buộc đi cùng nhau, và thư mục `--checkout` phải là git checkout tồn tại (thoát `2`) | Truyền đủ cả hai cờ với đường dẫn git hợp lệ |
| Mục đang bị nhánh khác giữ (`taken by <owner>`) | `claim`, `release`, `drop`, `done` từ chối ghi đè link của nhánh khác (thoát `1`) | Chạy từ đúng nhánh giữ link, hoặc truyền `--force` (chỉ khi nhánh kia đã bị xóa) |
| File `done/<id>-<today>.md` đã tồn tại | `backlog done` từ chối ghi đè mục cùng tên đã đóng trong ngày (thoát `2`) | Kiểm tra file trong `backlog/done/` trước khi xử lý tiếp |
| Lỗi cờ hoặc chỉ số ở `backlog todo` | Cờ lạ, không có dòng Todo mở, chỉ số ngoài `1..N`, hoặc vừa `--done` vừa `--replace` cùng chỉ số (thoát `2`) | Chạy `backlog show <id>` xem lại số thứ tự mới nhất rồi gọi lại |
| Thiếu thư mục `BANK` hoặc ngữ cảnh dự án | Các lệnh ghi/đọc thoát `2` (riêng `backlog sync --bg` khi thiếu `BANK` và `backlog sync` khi thiếu dự án thoát `0`) | Đặt `MEMORY_BANK` hợp lệ hoặc chạy trong repo git / truyền `--project <tên>` |

## Bank thay đổi gì

### (a) Không gian làm việc tạm và bộ nhớ đệm (không đi vào git của bank)

| Nó là gì (dễ hiểu) | Nằm ở đâu | Ai đọc nó |
|---|---|---|
| Thư mục khóa đồng bộ tránh ghi đè khi nhiều tiến trình sửa cùng một mục (chờ `10` giây, quá `60` giây coi là khóa cũ) | `bank:.cache/backlog/<proj>/<id>/` | `withItemLock()` khi chạy `add`, `status`, `assign`, `comment`, `todo`, `claim`, `release`, `drop`, `done`, `sync` |
| Bộ nhớ đệm kết quả kiểm tra PR từ GitHub (`pr`, `prState`, `base`, `at`, `ghOk`) | `bank:.cache/backlog-sync.json` | `backlog list`, `context works`, `bank ui`, `backlog sync` |
| Worktree git tạm của một mục backlog (sống đến khi PR merge và dọn xong) | `<repo>/.worktrees/<slug>-<MMDD>` | Phiên làm việc / worker trên nhánh của mục, `itemState()` kiểm tra `drift` |

### (b) Dữ liệu thực sự lưu trong bank

| Nó là gì (dễ hiểu) | Nằm ở đâu | Ai đọc nó |
|---|---|---|
| File mục backlog đang mở (frontmatter, `Intent:`, `Todo:`, `## Notes`, `## Comments`, `touched:`) | `work/<p>/backlog/<id>.md` | `backlog list`/`show`, `context works`, `bank ui`, các phiên làm việc |
| File liên kết nhánh (`<branch>`, `checkout:`, `linked:`); bị xóa khi `release`, `drop`, `done` hoặc `sync` đóng mục | `work/<p>/backlog/<id>.claim` | `backlog list`, `backlog sync`, `context works`, `git-guard`, `bank ui` |
| File mục đã hoàn thành (`status: done`, dòng `Done:`) | `work/<p>/backlog/done/<id>-<YYYY-MM-DD>.md` | `backlog list` (khối `Cleanup`), `backlog sync` (mở khóa `waits-on`), `bank ui` (cột `done`), audit |
| Sổ hành động ghi các sự kiện `backlog:add`, `backlog:status`, `backlog:assign`, `backlog:claim`, `backlog:drop`, `backlog:done`, `merge` | `work/<p>/ledger/<YYYY-MM>.jsonl` | `bank audit` (`backlog-throughput-and-merge-time`, `orca-run`), `bank ledger` |

## Đo và kiểm

### Các chỉ số đo lường liên quan

| Mã chỉ số | Câu hỏi nó trả lời |
|---|---|
| `backlog-throughput-and-merge-time` | Theo từng tuần từ `work/*/ledger/*.jsonl`, có bao nhiêu lượt `backlog:done`, `dispatch`, `merge` và trung vị số giờ từ `dispatch` đến `merge` là bao nhiêu? |
| `orchestrate-handoff-to-merge-hours-median` | Theo từng tuần, trung vị số giờ từ lúc giao việc (`handoffAt`) đến lúc merge (`endedAt`) cho các `orca-run` kết thúc bằng `merge` là bao nhiêu? |
| `fix-prs-per-merged-pr` | Theo từng tháng, tỷ lệ PR kiểu `fix` trên tổng số PR đã merge là bao nhiêu? |

!!! note "Ghi chú về chỉ số chưa triển khai"
    `catchable-fixes-per-merged-pr` (dùng trường `Cause:` và `catchable:` trên các mục `kind: fix` đã đóng) được khai báo trong đặc tả audit nhưng hiện chưa có script đo riêng dưới `bin/feature/audit/measure/`.

### Cách kiểm tra hệ thống đang chạy đúng

1. **Xem toàn bộ mục đang mở, cờ `drift` và khối `Cleanup`:**
   ```sh
   node bin/bank.mjs backlog list
   ```
   Kết quả quan sát thực tế trong worktree hiện tại (trích đầu ra, mã thoát `0`):
   ```text
   - index-off-trial [chore] [blocked]
       blocked: 2026-11-24 20:47 bank ui: moved to blocked in bank ui
   - use-graphify-when-tracing-code [feat] [blocked]
       blocked: 2026-11-26 07:19 dispatcher: 2026-11-26 07:10 CET measured (/tmp/count-graphify-20261126.py, /tmp/f…
   - behavior-guide-flow-page [feat] [ready] [drift: in worktree] behavior-guide-1127

   Cleanup (commands in the protocol):
   done audit-measures-dashboard (2026-11-26) has open Todo: Point the curate tab at `bank audit report` instead of the raw cache when curate-measure-gaps lands
   ```
   Đầu ra đúng gồm danh sách mục sắp xếp theo thứ tự làn (`review`, `running`, `blocked`, `ready`, `todo`, `triage`), dòng `parent:` / `blocked:` lùi đầu dòng bên dưới, nhãn `[drift: ...]` hoặc `[idle <n>d]` nếu có, và khối `Cleanup` khi có mục cần dọn.

2. **Xem chi tiết có giới hạn dung lượng của một mục cụ thể:**
   ```sh
   node bin/bank.mjs backlog show behavior-guide-flow-page
   ```
   Kết quả quan sát thực tế (mã thoát `0`):
   ```text
   ---
   created: 2026-11-27
   kind: feat
   status: ready
   ---
   # Behavior guide flow page
   Intent: One HTML page in docs/overview covers 8 topics at macro, meso and micro level with flow or decision-tree diagrams; the owner answers when it runs, what blocks it, what it leaves, which measure, how to check, from the page alone
   ```
   Đầu ra chỉ in frontmatter, tiêu đề, `Intent:`, `Parent:`, `Plan:`, các dòng `Todo:` còn mở được đánh số `1..N`, `## Notes` (giới hạn `8192` byte) và tối đa `30` bình luận gần nhất (mỗi bình luận tối đa `2048` byte).

3. **Các lệnh kiểm tra khác (chưa chạy trong phiên này — chưa kiểm chứng đầu ra thực tế):**
   - `node bin/bank.mjs backlog sync`: đối chiếu PR trên GitHub ngay lập tức, đóng các mục đã merge và mở khóa mục `todo` phụ thuộc.
   - `node bin/bank.mjs ui`: mở giao diện web cục bộ tại `http://127.0.0.1:4777` để xem và kéo thả bảng Kanban.

## Nguồn

- Giao thức vòng đời và người chuyển làn (`Mover`, `Steps`, `Reconcile`): `prompts/protocol/kanban.md:1-17`
- Định dạng mục, liên kết `.claim` và bảng lệnh `backlog`: `prompts/protocol/backlog.md:1-60`
- Định nghĩa thuật ngữ `Backlog item`, `Item link`, `Item status`, `drift` và `gh as of`: `prompts/protocol/glossary.md:87-107`
- Bản đồ luồng backlog và phân biệt hai loại worktree: `docs/map/backlog-and-orchestrate.md:5-11`
- Bản đồ giao diện web và tab Kanban: `docs/map/bank-ui.md:7-11`
- Đặc tả hành vi các lệnh `backlog` và `backlog sync`: `docs/spec/memory/README.md:101-153`
- Cấu trúc dữ liệu, `deriveLane()`, `itemState()`, `driftReason()`, `idleDays()`, `closeItem()`, `withItemLock()`, `formatShow()`: `bin/entity/backlog.mjs:15-520`
- Thực thi các lệnh CLI (`list`, `show`, `add`, `status`, `applyStatus`, `assign`, `comment`, `todo`, `claim`, `release`, `drop`, `done`, `sync`): `bin/feature/backlog.mjs:16-494`
- Đồng bộ GitHub PR và tự mở khóa `waits-on`: `bin/feature/backlog-sync.mjs:11-70`
- Bộ nhớ đệm `backlog-sync.json` và thư mục `.cache`: `bin/entity/cache.mjs:5-49`
- Sổ hành động `work/<p>/ledger/<YYYY-MM>.jsonl`: `bin/entity/action-ledger.mjs:38-72`
- Hook và adapter kích hoạt `backlog sync --bg` đầu phiên: `hooks/hooks.json:43-57`, `adapters/agy/bank.mjs:47`, `adapters/opencode/bank.js:188`
- API máy chủ `bank ui` cho Kanban (`uiStateSnapshot`, `firstBlockedReason`, `POST /api/backlog-status`): `bin/feature/serve.mjs:113-119`, `bin/feature/serve.mjs:178-190`, `bin/feature/serve.mjs:309-319`
- Giao diện và tương tác kéo thả tab Kanban (`DONE_DAYS`, `kanbanCard`, `moveCard`, `kanbanView`): `bin/feature/serve.html:2272-2293`, `bin/feature/serve.html:2542-2556`, `bin/feature/serve.html:3160-3331`
- Tham số mặc định (`backlog_done_days`, `idle.*_days`, `backlog_lock_*`, `backlog.show_*`, `serve.http_port`): `config/defaults.json:47-49`, `config/defaults.json:88`, `config/defaults.json:91-95`, `config/defaults.json:140-148`
- Định nghĩa và script chỉ số audit: `docs/spec/audit/instruments.md:40`, `docs/spec/audit/instruments.md:121-122`, `docs/spec/audit/instruments.md:267`, `bin/feature/audit/measure/backlog-throughput-and-merge-time.mjs:5-71`, `bin/feature/audit/measure/orchestrate-handoff-to-merge-hours-median.mjs:9-21`, `bin/feature/audit/measure/fix-prs-per-merged-pr.mjs:4-9`
