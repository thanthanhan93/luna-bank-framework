# Curate hoạt động như thế nào

Curate chuyển log phiên làm việc thành ghi chú kiến thức (`knowledge/`), quy tắc (`rules/`) và kỹ năng (`skills/`) trong bank.
`curate-bg` tự chạy khi một dự án có đủ `8` log đã kết thúc; `/curate` cho phép chạy thủ công.
Bạn xem kết quả, quyết định từng bản nháp rule/skill và có thể phủ quyết ghi chú trước khi hệ thống lưu log vào `archive/`.

## Nhìn một lượt

Một **run** là một lượt xử lý log của một dự án.
Log và **stub** (phiếu tóm tắt phiên do hook tạo) cùng phiên đi thành một **unit**.
Chỉ đầu ra đã giải quyết hết mới cho phép lưu cả cặp.

```mermaid
flowchart LR
    A["Log đã kết thúc"] --> B["Chọn batch, tạo nháp"]
    B --> C["Bạn duyệt"]
    C -->|"Đã giải quyết"| D["Lưu log và đồng bộ bank"]
    C -->|"Còn mục bị giữ"| E["Log ở lại cho lượt sau"]
    B -.->|"Run lỗi"| E
```

| Nếu bạn muốn | Đến phần |
|---|---|
| Hiểu log nào được chọn và run làm gì | [Các nhánh xử lý](#cac-nhanh-xu-ly) |
| Biết một run bị chặn ở đâu | [Khi chạy nền không bắt đầu](#khi-chay-nen-khong-bat-au) |
| Xem thứ gì chỉ là nháp, thứ gì được lưu | [Đầu ra và nơi lưu](#au-ra-va-noi-luu) |
| Kiểm tra một run hoặc số đo audit | [Kiểm tra và đo](#kiem-tra-va-o) |

## Các nhánh xử lý

### 1. Log nào đã kết thúc?

**Settled** nghĩa là phiên gắn với log đã kết thúc, không còn được ghi thêm.
Hệ thống xét theo thứ tự; điều kiện trước đã quyết định thì không xét tiếp:

```mermaid
flowchart LR
    A{"Có closed hợp lệ?"} -->|"Có"| Z["Đã kết thúc"]
    A -->|"Không"| B{"Biết trạng thái PID?"}
    B -->|"Đã tắt"| Z
    B -->|"Còn sống"| O["Còn mở"]
    B -->|"Không biết"| C{"Im lặng ít nhất 2 giờ?"}
    C -->|"Có"| Z
    C -->|"Không"| O
```

1. **`closed:` hợp lệ.** Với log, thời gian sửa file (`mtime`) không được vượt mốc `closed` quá `windows.log_closed_tolerance_ms` (`5` giây). Với stub, chỉ cần có mốc `closed:` hợp lệ.
2. **Trạng thái tiến trình.** Nếu `session:` có bản ghi PID, PID còn sống giữ log ở trạng thái mở dù đã im lặng quá `2` giờ; PID đã tắt cho phép chọn log ngay. Hệ thống đọc bản ghi phiên của Claude và OpenCode, cùng bản ghi agy nếu có.
3. **Im lặng.** Chỉ khi không xác định được PID, `mtime` cách hiện tại ít nhất `windows.session_idle_ms` (`2` giờ) mới cho phép chọn log.

Một phiên để mở ngầm có PID còn sống sẽ không được gom vào curate.

| Khi nào, ai | Chặn hoặc rẽ nhánh | Để lại và kiểm tra |
|---|---|---|
| `curate-bg` hoặc `prep` đọc `work/<p>/log/`; hook ghi `closed:` | PID sống giữ log mở; không có PID thì cần đủ `2` giờ | Log vẫn ở `log/`; `settledLogDates()` loại stub và log bị giữ khỏi danh sách chọn. Chưa có lệnh chỉ đọc chuyên đếm log settled. |

### 2. Run lấy log nào?

`prep` ghép log với stub cùng `session:`; nội dung stub không gửi cho extractor.
Stub mồ côi của phiên đã kết thúc hoặc log đã xong nhưng không có nội dung cần trích xuất được xếp **noise**: không gọi agent để xử lý phần đó, nhưng vẫn xét lưu kho ở cuối.

```mermaid
flowchart TD
    A{"Chạy theo cách nào?"} -->|"Chạy nền"| B["Kiểm tra ngưỡng và cooldown"]
    A -->|"Thủ công"| C["Chọn log đủ điều kiện"]
    B -->|"Đủ điều kiện"| C
    B -->|"Chưa đủ hoặc đang chờ"| D["Chưa chạy"]
    C --> E["Gom batch cũ nhất"]
    E --> F["Log mới hơn chờ lượt sau"]
```

Sơ đồ mô tả run do driver khởi tạo; `prep` gọi trực tiếp có thể tạo nhiều batch.

- **Chạy nền.** `gate()` đòi một dự án có ít nhất `curate.trigger_logs_count` (`8`) log settled chưa bị giữ và đã hết `cooldown` (`6` giờ sau lỗi chạy nền). `pick()` chọn dự án có log settled cũ nhất.
- **Chạy thủ công.** `/curate` gọi `drive`; nó không phụ thuộc ngưỡng `8` hay cooldown, và cũng bỏ qua breaker cùng kiểm tra run `ready` của dự án khác. `/curate review` chỉ lấy run đã `ready`, không khởi động pipeline mới.
- **Đóng gói.** Driver dùng `prep --one-batch` để lấy batch cũ nhất trong `curate.batch_budget_chars` (`40.000` ký tự). Log mới hơn chờ run sau. `prep` gọi trực tiếp không có `--one-batch` có thể tạo nhiều batch.
- **Chống lấy trùng.** Log trong run `running` hoặc `ready` được giữ (`held`). Run `failed` hoặc đã `reviewed` nhả log chưa lưu để xét ở lượt sau.

| Khi nào, ai | Chặn hoặc rẽ nhánh | Để lại và kiểm tra |
|---|---|---|
| `curate-bg` chạy `gate()` và `pick()`; `prep` phân loại unit và đóng batch | `below-threshold`, `cooldown`, hoặc log bị run khác giữ; hai lý do đầu chỉ chặn chạy nền | `units.json` ghi `startCommit`, `units`, `noise`; `prep/batch-<k>.prompt.md` chứa log đánh số dòng; `status.json` là `running`. Xem `curate runs` hoặc `curate status <run-id>`. |

### 3. Run tạo nháp thế nào?

Một **claim** là một mệnh đề từ log, gắn nhãn `fact` (dữ kiện) hoặc `lesson` (bài học).
Driver làm các bước theo thứ tự sau; chỉ những vai trò được nêu cùng bước mới chạy song song.

```mermaid
flowchart TD
    A["Tách và kiểm claim"] --> B["Đối chiếu, lấy ngữ cảnh"]
    B --> C["Writer: soạn ghi chú"]
    B --> D["Drafter: soạn rule, skill"]
    C --> E["Kiểm tra bản nháp"]
    D --> E
    E -->|"Đạt"| F["Chờ bạn duyệt"]
    E -->|"Vẫn lỗi sau thử lại"| G["Run thất bại"]
```

1. **Extract và validate.** `curate-extractor` ghi claim theo từng batch; pool tối đa `curate.bg_parallel_count` (`4`) batch. Run do driver khởi tạo chỉ có một batch. `validate` kiểm tra dòng nguồn và nhãn; batch lỗi được thử lại một lần.
2. **Grep và inputs.** `grep` đối chiếu fact với repo của scope dự án, không grep `global`. `inputs` lấy INDEX, danh sách rules/skills và các lát cắt quyết định gần nhất `90` ngày từ `curate/decisions.jsonl` cho từng lớp.
3. **Write và draft.** `curate-writer` và `curate-drafter` chạy đồng thời. Writer tạo ghi chú trong `write/stage/` và `write/manifest.json`. Drafter nhóm lesson thành rule, skill hoặc skip, ghi vào `draft/` cùng `drafts.json` và `decline_hint` để tham khảo.
4. **Repair và verify.** Driver đối chiếu claim ID, target scope, frontmatter và file nháp. Driver chỉ thử lại role một lần khi role quá hạn, bị dừng vì lặp một tool call lỗi (mặc định 5 lần lỗi liên tiếp cùng tool và input thì process group bị kill ngay, chi phí không rõ), hoặc ghi output thiếu hay sai định dạng; lỗi khởi động, thoát với mã khác 0 hoặc `is_error` làm bước thất bại ngay, không thử lại. Thành công đưa run sang `ready`; thất bại ghi `failed` và `findings.jsonl`.

Run chỉ có noise không gọi ba agent; nó vẫn đi qua bước kiểm tra rồi thành `ready`.
Nếu run `failed`, chỉ chạy `drive --resume <run-id>` theo yêu cầu của bạn; các bước và đầu ra đã xong được dùng lại, role lỗi mới chạy lại.
Một lần resume không kiểm tra log đã sửa sau `prep`.

| Khi nào, ai | Chặn hoặc rẽ nhánh | Để lại và kiểm tra |
|---|---|---|
| Driver chạy sau `prep`, gọi ba agent và các bước CLI | `preflight`, `context agent`, timeout, validate hoặc verify lỗi sau retry | `extract/`, `validate/`, `grep/`, `inputs/`, `write/`, `draft/`, `verify/summary.txt`, `roles.jsonl`, `findings.jsonl`; `curate status <run-id> --why` giải thích run lỗi. |

### 4. Bạn duyệt gì?

`ready` là điểm dừng chờ bạn; run không tự hết hạn.
`/curate` trình bày Report block về ghi chú và các mục bị loại trước khi commit, kể cả khi không có bản nháp rule/skill.
`curate apply --run <run-id> --show` in `DRAFTS <n>`, bản nháp được đánh số, diff, `quote:`, `src:`, `declined-before:` nếu từng từ chối và `decline-hint:`.
Các bản nháp rule/skill được đưa theo nhóm tối đa `10` mục.

| Quyết định | Điều xảy ra |
|---|---|
| `y` hoặc `--yes` | Ghi bản nháp rule/skill đã chọn vào bank; ghi chú writer được duyệt chuyển từ vùng nháp vào `knowledge/`. |
| `n` hoặc `--decline-reasons` | Không ghi bản nháp. Bạn có thể nêu lý do; nếu không, agent viết lý do có tiền tố `agent:`. Khi dùng CLI trực tiếp, bạn phải cung cấp lý do. `decline_hint` không thay thế lý do. Quyết định vào `curate/decisions.jsonl` để run sau tránh lặp. |
| `e` | Agent đề xuất bản sửa; xác nhận của bạn cũng là đồng ý ghi bản đó. Agent cập nhật file nháp và hiển thị lại trước khi ghi. Nếu từ chối bản sửa, file nháp không đổi và bạn chọn lại. |
| Phủ quyết ghi chú (`--veto-notes`) | Không đưa ghi chú vào bank; log nguồn của ghi chú ở lại `log/` cho lần sau. |
| File `from` của một move bị sửa sau khi run bắt đầu | `apply` giữ `from` và in `from-kept`. |
| Ghi lỗi giữa chừng | Target đã ghi được tính là applied; chạy lại hội tụ về cùng kết quả. |
| Target đổi sau `startCommit` | `apply` báo `dropped` hoặc `refused` với `target-changed`; nguồn ở lại `log/` để xử lý lại. |

`--show` là bước xem trước; lựa chọn số cũ bị từ chối nếu danh sách nháp đổi sau lần xem.
Không có bản nháp vẫn cần `apply --yes none` trước `commit`.

| Khi nào, ai | Chặn hoặc rẽ nhánh | Để lại và kiểm tra |
|---|---|---|
| Bạn chọn qua `/curate`; `apply` thực hiện quyết định khi run `ready` | Thiếu lý do decline; nháp đổi sau `--show`; target đổi sau `startCommit` | Bank nhận mục được duyệt; `apply/shown.json`, `apply/apply.json`, `apply/dropped.json` hoặc `apply/refused.json` ghi kết quả. Xem trước bằng `curate apply --run <run-id> --show`. |

### 5. Log nào được lưu kho?

`commit` dùng **archive proof**: từng log hoặc stub chỉ vào `work/<p>/log/archive/` khi mọi đầu ra bắt nguồn từ nó đã được xử lý.
Ghi chú phải được áp dụng hoặc skip; draft phải được duyệt, từ chối hoặc skip; noise không có claim cần giải quyết.
Nếu một bên của cặp log/stub còn mục `dropped`, `refused`, `vetoed`, giữ vì secret hoặc chưa quyết định, cả cặp ở lại `log/`.

```mermaid
flowchart LR
    A["Log và stub cùng phiên"] --> B{"Mọi đầu ra đã giải quyết?"}
    B -->|"Có"| C["Cả cặp vào archive"]
    B -->|"Không"| D["Cả cặp ở lại log"]
```

Hệ thống chuyển file nguyên byte, không ghi thêm frontmatter và không xóa log.

`commit` ghi `commit/body.txt`, chạy `bank check` nhưng chỉ in lỗi dạng `warn:`, rồi gọi `bank sync` để tạo một commit có `run: <id>` và ghi `committed.txt`.
Run chuyển sang `reviewed`; log chưa lưu thoát trạng thái `held`.
Nếu sync lỗi, commit trả lỗi; nếu đã commit tại chỗ nhưng push lỗi, dòng `<sha> not pushed: ...` phải được báo lại.

| Khi nào, ai | Chặn hoặc rẽ nhánh | Để lại và kiểm tra |
|---|---|---|
| Sau `apply`, `commit` kiểm từng nguồn và đồng bộ bank | Thiếu quyết định hoặc `apply/apply.json`, thiếu `verify/summary.txt`, run đã commit, hoặc sync lỗi | Log đã giải quyết vào `archive/`; log còn vấn đề ở `log/`; `commit/body.txt` và `committed.txt` ghi kết quả. Đọc dòng `committed <sha>` và mọi `warn:`. |

## Khi chạy nền không bắt đầu

`gate()` kiểm tra theo thứ tự `off`, `no-claude`, `no-key`, `running`, `breaker`, `unreviewed`, chọn dự án (`cooldown` hoặc `below-threshold`), `no-router`, rồi `locked`.
Lý do đầu tiên khớp quyết định kết quả; các bảng dưới đây nhóm theo cách xử lý, không phải thứ tự kiểm tra.
`curate-bg` có thể ghi hoặc xoá `bg-skip.json` dù bị chặn, nên không dùng lệnh này như phép kiểm chỉ đọc.

### Sửa cấu hình hoặc dịch vụ

| Lý do | Nghĩa là | Cách xử lý |
|---|---|---|
| `off` | Chạy ngầm bị tắt | Chạy `node bin/bank.mjs curate-bg --on`. |
| `no-claude` | Không có `claude` trong `PATH` | Cài CLI hoặc sửa `PATH`. |
| `no-key` | Thiếu `NINEROUTER_KEY` hoặc `NINEROUTER_URL` | Đặt đủ hai biến môi trường. |
| `no-router` | Không liên lạc được với `NINEROUTER_URL` | Kiểm tra URL và dịch vụ 9router. |

### Giải quyết run đang có

| Lý do | Nghĩa là | Cách xử lý |
|---|---|---|
| `running` | Run khác đang chạy; run `running` không được cập nhật quá ngưỡng `RUN_FAILED_AFTER_MS` được đọc là `failed` | Xem `curate status <run-id>`; `curate runs` chỉ liệt kê run đã kết thúc. |
| `locked` | Run nền khác giữ `bg.lock` | Chờ khóa được nhả; khóa quá `3` giờ có thể bị thu hồi. |
| `breaker` | Hai run gần nhất liên tiếp lỗi hạ tầng (model, auth, budget hoặc router) | Sửa lỗi rồi chạy thủ công `curate drive` thành công một lần. |
| `unreviewed` | Có run `ready` chưa duyệt, kể cả ở dự án khác | Dùng `/curate review` và hoàn tất commit. |

### Chờ log hoặc chạy thủ công

| Lý do | Nghĩa là | Cách xử lý |
|---|---|---|
| `below-threshold` | Chưa dự án nào có đủ `8` log settled chưa bị giữ | Chờ thêm log hoặc gọi `/curate` thủ công. |
| `cooldown` | Dự án đủ log vừa lỗi chạy nền trong `6` giờ | Chờ hết cooldown hoặc dùng `curate drive --project <p>`. |

Trước `gate()`, `curate-bg` thoát mã `0` mà không in gì nếu thiếu thư mục bank, đang ở tiến trình `BANK_BG`, hoặc đang chạy trong Orca worker.
Trường hợp thiếu bank cần sửa `MEMORY_BANK`; hai trường hợp còn lại là tránh tự gọi chạy nền lặp lại.

## Đầu ra và nơi lưu

### Trong run dir tạm

`bank:.cache/curate/<run>/` được bank bỏ qua khi commit.
Các file này phục vụ việc theo dõi và tiếp tục run, không phải kết quả cuối trong bank.
Run `failed` và `reviewed` quá `curate.prune_days` (`30` ngày) được dọn khi cổng chạy nền mở; run `ready` không bị dọn theo tuổi.

| Dữ liệu | Đường dẫn | Dùng để |
|---|---|---|
| Unit, noise và commit gốc | `units.json` | Giữ nguồn và kiểm target ở `apply`. |
| Trạng thái `running`, `ready`, `failed`, `reviewed` | `status.json` | `gate()`, `curate status` và thông báo phiên. |
| Batch log có đánh số dòng | `prep/batch-<k>.prompt.md` | Đầu vào extractor. |
| Claim và lý do loại claim | `extract/`, `validate/` | Grep và các agent viết nháp. |
| Kết quả đối chiếu và ngữ cảnh | `grep/`, `inputs/` | Writer và drafter. |
| Ghi chú nháp và manifest | `write/stage/`, `write/manifest.json` | Verify và apply. |
| Rule/skill nháp và chỉ mục | `draft/`, `draft/drafts.json` | Hiển thị, duyệt và apply. |
| Kết quả duyệt và các target bị chặn | `apply/` | Archive proof và audit. |
| Kết quả kiểm, nội dung commit, mã commit | `verify/summary.txt`, `commit/body.txt`, `committed.txt` | Commit và trạng thái reviewed. |
| Lần gọi role và lỗi | `roles.jsonl`, `findings.jsonl` | `curate status --why` và audit. |

`bg.lock`, `bg.log`, `bg-skip.json` và `runs.jsonl` nằm trực tiếp trong `bank:.cache/curate/`, dùng chung cho các run.

### Trong bank sau khi duyệt

| Dữ liệu | Đường dẫn | Ai dùng |
|---|---|---|
| Ghi chú mới hoặc cập nhật | `knowledge/<scope>/<slug>.md` | Tìm kiếm và ngữ cảnh phiên. |
| Rule được duyệt | `rules/<scope>/<slug>.md` | Hook nạp rule và drafter. |
| Skill được duyệt | `skills/<scope>/<name>/SKILL.md` | Agent nạp skill và drafter. |
| Lý do decline và các mục skip | `curate/decisions.jsonl` | Run sau đọc lát cắt quyết định, audit. |
| Log/stub đã giải quyết | `work/<p>/log/archive/` | Hoạt động gần đây; `prep` bỏ qua. |
| Commit của run | Lịch sử git bank | Đồng bộ, kiểm tra và audit. |

## Kiểm tra và đo

Các lệnh sau chạy tại repo chứa `bin/bank.mjs`.
`curate runs`, `curate ready`, `curate status` và `apply --show` dùng để xem; `curate prep`, `curate drive`, `curate-bg`, `apply --yes` và `commit` có thể thay đổi trạng thái.

| Muốn biết | Lệnh | Đọc kết quả |
|---|---|---|
| Các run đã kết thúc | `node bin/bank.mjs curate runs` | Mỗi dòng có thời điểm, run ID, trạng thái, lỗi nếu có, chi phí và thời lượng; không dùng để tìm run đang chạy. |
| Run chờ duyệt | `node bin/bank.mjs curate ready` | Run `ready` theo thứ tự cũ nhất; không có dòng nào nghĩa là không có run phù hợp. |
| Run cụ thể hoặc lỗi | `node bin/bank.mjs curate status <run-id> --why` | Với run `failed`, in thêm bước lỗi, lần gọi role và đường dẫn log thô. |
| Nháp và ghi chú trước quyết định | `node bin/bank.mjs curate apply --run <run-id> --show` | `DRAFTS <n>` là số nháp cần duyệt, theo sau là nội dung để xem. |
| Kiểm tra sau commit | Dòng `committed <sha>`, `warn:` và `<sha> not pushed: ...` | Phân biệt commit thành công, cảnh báo bank check và push chưa xong. |

### Khi chạy thủ công gặp nhánh khác

`/curate` gọi `curate drive` và nhận `run <id> ready|running|started`; run `ready` đang có được dùng lại, run `running` không khởi động lần nữa.
`/curate all` xử lý từng dự án, một run cho mỗi dự án; mỗi run `ready` vẫn phải được duyệt và commit riêng.
Khi chờ, `curate status <run-id> --wait` trả mã `0` nếu đã `ready` hoặc `reviewed`, mã `2` nếu còn chạy, mã `1` nếu lỗi, và mã `3` nếu không đọc được run.
Với mã `1`, xem `status <run-id> --why` rồi dừng; chỉ dùng `drive --resume <run-id>` khi bạn yêu cầu thử lại.
Nếu `drive` báo `nothing to curate` hoặc `locked`, không có run mới để duyệt.

### Các chỉ số audit

| Mã `curate-*` | Câu hỏi được đo |
|---|---|
| `curate-failed-run-share` | Trong `30` run kết thúc gần nhất, tỷ lệ lỗi theo nguyên nhân và bước? |
| `curate-success-share` | Mỗi tuần, tỷ lệ run có trạng thái mới nhất `ready`, `reviewed` hoặc `committed`? |
| `curate-dropped-items-per-run` | Trung bình số mục `dropped` mỗi run trong tập `30` run đó? |
| `curate-omissions-per-run` | Trung bình số finding `class: omission` của mỗi run trong tập đó? Tính các finding đã ghi, kể cả trước retry. |
| `curate-fix-prs-per-month` | Mỗi tháng có bao nhiêu PR sửa mã curate? |
| `curate-accept-share` | Theo lớp, phần được áp dụng trên tổng áp dụng, decline, veto và skip? Chỉ dùng `curate-run` v3, không so trực tiếp với chuỗi v1/v2. |
| `curate-accepted-items-per-run` | Trung vị và p90 mục được nhận theo `rule`, `skill`, `note`? |
| `curate-duration-and-manual-share` | Thời gian trung vị và tỷ lệ run thủ công theo tuần? |
| `curate-decline-reasons-by-layer` | Tỷ lệ decline/skip và lý do theo lớp? |
| `curate-role-cost-and-timeouts` | Chi phí trung bình, tỷ lệ gọi role lỗi và thời gian trung vị theo role? Tỷ lệ timeout riêng hiện thiếu phân lớp. |
| `curate-finding-share-by-kind` | Tỷ lệ finding theo `class` hoặc `severity`? |
| `curate-written-invalidated-share` | Bao nhiêu mục đã viết bị vô hiệu hóa hoặc xóa sau đó? |
| `curate-usd-per-kept-item` | Chi phí USD cho một mục được giữ? |
| `curate-usd-burned` | Chi phí của run lỗi theo tuần? |

`curate-review-seconds-per-draft` có trong đặc tả audit nhưng chưa có script đo riêng trong `bin/feature/audit/measure/`.

## Nguồn

- Luồng và định dạng file: `docs/map/curate.md:4-25`.
- Các bước duyệt và xử lý lỗi: `prompts/commands/curate/SKILL.md:20-60`.
- Điều kiện settled: `bin/entity/log-list.mjs:48-84`; ngưỡng: `config/defaults.json:75-90`, `config/defaults.json:118-129`.
- Cổng nền và lối thoát: `bin/feature/curate/bg.mjs:22-54`, `bin/feature/curate/bg.mjs:101-147`.
- Batch, trạng thái run và driver: `bin/feature/curate/prep.mjs:40-144`, `bin/entity/run-state.mjs:38-68`, `bin/entity/run-state.mjs:93-118`, `bin/feature/curate/driver.mjs:90-168`, `bin/feature/curate/driver.mjs:267-289`.
- Apply và archive: `bin/feature/curate/apply.mjs:57-150`, `bin/feature/curate/apply.mjs:282-448`, `bin/feature/curate/archive.mjs:89-188`, `bin/feature/curate/commit.mjs:16-158`.
- Định nghĩa audit: `docs/spec/audit/instruments.md:27-37`, `docs/spec/audit/instruments.md:222-240`, `docs/spec/audit/instruments.md:344-447`.
