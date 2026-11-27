# Curate hoạt động như thế nào

Curate chuyển **log** (nhật ký ghi lại bài học, sự cố và dữ kiện sau mỗi phiên làm việc) thành ghi chú kiến thức (`knowledge/`), quy tắc (`rules/`) và kỹ năng (`skills/`) trong kho trí nhớ **bank** (kho dữ liệu Markdown dùng chung).
Quy trình tự động chạy nền (`curate-bg`) được kích hoạt bởi **hook** đầu phiên và các **adapter** (bộ kết nối cho từng công cụ CLI như Claude Code, OpenCode, AGY — không dùng bộ hẹn giờ định kỳ) khi một dự án gom đủ `8` log đã xong, hoặc chạy thủ công qua lệnh `/curate` (mỗi lượt xử lý gọi là một **run**).
Mọi thay đổi chỉ nằm ở vùng nháp tạm cho đến khi bạn duyệt qua cổng **gate** (điểm chặn bắt buộc trước khi ghi vào bank), đồng ý/từ chối/phủ quyết từng mục và xác nhận lưu kho (**archive** — chuyển log đã xử lý xong vào thư mục lưu trữ).

## Vòng đời của một log

```mermaid
flowchart LR
    open(["Đang mở"]) -->|"Đóng phiên"| settled(["Đã xong"])
    settled -->|"Gom vào run"| held(["Đang giữ"])
    held -->|"Xử lý xong"| ready(["Chờ duyệt"])
    held -.->|"Run lỗi"| settled
    ready -->|"Đã giải quyết hết"| archived(["Đã lưu kho"])
    ready -.->|"Còn mục giữ lại"| settled
```

## Từng giai đoạn của log

### 1. Log trở thành "đã xong" (settled)

**Settled** (đã xong) là trạng thái cho thấy phiên làm việc gắn với log đã kết thúc và không còn nội dung mới ghi thêm.
Hệ thống đánh giá theo **thứ tự ưu tiên 3 bước** dưới đây: dấu đóng `closed:` trong **frontmatter** (khối khai báo thuộc tính nằm đầu file Markdown) chỉ hợp lệ khi thời điểm sửa file cuối không vượt quá mốc `closed` cộng `windows.log_closed_tolerance_ms` (`5` giây; riêng với **stub** — phiếu tóm tắt phiên do **hook**, tức kịch bản tự động chạy theo sự kiện phiên, tạo kèm — chỉ cần có `closed:`); nếu chưa đóng, hệ thống kiểm tra **PID** (mã tiến trình hệ điều hành) trong file phiên Claude hoặc OpenCode; chỉ khi không có PID mới dùng ngưỡng im lặng `windows.session_idle_ms` (`2` giờ).

```mermaid
flowchart LR
    S1["1. Dấu closed:<br/>Nếu hợp lệ → đã xong"] -->|"chưa đóng"| S2["2. Trạng thái PID<br/>PID tắt → đã xong<br/>PID sống → đang mở"]
    S2 -->|"không có PID"| S3["3. Im lặng ≥ 2 giờ<br/>Nếu đúng → đã xong"]
    S3 -->|"dưới 2 giờ"| S4(["Còn lại:<br/>Đang mở"])
```

!!! warning "Tiến trình còn sống giữ log ở trạng thái đang mở"
    Một phiên Claude hoặc OpenCode mở ngầm không hoạt động nhiều giờ vẫn giữ `PID` ở trạng thái sống (`live`), nên log của phiên đó không bị gom vào curate cho tới khi phiên đóng hẳn.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Mỗi lần `curate-bg`, `curate prep` hoặc quét log nền kiểm tra thư mục `work/<p>/log/` (lệnh đếm log thông thường không kiểm tra `settled`) |
| **Ai làm** | Hook ghi `closed:` khi phiên đóng; lệnh `bank` đọc frontmatter, kiểm tra PID phiên và thời gian sửa file |
| **Điều kiện chặn** | Thiếu `closed:` hợp lệ, hoặc PID vẫn còn sống (`live`), hoặc file mới sửa dưới `2` giờ khi không có PID |
| **Để lại gì** | File log giữ nguyên trong `work/<p>/log/`, đủ điều kiện vào danh sách log đã xong của dự án |
| **Measure phủ** | Chưa kiểm chứng (không có chỉ số **measure** — thước đo vận hành trong hệ thống audit — riêng cho bước đánh dấu `settled`) |
| **Cách kiểm** | Hiện **chưa có lệnh CLI chỉ-đọc** đếm số log đã `settled` so với ngưỡng `8`; lưu ý `node bin/bank.mjs curate-bg` **không phải chỉ đọc** (nếu qua cổng sẽ giữ `bg.lock`, xoá `bg-skip.json` và chạy nền thật) |

---

### 2. Chọn log cho một lượt chạy (batch và threshold)

Ở bước chuẩn bị (`prep`), hệ thống ghép mỗi log với `stub` cùng phiên thành một **unit** (đơn vị xử lý); các `stub` mồ côi đã kết thúc phiên hoặc log đã xong nhưng trống ở mục cần trích xuất được phân loại là **noise** (nhiễu) để đi thẳng tới bước lưu kho mà không tốn chi phí gọi AI.
Khi chạy nền (`curate-bg`), cổng kiểm tra yêu cầu dự án đạt ngưỡng `curate.trigger_logs_count` (`8` log đã xong chưa bị **held** — đang giữ bởi run `running`/`ready`, sẽ được nhả nếu run `failed`) và hết **cooldown** (`6` giờ sau lượt chạy nền bị lỗi); chạy thủ công qua `/curate` hoặc `node bin/bank.mjs curate drive` **bỏ qua** cả ngưỡng `8` log lẫn `cooldown` `6` giờ.
Mỗi lượt do bộ điều phối chạy luôn đóng gói **một batch** (gói log gom theo giới hạn `curate.batch_budget_chars` = `40.000` ký tự) cũ nhất; các log mới hơn ở lại cho lượt sau.

```mermaid
flowchart LR
    F1["Thư mục log/<br/>(bỏ stub & held)"] -->|"chỉ lấy settled"| F2["Kiểm ngưỡng 8 log<br/>& cooldown 6 giờ"]
    F2 -->|"đủ điều kiện"| F3(["Chọn dự án cũ nhất<br/>đóng 1 batch ≤ 40.000 ký tự"])
    F2 -->|"< 8 log"| F4(["Dừng:<br/>below-threshold"])
    F2 -->|"đang cooldown"| F5(["Dừng:<br/>cooldown"])
```

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Đầu mỗi lượt chạy `curate-bg` hoặc khi chạy thủ công `/curate`, `node bin/bank.mjs curate prep` / `curate drive` |
| **Ai làm** | Bộ chạy nền kiểm tra cổng và chọn dự án; bước chuẩn bị gom file, phân loại unit/noise, chia batch và tạo thư mục run |
| **Điều kiện chặn** | Chạy nền: dưới `8` log đã xong chưa bị giữ (`below-threshold`), đang trong `cooldown` `6` giờ, hoặc log đã bị giữ bởi run `running`/`ready` (chạy thủ công bỏ qua ngưỡng và cooldown) |
| **Để lại gì** | Thư mục `bank:.cache/curate/<run>/` với `units.json` (danh sách unit, noise và mã commit gốc `startCommit`), `prep/batch-<k>.prompt.md`, và `status.json` (`running` khi chạy ở chế độ staging) |
| **Measure phủ** | `curate-duration-and-manual-share`, `curate-success-share` |
| **Cách kiểm** | `node bin/bank.mjs curate runs`; lưu ý `node bin/bank.mjs curate prep --project <p>` **không phải chạy thử** mà sẽ ghi thật một thư mục run mới dưới `bank:.cache/curate/<run>/` |

---

### 3. Agent đọc log, tách thông tin và viết nháp

Toàn bộ đầu ra của giai đoạn này chỉ nằm trong vùng **staging** (thư mục nháp tạm dưới `bank:.cache/curate/<run>/`, tách biệt hoàn toàn với dữ liệu chính thức của bank).
Trước khi chạy, bộ điều phối thực hiện **preflight** (bước gọi thử ngắn dạng stream tới `NINEROUTER_URL/v1/messages` cho từng bí danh mô hình mà các agent dùng; bỏ qua nếu không đặt `NINEROUTER_URL` hoặc `NINEROUTER_KEY`) để phát hiện sớm lỗi khóa API hoặc tên mô hình.

```mermaid
flowchart LR
    E["1. Extract<br/>(1 batch; thử lại nếu lỗi)"] --> V["2. Validate, Grep<br/>& Inputs"]
    V --> W["3. Writer & Drafter<br/>(chạy song song)"]
    W --> R["4. Repair & Verify<br/>(thử lại 1 lần nếu lỗi)"]
    R --> D(["Vùng nháp ready<br/>(.cache/curate)"])
```

Vì bộ điều phối luôn đóng gói `--one-batch`, một lượt chạy chuẩn chỉ có **1 batch** và chạy tuần tự từ đầu đến cuối; chỉ **Writer và Drafter** chạy song song (kèm lần thử lại song song nếu cả hai cùng lỗi kiểm tra cuối), còn giới hạn `curate.bg_parallel_count` (`4`) chỉ có tác dụng nếu một thư mục run có nhiều batch được tạo thủ công không kèm `--one-batch`.
Bước đối chiếu mã nguồn chỉ kiểm các **claim** (mệnh đề đơn lẻ) loại `fact` (sự kiện) trong repo của **scope** (phạm vi dự án, bỏ qua `global`); bước gom đầu vào cắt lát `90` ngày gần nhất của `curate/decisions.jsonl`; bước kiểm tra cuối đối chiếu mã claim `lesson` (bài học), chứng cứ `quote`, `summary`, `from`, `declined_before`, file nháp trong staging và frontmatter của cả ghi chú kiến thức (`source`, `created`, `summary`) lẫn quy tắc/kỹ năng.
Riêng lượt chạy chỉ có **noise** (`0` unit cần trích xuất) sẽ bỏ qua cả 3 agent AI, chỉ chạy xác thực và kiểm tra cuối rồi chuyển thẳng sang `ready` (`$0.00`, vài giây).

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Ngay sau bước chuẩn bị thành công (hoặc khi chạy `node bin/bank.mjs curate drive --resume <run>` với run đang `failed`) |
| **Ai làm** | Bộ điều phối gọi 3 agent (`curate-extractor`, `curate-writer`, `curate-drafter`) qua `claude -p` cùng các bước kiểm tra CLI |
| **Điều kiện chặn** | Lỗi `preflight` (9router trả lỗi HTTP hoặc quá thời gian chờ — **timeout**), lỗi nạp ngữ cảnh agent, agent quá thời gian chờ, hoặc kiểm tra cuối vẫn thất bại sau khi thử lại |
| **Để lại gì** | `extract/batch-<k>.json`, `validate/*`, `grep/*`, `inputs/*`, `write/manifest.json`, `write/stage/*`, `draft/*`, `verify/summary.txt`, `roles.jsonl`, `findings.jsonl`, `status.json` (`ready` hoặc `failed`) |
| **Measure phủ** | `curate-failed-run-share`, `curate-role-cost-and-timeouts`, `curate-finding-share-by-kind`, `curate-omissions-per-run`, `curate-usd-burned` |
| **Cách kiểm** | `node bin/bank.mjs curate status <run-id> --why` hoặc `node bin/bank.mjs curate ready` |

---

### 4. Cổng duyệt của bạn (owner gate)

Khi bạn mở `/curate` (hoặc `/curate review`), hệ thống hiển thị bảng tóm tắt các thay đổi cho ghi chú kiến thức, rồi liệt kê từng bản nháp quy tắc/kỹ năng theo nhóm tối đa `10` mục kèm **diff** (phần khác biệt giữa bản cũ và bản mới), trích dẫn nguồn (`quote`), file nguồn (`src`), lịch sử từng bị từ chối (`declined-before`) và gợi ý từ chối (`decline-hint`).

- **Approve (`y` / `--yes`):** Ghi quy tắc/kỹ năng vào `rules/` hoặc `skills/` và đẩy ghi chú kiến thức từ vùng tạm `write/stage/` vào `knowledge/`.
- **Decline (`n` / `--decline-reasons`):** Không ghi bản nháp; bạn phải nhập lý do của chính mình (hệ thống không cho dùng `decline_hint` có sẵn). Lý do được lưu vào `curate/decisions.jsonl` để lần sau agent tránh đề xuất lặp lại.
- **Edit (`e`):** Bạn đưa nội dung chỉnh sửa, trợ lý cập nhật file nháp trong thư mục run và hiển thị lại để bạn chọn `y`/`n`.
- **Veto (`--veto-notes`):** Phủ quyết một ghi chú kiến thức; file nháp bị xoá khỏi vùng tạm (hoặc khôi phục về `startCommit` nếu run không dùng staging) và **log nguồn của ghi chú đó sẽ bị giữ lại ở `log/`** khi commit.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Khi bạn chạy `/curate`, `/curate review`, hoặc `node bin/bank.mjs curate apply --run <id>` trên một run đang `ready` |
| **Ai làm** | Bạn ra quyết định `y`/`n`/`e`/`veto`; lệnh `/curate` gọi `curate apply` để ghi nhận và xuất bản vào bank |
| **Điều kiện chặn** | Từ chối không kèm `--decline-reasons`, file đích đã bị sửa từ bên ngoài sau `startCommit` (bị loại/từ chối), hoặc danh sách nháp thay đổi sau lần xem `--show` |
| **Để lại gì** | Các file được duyệt trong `knowledge/`, `rules/`, `skills/`; nhật ký `apply/shown.json`, `apply/apply.json`, `apply/dropped.json`, `apply/refused.json`, và `curate/decisions.jsonl` |
| **Measure phủ** | `curate-accept-share`, `curate-accepted-items-per-run`, `curate-decline-reasons-by-layer`, `curate-dropped-items-per-run` |
| **Cách kiểm** | `node bin/bank.mjs curate apply --run <run-id> --show` (lưu ý lệnh này **không phải chỉ đọc**: nó ghi `apply/shown.json` và tự động loại các bản nháp có file đích đã thay đổi ngoài luồng) |

---

### 5. Lưu trữ log ở cuối quy trình (archive)

Sau khi duyệt xong, bước `commit` kiểm tra từng file nguồn trước khi chuyển các log và `stub` đã xử lý từ `work/<p>/log/` vào `work/<p>/log/archive/`:

- Một log hoặc `stub` chỉ được chuyển sang `archive/` khi **mọi đầu ra bắt nguồn từ nó đều đã giải quyết xong** (ghi chú đã áp dụng hoặc bỏ qua; bản nháp đã đồng ý, từ chối hoặc bỏ qua; hoặc file là `noise`).
- Cặp `log` và `stub` của cùng một phiên luôn đi cùng nhau: nếu một bên còn đầu ra bị loại (`dropped`), bị từ chối ghi (`refused`), bị phủ quyết (`vetoed`), bị giữ vì chứa bí mật, hoặc chưa giải quyết, **cả hai đều ở lại `work/<p>/log/`**.
- File được di chuyển nguyên vẹn từng byte, không ghi thêm frontmatter và không bao giờ bị xoá.
- Sau khi di chuyển file, bước `commit` ghi `commit/body.txt`, đồng bộ bank thành một git commit duy nhất kèm `run: <id>`, và ghi `committed.txt` (khiến trạng thái suy ra của run trở thành `reviewed`, nên các file còn ở lại `log/` thoát trạng thái `held` và quay về `Đã xong` cho lượt sau).

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Ngay sau khi bước `apply` hoàn tất và gọi `node bin/bank.mjs curate commit --run <id>` |
| **Ai làm** | Lệnh `curate commit` đối chiếu điều kiện lưu kho, di chuyển file nguồn, kiểm tra dữ liệu bank và đồng bộ git |
| **Điều kiện chặn** | Thiếu `apply/apply.json`, còn bản nháp chưa quyết định, thiếu `verify/summary.txt`, run đã có `committed.txt`, hoặc đồng bộ git lỗi |
| **Để lại gì** | Log đã giải quyết nằm trong `work/<p>/log/archive/`; log chưa giải quyết ở lại `work/<p>/log/`; `commit/body.txt`, `committed.txt` (run suy ra thành `reviewed`), và 1 git commit `curate: <project>: ...` |
| **Measure phủ** | `curate-written-invalidated-share`, `curate-usd-per-kept-item` |
| **Cách kiểm** | Kiểm tra dòng xác nhận `committed <sha>: curate: ...`, cảnh báo `warn:` từ `node bin/bank.mjs check`, và trạng thái thư mục `work/<p>/log/` |

## Khi curate không chạy

Khi chạy nền (`curate-bg`), cổng kiểm tra xét tuần tự các điều kiện: `off` → `no-claude` → `no-key` → `running` → `breaker` → `unreviewed` → chọn dự án (`cooldown` / `below-threshold`) → `no-router` → `locked`.
Dưới đây là các lý do được gom theo cách bạn xử lý để mở lại:

### Cấu hình

| Lý do | Ý nghĩa dễ hiểu | Cách mở lại |
|---|---|---|
| `off` | Chế độ chạy ngầm đang bị tắt chủ động (`bg-off`) | Chạy `node bin/bank.mjs curate-bg --on` |
| `no-claude` | Không tìm thấy lệnh `claude` trong `PATH` | Cài đặt `claude` CLI hoặc thêm vào `PATH` |
| `no-key` | Thiếu biến `NINEROUTER_KEY` hoặc `NINEROUTER_URL` | Cấu hình đủ cả hai biến môi trường |
| `no-router` | Không kết nối được tới `NINEROUTER_URL` trong thời gian chờ | Khởi động lại dịch vụ 9router hoặc kiểm tra URL |

### Trạng thái đang có

| Lý do | Ý nghĩa dễ hiểu | Cách mở lại |
|---|---|---|
| `running` | Đang có một lượt chạy khác chưa xong | Chờ lượt chạy hiện tại hoàn tất hoặc kiểm tra `node bin/bank.mjs curate runs` |
| `locked` | Tiến trình chạy ngầm khác đang giữ khóa `bg.lock` | Chờ tiến trình kia nhả khóa (khóa quá `timeouts.lock_stale_ms`, mặc định `3` giờ, hoặc có PID đã tắt sẽ tự bị thu hồi) |
| `breaker` | Hai lượt chạy gần nhất liên tiếp lỗi hạ tầng (`infra`: mô hình, xác thực, ngân sách, router) | Sửa lỗi hạ tầng rồi chạy `node bin/bank.mjs curate drive` thành công một lần |
| `unreviewed` | Đang có ít nhất một lượt chạy `ready` chờ bạn duyệt (ở bất kỳ dự án nào) | Chạy `/curate review` để duyệt và `commit` lượt chạy đang chờ |

### Chưa đủ log

| Lý do | Ý nghĩa dễ hiểu | Cách mở lại |
|---|---|---|
| `below-threshold` | Chưa có dự án nào đủ `8` log đã xong chưa bị giữ | Tiếp tục làm việc; khi đủ ngưỡng lượt chạy sẽ tự kích hoạt (hoặc chạy thủ công `/curate`) |
| `cooldown` | Dự án đủ log vừa bị lỗi ở lượt chạy tự động trong vòng `6` giờ (`windows.curate_failed_cooldown_ms`) | Chờ hết `6` giờ hoặc chạy thủ công `node bin/bank.mjs curate drive --project <p>` |

### Thoát im lặng (trước cổng kiểm tra)

| Trường hợp | Ý nghĩa dễ hiểu | Cách xử lý |
|---|---|---|
| Không có thư mục bank | Thư mục bank chưa tồn tại (thoát `0` im lặng) | Tạo hoặc khai báo đúng đường dẫn `MEMORY_BANK` |
| `BANK_BG` đang bật | Tiến trình hiện tại chính là tiến trình nền do curate sinh ra (thoát `0` im lặng) | Tự động bỏ qua để tránh đẻ nhánh vô tận |
| Đang là Orca worker | Phiên hiện tại là worker do Orca điều phối (thoát `0` im lặng) | Chỉ phiên chính mới gọi `curate-bg`, không cần làm gì |

## Bank thay đổi gì

### (a) Không gian làm việc tạm của một lượt chạy (dưới `bank:.cache/curate/`)

Tất cả các file dưới đây đều nằm trong thư mục cache bị git bỏ qua, không đi vào lịch sử git của bank.
Các thư mục run ở trạng thái `failed`, `reviewed` (và thư mục run mồ côi thiếu `status.json`) tự động bị dọn sau `30` ngày (`windows.curate_prune_days`) khi `curate-bg` vượt qua cổng kiểm tra; riêng các run ở trạng thái **`ready` không bao giờ hết hạn** và chờ bạn duyệt vô thời hạn.

| Nó là gì (dễ hiểu) | Nằm ở đâu | Ai đọc nó |
|---|---|---|
| Danh sách cặp log/stub, noise và `startCommit` | `bank:.cache/curate/<run>/units.json` | Các bước chuẩn bị, kiểm tra, duyệt và commit |
| Trạng thái chạy lưu trên đĩa (`running`, `ready`, `failed`; trạng thái `reviewed` được suy ra khi có `committed.txt`) | `bank:.cache/curate/<run>/status.json` | Bộ điều phối, cổng chạy nền, `curate status`, thông báo đầu phiên |
| Văn bản log đánh số dòng gửi cho bước trích xuất | `bank:.cache/curate/<run>/prep/batch-<k>.prompt.md` | Agent `curate-extractor` |
| Kết quả trích xuất thô và danh sách claim hợp lệ / bị loại | `bank:.cache/curate/<run>/extract/`, `validate/` | Các bước kiểm tra, đối chiếu mã nguồn, gom đầu vào, viết kiến thức và soạn nháp |
| Kết quả tìm kiếm đối chiếu mã nguồn và ngữ cảnh đầu vào | `bank:.cache/curate/<run>/grep/`, `inputs/` | Agent `curate-writer`, `curate-drafter` |
| Bản khai báo ghi chú và các file ghi chú kiến thức tạm (staging) | `bank:.cache/curate/<run>/write/manifest.json`, `write/stage/` | Các bước sửa lỗi, kiểm tra cuối và áp dụng duyệt |
| Bản nháp quy tắc/kỹ năng và danh sách `drafts.json` | `bank:.cache/curate/<run>/draft/` | Các bước kiểm tra cuối và áp dụng duyệt |
| Nhật ký lần xem `--show`, quyết định duyệt/từ chối/phủ quyết và các mục bị loại | `bank:.cache/curate/<run>/apply/` | Bước commit, chứng minh lưu kho, chỉ số audit |
| Biên bản kiểm tra cuối, nội dung commit và dấu xác nhận đã commit | `bank:.cache/curate/<run>/verify/summary.txt`, `commit/body.txt`, `committed.txt` | Bước commit và logic xác định trạng thái `reviewed` |
| Nhật ký từng lần gọi agent và các sự kiện lỗi/cảnh báo | `bank:.cache/curate/<run>/roles.jsonl`, `findings.jsonl` | `curate status --why`, bộ thu thập audit |
| Khóa chạy ngầm toàn cục, log nền, thông báo bỏ qua và sổ kết thúc các run | `bank:.cache/curate/bg.lock`, `bg.log`, `bg-skip.json`, `runs.jsonl` | `curate-bg`, `curate runs`, thông báo đầu phiên, chỉ số audit |

### (b) Những gì thực sự đi vào bank sau khi bạn duyệt

| Nó là gì (dễ hiểu) | Nằm ở đâu | Ai đọc nó |
|---|---|---|
| Các ghi chú kiến thức mới hoặc được cập nhật (**slug** là tên file rút gọn viết thường nối bằng dấu gạch ngang) | `knowledge/<scope>/<slug>.md` | Phiên làm việc (tìm kiếm/nạp ngữ cảnh), agent viết kiến thức |
| Các quy tắc mới hoặc được cập nhật sau khi bạn chọn `y` | `rules/<scope>/<slug>.md` | Hook nạp quy tắc đầu phiên, agent soạn nháp |
| Các kỹ năng học được sau khi bạn chọn `y` | `skills/<scope>/<name>/SKILL.md` | Agent khi nạp kỹ năng, agent soạn nháp, `stub` |
| Lý do bạn từ chối bản nháp và các mục bị agent bỏ qua | `curate/decisions.jsonl` | Bước gom đầu vào (cắt lát `90` ngày gần nhất cho writer/drafter), audit |
| Các file log và stub đã giải quyết xong toàn bộ đầu ra | `work/<p>/log/archive/` | Báo cáo hoạt động gần đây (đánh dấu đã curate); bước chuẩn bị và `bank check` bỏ qua |
| Một git commit duy nhất (`curate: <project>: ...`) chứa toàn bộ thay đổi | Lịch sử git của bank (qua `bank sync`) | Bước commit (ghi `committed.txt`), audit (`curate-written-invalidated-share`) |

## Đo và kiểm

### Các chỉ số đo lường (`curate-*`)

| Mã chỉ số | Câu hỏi nó trả lời |
|---|---|
| `curate-failed-run-share` | Trong 30 lượt chạy gần nhất đã kết thúc, tỷ lệ lượt chạy thất bại là bao nhiêu (chia theo nguyên nhân và bước)? |
| `curate-success-share` | Theo từng tuần, tỷ lệ lượt chạy đi tới trạng thái `ready`, `reviewed` hoặc `committed` là bao nhiêu? |
| `curate-dropped-items-per-run` | Trung bình mỗi lượt chạy có bao nhiêu mục bị loại bỏ (`severity: dropped`)? |
| `curate-omissions-per-run` | Trung bình mỗi lượt chạy (trong 30 lượt chạy kết thúc gần nhất) có bao nhiêu sự cố bỏ sót (`class: omission`) ghi nhận trong `findings.jsonl` (tính mọi lần ghi, không lọc riêng sau thử lại)? |
| `curate-fix-prs-per-month` | Mỗi tháng phải mở bao nhiêu PR sửa lỗi cho chính mã nguồn curate? |
| `curate-accept-share` | Tỷ lệ bản nháp được bạn đồng ý trên tổng số bản nháp (đồng ý + từ chối + phủ quyết + bỏ qua) theo từng lớp là bao nhiêu? |
| `curate-accepted-items-per-run` | Trung vị và p90 số mục được chấp nhận mỗi lượt chạy là bao nhiêu (chia theo `rule`, `skill`, `note`)? |
| `curate-duration-and-manual-share` | Theo từng tuần, thời gian chạy trung vị và tỷ lệ lượt chạy kích hoạt thủ công là bao nhiêu? |
| `curate-decline-reasons-by-layer` | Tỷ lệ bản nháp bị từ chối/bỏ qua và phân bố lý do từ chối theo từng lớp (`rule`, `skill`, `note`) ra sao? |
| `curate-role-cost-and-timeouts` | Theo từng tuần và từng vai (`extractor`, `writer`, `drafter`): chi phí USD trung bình, thời gian chạy trung vị và tỷ lệ lượt gọi lỗi là bao nhiêu (chưa tách riêng nhóm `timeout-class`, hiện báo thiếu)? |
| `curate-finding-share-by-kind` | Tỷ lệ các sự cố trong `findings.jsonl` phân theo loại lỗi hoặc mức độ nghiêm trọng là bao nhiêu? |
| `curate-written-invalidated-share` | Trong các mục curate đã viết vào bank, tỷ lệ bị vô hiệu hóa hoặc xoá về sau theo từng tháng là bao nhiêu? |
| `curate-usd-per-kept-item` | Trung bình tốn bao nhiêu USD cho mỗi quy tắc (`rule`) hoặc kỹ năng (`skill`) được chấp nhận (chỉ tính `rule` và `skill`, chưa tính ghi chú `knowledge`)? |
| `curate-usd-burned` | Theo từng tuần, tổng chi phí USD bị đốt cho các lượt chạy thất bại là bao nhiêu? |

!!! note "Ghi chú về chỉ số chưa triển khai"
    `curate-review-seconds-per-draft` được nhắc trong đặc tả audit nhưng hiện chưa có script đo riêng.

### Cách kiểm tra hệ thống đang chạy đúng

1. **Kiểm tra trạng thái cổng chạy ngầm (lưu ý: không phải lệnh chỉ đọc)**:
   ```sh
   node bin/bank.mjs curate-bg
   ```
   Nếu chạy trong phiên thường và **bị chặn**, lệnh in `bank: curate-bg: <lý-do>: <giải-thích>` với mã thoát `1`.
   Nếu **qua cổng kiểm tra**, lệnh sẽ giữ khóa `bg.lock`, xoá `bg-skip.json` và khởi chạy thật một lượt curate nền; nếu đang trong Orca worker hoặc thiếu thư mục bank, lệnh thoát `0` im lặng.
   Hiện **chưa có lệnh CLI chỉ-đọc** nào in ra số log đã `settled` của dự án so với ngưỡng `8` (lệnh đếm log thông thường không kiểm tra `settled`).

2. **Xem danh sách các lượt chạy đã kết thúc gần đây**:
   ```sh
   node bin/bank.mjs curate runs
   ```
   Đọc từ `bank:.cache/curate/runs.jsonl` (chỉ gồm các lượt đã kết thúc ở trạng thái `ready` hoặc `failed`, mặc định `10` dòng cuối). Hình dạng mỗi dòng đầu ra:
   ```text
   <thời-điểm-ISO> <run-id> <ready|failed> <bước-hoặc--> <nhóm-lỗi-hoặc--> <$chi-phí> <thời-lượng>s
   ```
   Cột 5 là **nhóm lỗi** (`infra`, `timeout`, `content`, hoặc `-`), không phải chuỗi thông báo lỗi thô; các lượt chỉ có `noise` sẽ có dạng `ready - - $0.00` và chỉ tốn vài giây.

3. **Xem các lượt chạy đang chờ bạn duyệt**:
   ```sh
   node bin/bank.mjs curate ready
   ```
   Liệt kê mọi lượt chạy `ready` của tất cả các dự án theo thứ tự cũ nhất trước, mỗi dòng có dạng `<run-id> <project>`. Đầu ra rỗng (mã thoát `0`) nghĩa là hiện có `0` lượt đang chờ duyệt.

4. **Xem chi tiết một lượt chạy lỗi và xem trước bản nháp** *(chưa chạy trực tiếp trong phiên này — chưa kiểm chứng đầu ra thực tế)*:
   - `node bin/bank.mjs curate status <run-id> --why`: in trạng thái run, bước lỗi, chuỗi lỗi, chi tiết từng lần gọi vai và lỗi kiểm tra cuối trong `findings.jsonl`.
   - `node bin/bank.mjs curate apply --run <run-id> --show`: in `DRAFTS <n>`, bảng manifest và từng bản nháp kèm diff (lưu ý lệnh này ghi `apply/shown.json` và tự động loại các bản nháp có file đích đã bị sửa từ bên ngoài).

## Nguồn

- Kích hoạt `curate-bg` tự động qua hook đầu phiên và adapter (không dùng timer): `hooks/hooks.json:63-65`, `adapters/opencode/bank.js:186-191`, `adapters/agy/bank.mjs:47`
- Bản đồ luồng và file cache: `docs/map/curate.md:1-26`
- Tài liệu điều phối `/curate` (bao gồm quy tắc run `ready` không hết hạn): `prompts/commands/curate/SKILL.md:1-60`
- Cấu hình mặc định (`lock_stale_ms`, ngưỡng `8` log, `2` giờ im lặng, `5` giây closed tolerance, `6` giờ cooldown, `30` ngày prune, `40.000` ký tự batch, `4` worker song song): `config/defaults.json:70`, `config/defaults.json:75-90`, `config/defaults.json:118-129`
- Khóa chạy ngầm toàn cục (`takeLock()`, `lockToken()`, `releaseLock()`): `bin/infra/lock.mjs:1-51`
- Đếm log không kiểm `settled` (`logs()`) và luật `settled` theo thứ tự ưu tiên (`sessionEnded()`, `readSessionPids()`, `logState()`, `settledLogDates()`): `bin/entity/log-list.mjs:16-83`
- Định dạng `stub` và kiểm tra `noise`: `bin/entity/stub.mjs:1-138`
- Cổng `gate()`, chọn dự án `pick()`, và hành vi ghi khóa/khởi chạy nền trong `curateBg()`: `bin/feature/curate/bg.mjs:16-148`
- Gom batch và ghi thư mục run thật (`prep()`, `classifyUnits()`, `packBatches()`, `writeRun()`, `--one-batch`): `bin/feature/curate/prep.mjs:40-144`
- Kiểm tra `preflight` qua `NINEROUTER_URL/v1/messages`: `bin/feature/curate/preflight.mjs:1-34`
- Điều phối `--one-batch`, `pool()`, `Promise.all` cho writer/drafter, `check()`/`verifyStep()` thử lại, `noiseOnlySteps()`, và ghi trạng thái: `bin/feature/curate/driver.mjs:37-66`, `bin/feature/curate/driver.mjs:90-191`, `bin/feature/curate/driver.mjs:193-289`
- Lệnh `curate drive`, `curate status`, `curate runs`, `curate ready`: `bin/feature/curate/drive.mjs:1-223`
- Đối chiếu mã nguồn `grep`, gom đầu vào `inputs`, sửa lỗi `repair`, và kiểm tra cuối `verify` (frontmatter note và kiểm tra draft): `bin/feature/curate/repo-grep.mjs:1-264`, `bin/feature/curate/inputs.mjs:1-48`, `bin/feature/curate/repair.mjs:1-123`, `bin/feature/curate/verify.mjs:200-363`
- Trạng thái run (`status.json` chỉ lưu `running`/`ready`/`failed`, `reviewed` suy từ `committed.txt`), `readyRuns()`, `infraBreaker()`, `recentFailure()`, `pruneRuns()` (dọn sau `30` ngày): `bin/entity/run-state.mjs:9-139`
- Đường dẫn thư mục run và file tạm: `bin/entity/run.mjs:13-52`, `bin/entity/cache.mjs:5-14`
- Cơ chế xem trước `--show` (`showDrafts()` ghi `shown.json`, gọi `reviewDrops()` và in diff), duyệt, từ chối, phủ quyết (`apply()`, `applyVetoes()`, `logApply()`): `bin/feature/curate/apply.mjs:57-238`, `bin/feature/curate/apply.mjs:282-448`
- Chứng minh lưu trữ và di chuyển byte nguyên vẹn (`archiveProof()`, `archiveOne()`): `bin/feature/curate/archive.mjs:89-188`
- Đóng gói commit và đồng bộ (`commit()`, `skipDecisions()`, `commitMessage()`, `syncAndStamp()`): `bin/feature/curate/commit.mjs:16-158`
- Định nghĩa và script chỉ số `curate-*`: `docs/spec/audit/instruments.md:27-37`, `docs/spec/audit/instruments.md:223`, `docs/spec/audit/instruments.md:236-240`, `docs/spec/audit/instruments.md:350-354`, `docs/spec/audit/instruments.md:433-434`, `bin/feature/audit/measure/curate-omissions-per-run.mjs:1-24`, `bin/feature/audit/measure/curate-role-cost-and-timeouts.mjs:1-56`, `bin/feature/audit/measure/curate-usd-per-kept-item.mjs:1-32`, `bin/feature/audit/measure/curate-*.mjs`
