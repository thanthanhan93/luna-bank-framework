# Curate hoạt động như thế nào

!!! abstract "Tóm tắt trong 10 giây"
    **Curate** chuyển log phiên làm việc thành ghi chú kiến thức (`knowledge/`), quy tắc (`rules/`) và kỹ năng (`skills/`) trong bank.
    `curate-bg` tự chạy khi một dự án có đủ `8` log đã kết thúc (`settled`), còn `/curate` cho phép chạy và duyệt thủ công.
    Mỗi phiên ghép thành một **unit** (log + stub); chỉ khi mọi đầu ra bắt nguồn từ unit đã giải quyết xong thì **archive proof** mới chuyển cả cặp vào `work/<p>/log/archive/`.

## Các thành phần chính

Một **run** là một lượt xử lý log của một dự án, đi qua các thành phần sau:

<div class="grid cards" markdown>

-   :material-package-variant-closed:{ .lg } **Batch & Unit (`prep`)**

    ---

    Ghép log và **stub** (phiếu tóm tắt phiên do hook tạo) cùng `session:` thành một **unit**.
    Phân loại **noise** và đóng gói batch cũ nhất trong ngưỡng `curate.batch_budget_chars` (`40.000` ký tự).

-   :material-magnify-scan:{ .lg } **Extractor (`curate-extractor`)**

    ---

    Đọc batch log đã đánh số dòng và tách các **claim** gắn nhãn `fact` hoặc `lesson`.
    Chạy song song tối đa `curate.bg_parallel_count` (`4`) batch; bước `validate` kiểm tra dòng nguồn và nhãn.

-   :material-notebook-edit-outline:{ .lg } **Writer (`curate-writer`)**

    ---

    Dùng kết quả `grep` (đối chiếu repo dự án, không grep `global`) và `inputs` để soạn hoặc cập nhật ghi chú vào `write/stage/` cùng `write/manifest.json`.

-   :material-shield-edit-outline:{ .lg } **Drafter (`curate-drafter`)**

    ---

    Nhóm các `lesson` thành bản nháp `rule`, `skill` hoặc `skip` trong `draft/` kèm `drafts.json` và `decline_hint` tham khảo.

-   :material-account-check-outline:{ .lg } **Staging & Duyệt (`apply`)**

    ---

    Run `ready` chờ vô thời hạn; `apply --show` hiển thị tối đa `10` nháp mỗi lượt để bạn chọn `y`, `n`, `e` hoặc phủ quyết ghi chú (`--veto-notes`).

-   :material-archive-check-outline:{ .lg } **Định tuyến & Lưu kho (`commit`)**

    ---

    Kiểm **archive proof**, chuyển cặp log/stub đã giải quyết nguyên byte vào `work/<p>/log/archive/`, chạy `bank check` (`warn:`) rồi `bank sync`.

</div>

```mermaid
flowchart LR
    L["Log đã kết thúc"]:::prep --> P["prep: đóng batch"]:::prep
    P --> A["Extractor, Writer, Drafter"]:::agent
    A --> H["Bạn duyệt (apply)"]:::human
    H -->|"Đã giải quyết"| C["Lưu archive và sync bank"]:::bank
    H -->|"Còn mục bị giữ"| K["Log ở lại log/"]:::fail
    A -.->|"Run lỗi"| K

    classDef prep fill:#e0f2f1,stroke:#00695c,color:#004d40
    classDef agent fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
    classDef human fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef bank fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef fail fill:#ffebee,stroke:#c62828,color:#b71c1c
```

## Log nào được chọn và đóng gói thế nào?

### 1. Điều kiện settled của log

**Settled** nghĩa là phiên gắn với log đã kết thúc và không còn được ghi thêm.
Hệ thống xét ba điều kiện theo thứ tự; điều kiện trước đã quyết định thì không xét tiếp:

```mermaid
flowchart LR
    A{"Có closed hợp lệ?"}:::gate -->|"Có"| Z["Đã kết thúc (settled)"]:::bank
    A -->|"Không"| B{"Biết trạng thái PID?"}:::gate
    B -->|"Đã tắt"| Z
    B -->|"Còn sống"| O["Còn mở"]:::fail
    B -->|"Không biết"| C{"Im lặng >= 2 giờ?"}:::gate
    C -->|"Có"| Z
    C -->|"Không"| O

    classDef gate fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef bank fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef fail fill:#ffebee,stroke:#c62828,color:#b71c1c
```

1. **`closed:` hợp lệ.** Với log, `mtime` không được vượt mốc `closed` quá `windows.log_closed_tolerance_ms` (`5` giây). Với stub, chỉ cần có mốc `closed:` hợp lệ.
2. **Trạng thái tiến trình (PID).** Nếu `session:` có bản ghi PID (hệ thống đọc bản ghi phiên Claude, OpenCode và agy nếu có), PID còn sống giữ log mở dù đã im lặng quá `2` giờ; PID đã tắt cho phép chọn ngay.
3. **Im lặng.** Chỉ khi không xác định được PID, `mtime` cách hiện tại ít nhất `windows.session_idle_ms` (`2` giờ) mới cho phép chọn log.

!!! tip "Phiên nền có PID sống"
    Một phiên để mở ngầm có PID còn sống sẽ không bao giờ bị gom vào curate.
    `settledLogDates()` loại stub và log đang bị giữ khỏi danh sách chọn; hiện chưa có lệnh chỉ đọc chuyên đếm log settled.

### 2. Ghép unit và chọn batch

`prep` ghép log với stub cùng `session:`; nội dung stub không gửi cho extractor.
Stub mồ côi của phiên đã kết thúc hoặc log đã xong nhưng không có nội dung trích xuất được xếp là **noise**: không gọi agent xử lý, nhưng vẫn xét lưu kho ở cuối.

```mermaid
flowchart TD
    A{"Cách khởi tạo run?"}:::gate -->|"Chạy nền (curate-bg)"| B["Kiểm tra ngưỡng 8 log và cooldown"]:::gate
    A -->|"Thủ công (/curate)"| C["Chọn log đủ điều kiện"]:::prep
    B -->|"Đủ điều kiện"| C
    B -->|"Chưa đủ / chờ"| D["Chưa chạy"]:::fail
    C --> E["prep --one-batch: gom batch cũ nhất"]:::prep
    E --> F["Log mới hơn chờ lượt sau"]:::prep

    classDef gate fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef prep fill:#e0f2f1,stroke:#00695c,color:#004d40
    classDef fail fill:#ffebee,stroke:#c62828,color:#b71c1c
```

- **Chạy nền (`curate-bg`).** `gate()` đòi dự án có ít nhất `curate.trigger_logs_count` (`8`) log settled chưa bị giữ và đã hết `cooldown` (`6` giờ sau lỗi chạy nền). `pick()` chọn dự án có log settled cũ nhất.
- **Chạy thủ công (`/curate`).** Gọi `drive`, không phụ thuộc ngưỡng `8` hay cooldown, và bỏ qua `breaker` cùng kiểm tra run `ready` của dự án khác. `/curate review` chỉ lấy run đã `ready`, không khởi động pipeline mới.
- **Đóng gói & chống lấy trùng.** Driver dùng `prep --one-batch` lấy batch cũ nhất trong `curate.batch_budget_chars` (`40.000` ký tự); gọi `prep` trực tiếp không có `--one-batch` có thể tạo nhiều batch. Log thuộc run `running` hoặc `ready` bị giữ (`held`); run `failed` hoặc `reviewed` nhả log chưa lưu cho lượt sau.

=== "1. Quét log và kiểm tra settled"
    `curate-bg` hoặc `prep` đọc `work/<p>/log/`.
    Log có `closed:` hợp lệ (hoặc PID đã tắt, hoặc im lặng `>= 2` giờ khi không rõ PID) được đưa vào tập settled; log đang thuộc run `running`/`ready` bị loại.

=== "2. Ghép cặp và phân loại noise"
    `prep` ghép log và stub có cùng `session:` thành một unit.
    Stub mồ côi đã đóng hoặc log rỗng không có nội dung trích xuất được xếp vào `noise` trong `units.json`.

=== "3. Đóng gói batch và giữ trạng thái"
    `prep --one-batch` đánh số dòng các log cũ nhất cho tới ngưỡng `40.000` ký tự vào `prep/batch-<k>.prompt.md`.
    `units.json` ghi `startCommit`, `units`, `noise`; `status.json` chuyển sang `running`.

??? info "Kiểm tra kết quả của bước `prep`"
    Xem `units.json`, `prep/batch-<k>.prompt.md` và `status.json` trong `bank:.cache/curate/<run>/`, hoặc chạy `node bin/bank.mjs curate runs` và `node bin/bank.mjs curate status <run-id>`.

## Run bắt đầu, qua cổng và tạo nháp thế nào?

### 1. Luồng xử lý của driver

Một **claim** là mệnh đề trích từ log, gắn nhãn `fact` (dữ kiện) hoặc `lesson` (bài học).
Driver chạy tuần tự theo 4 bước; chỉ những role nằm cùng bước mới chạy song song:

```mermaid
flowchart TD
    A["1. Extract & Validate<br/>curate-extractor tách fact/lesson"]:::agent --> B["2. Grep & Inputs<br/>đối chiếu repo dự án + đọc 90 ngày decisions"]:::prep
    B --> C["3. Writer<br/>soạn note vào write/stage/"]:::agent
    B --> D["3. Drafter<br/>nhóm lesson thành rule/skill/skip"]:::agent
    C --> E["4. Repair & Verify<br/>kiểm claim ID, scope, frontmatter"]:::gate
    D --> E
    E -->|"Đạt"| F["ready: chờ bạn duyệt"]:::human
    E -->|"Lỗi sau retry"| G["failed + findings.jsonl"]:::fail

    classDef prep fill:#e0f2f1,stroke:#00695c,color:#004d40
    classDef agent fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
    classDef gate fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef human fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef fail fill:#ffebee,stroke:#c62828,color:#b71c1c
```

1. **Extract và validate.** `curate-extractor` ghi claim theo batch; pool chạy tối đa `curate.bg_parallel_count` (`4`) batch (run do driver khởi tạo chỉ có 1 batch). `validate` kiểm tra dòng nguồn và nhãn; batch lỗi được thử lại một lần.
2. **Grep và inputs.** `grep` đối chiếu `fact` với repo của scope dự án, không grep `global`. `inputs` lấy INDEX, danh sách rules/skills và lát cắt quyết định `90` ngày gần nhất từ `curate/decisions.jsonl` cho từng lớp.
3. **Write và draft.** `curate-writer` và `curate-drafter` chạy đồng thời. Writer tạo ghi chú trong `write/stage/` và `write/manifest.json`. Drafter nhóm `lesson` thành `rule`, `skill` hoặc `skip`, ghi vào `draft/` cùng `drafts.json` và `decline_hint` tham khảo.
4. **Repair và verify.** Driver đối chiếu claim ID, target scope, frontmatter và file nháp. Driver chỉ thử lại role một lần khi role quá hạn, bị dừng vì lặp một tool call lỗi (mặc định 5 lần lỗi liên tiếp cùng tool và input sẽ kill process group ngay, chi phí không rõ), hoặc output thiếu hay sai định dạng. Lỗi khởi động, thoát mã khác `0` hoặc `is_error` làm bước thất bại ngay, không thử lại.

!!! tip "Run chỉ có noise và chạy lại khi lỗi (`--resume`)"
    Run chỉ có `noise` không gọi ba agent nhưng vẫn qua bước verify để thành `ready`.
    Nếu run `failed`, chỉ chạy `drive --resume <run-id>` khi bạn yêu cầu: các bước và đầu ra đã xong được dùng lại, chỉ role lỗi chạy lại; lần resume không kiểm tra lại log đã sửa sau `prep`.

=== "1. Tách và kiểm tra claim"
    `curate-extractor` đọc `prep/batch-0.prompt.md` và xuất danh sách claim kèm dòng trích dẫn (`fact` hoặc `lesson`).
    `validate` xác minh số dòng và nhãn hợp lệ; nếu lỗi, batch được chạy lại một lần.

=== "2. Đối chiếu repo và lấy ngữ cảnh"
    `grep` kiểm tra các `fact` trên repo dự án (bỏ qua `global`).
    `inputs` nạp `INDEX`, danh sách rules/skills hiện có và lát cắt `90` ngày từ `curate/decisions.jsonl` (`decisions-note.txt`, `decisions-rule.txt`, `decisions-skill.txt`).

=== "3. Writer và Drafter chạy song song"
    `curate-writer` tạo hoặc cập nhật ghi chú vào `write/stage/` và ghi `write/manifest.json`.
    `curate-drafter` gom `lesson` thành nháp rule/skill trong `draft/`, kèm `drafts.json` và `decline_hint` (chỉ để hiển thị).

=== "4. Verify và xử lý lỗi"
    Driver kiểm tra claim ID, target scope, frontmatter và file nháp; đạt thì ghi `verify/summary.txt` và chuyển run sang `ready`.
    Nếu lỗi `preflight`, `context agent`, timeout hoặc sai định dạng sau retry, run chuyển `failed` và ghi `findings.jsonl`; chạy `curate status <run-id> --why` để xem nguyên nhân.

### 2. Khi chạy nền (`curate-bg`) không bắt đầu

Trước khi vào cổng `gate()`, `curate-bg` thoát mã `0` im lặng nếu thiếu thư mục bank (cần sửa `MEMORY_BANK`), đang ở trong tiến trình `BANK_BG`, hoặc đang chạy trong Orca worker (tránh tự gọi nền lặp lại).

Sau đó `gate()` kiểm tra tuần tự theo thứ tự: `off` -> `no-claude` -> `no-key` -> `running` -> `breaker` -> `unreviewed` -> chọn dự án (`cooldown` hoặc `below-threshold`) -> `no-router` -> `locked`.
Lý do đầu tiên khớp sẽ quyết định kết quả.

!!! warning "`curate-bg` không phải phép kiểm chỉ đọc"
    `curate-bg` có thể ghi hoặc xóa `bg-skip.json` ngay cả khi bị chặn; hãy dùng `curate runs`, `curate ready` hoặc `curate status` để kiểm tra.

??? info "Bảng tra lý do chặn của `gate()` (nhóm theo cách xử lý)"
    **Sửa cấu hình hoặc dịch vụ:**

    | Lý do | Nghĩa là | Cách xử lý |
    |---|---|---|
    | `off` | Chạy ngầm bị tắt | Chạy `node bin/bank.mjs curate-bg --on`. |
    | `no-claude` | Không có `claude` trong `PATH` | Cài CLI hoặc sửa `PATH`. |
    | `no-key` | Thiếu `NINEROUTER_KEY` hoặc `NINEROUTER_URL` | Đặt đủ hai biến môi trường. |
    | `no-router` | Không liên lạc được với `NINEROUTER_URL` | Kiểm tra URL và dịch vụ 9router. |

    **Giải quyết run đang có:**

    | Lý do | Nghĩa là | Cách xử lý |
    |---|---|---|
    | `running` | Run khác đang chạy; run `running` quá `RUN_FAILED_AFTER_MS` không cập nhật được đọc là `failed` | Xem `curate status <run-id>`; `curate runs` chỉ liệt kê run đã kết thúc. |
    | `locked` | Run nền khác giữ `bg.lock` | Chờ khóa được nhả; khóa quá `3` giờ có thể bị thu hồi. |
    | `breaker` | Hai run gần nhất liên tiếp lỗi hạ tầng (model, auth, budget hoặc router) | Sửa lỗi rồi chạy thủ công `curate drive` thành công một lần. |
    | `unreviewed` | Có run `ready` chưa duyệt, kể cả ở dự án khác | Dùng `/curate review` và hoàn tất commit. |

    **Chờ log hoặc chạy thủ công:**

    | Lý do | Nghĩa là | Cách xử lý |
    |---|---|---|
    | `below-threshold` | Chưa dự án nào có đủ `8` log settled chưa bị giữ | Chờ thêm log hoặc gọi `/curate` thủ công. |
    | `cooldown` | Dự án đủ log vừa lỗi chạy nền trong `6` giờ | Chờ hết cooldown hoặc dùng `curate drive --project <p>`. |

## Bản nháp thành note, rule, skill và lưu kho thế nào?

### 1. Bạn duyệt và `apply` quyết định

Run `ready` chờ vô thời hạn, không tự hết hạn.
`/curate` luôn trình bày Report block về ghi chú và các mục bị loại trước khi commit, kể cả khi `DRAFTS 0`.
`curate apply --run <run-id> --show` in `DRAFTS <n>`, các bản nháp đánh số theo nhóm tối đa `10` mục kèm diff, `quote:`, `src:`, `declined-before:` và `decline-hint:`.

| Quyết định / Tình huống | Điều xảy ra |
|---|---|
| `y` hoặc `--yes` | Ghi bản nháp rule/skill đã chọn vào bank; ghi chú writer được duyệt chuyển từ vùng nháp vào `knowledge/`. |
| `n` hoặc `--decline-reasons` | Không ghi bản nháp. Bạn có thể nêu lý do; nếu không, agent viết lý do có tiền tố `agent:`. Khi dùng CLI trực tiếp, bạn phải cung cấp lý do. `decline_hint` không thay thế lý do. Quyết định vào `curate/decisions.jsonl` để run sau tránh lặp. |
| `e` | Agent đề xuất bản sửa; xác nhận của bạn cũng là đồng ý ghi bản đó. Agent cập nhật file nháp và hiển thị lại trước khi ghi. Nếu từ chối bản sửa, file nháp không đổi và bạn chọn lại. |
| Phủ quyết ghi chú (`--veto-notes`) | Không đưa ghi chú vào bank; log nguồn của ghi chú ở lại `log/` cho lần sau. |
| File `from` của move bị sửa sau khi run bắt đầu | `apply` giữ `from` và in `from-kept`. |
| Ghi lỗi giữa chừng | Target đã ghi tính là applied; chạy lại `apply` hội tụ về cùng kết quả. |
| Target đổi sau `startCommit` | `apply` báo `dropped` hoặc `refused` với `target-changed`; nguồn ở lại `log/` để xử lý lại. |

`--show` là bước xem trước: lựa chọn số cũ bị từ chối nếu danh sách nháp đổi sau lần xem.
Ngay cả khi `DRAFTS 0`, vẫn bắt buộc chạy `apply --yes none` trước `commit`.

### 2. Archive proof và `commit`

`commit` áp dụng **archive proof**: từng cặp log và stub chỉ chuyển vào `work/<p>/log/archive/` khi mọi đầu ra bắt nguồn từ nó đã được giải quyết.

```mermaid
flowchart LR
    A["Cặp log và stub cùng session"] --> B{"Mọi đầu ra đã giải quyết?"}:::gate
    B -->|"Notes applied/skipped<br/>Drafts approved/declined/skipped<br/>Hoặc noise"| C["Chuyển nguyên byte vào archive/"]:::bank
    B -->|"Còn mục dropped, refused,<br/>vetoed, secret hoặc chưa duyệt"| D["Cả cặp ở lại log/"]:::fail

    classDef gate fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef bank fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef fail fill:#ffebee,stroke:#c62828,color:#b71c1c
```

!!! danger "Log không bao giờ bị xóa hay sửa nội dung khi lưu kho"
    Hệ thống chuyển file nguyên byte vào `work/<p>/log/archive/`, không ghi thêm frontmatter và không xóa log.

`commit` ghi `commit/body.txt`, chạy `bank check` (chỉ in lỗi dạng `warn:`, không chặn commit), rồi gọi `bank sync` để tạo một commit mang `run: <id>` và ghi `committed.txt`.
Run chuyển sang `reviewed`; các log chưa lưu thoát trạng thái `held`.
`commit` từ chối ngay nếu thiếu quyết định cho bản nháp hoặc thiếu `apply/apply.json`, thiếu `verify/summary.txt`, hoặc run đã có `committed.txt` (đã commit trước đó).
Nếu sync lỗi, `commit` trả lỗi; nếu đã commit tại chỗ nhưng push lỗi, dòng `<sha> not pushed: ...` phải được báo lại cho bạn.

=== "1. Xem trước với `--show`"
    Chạy `node bin/bank.mjs curate apply --run <run-id> --show` để đọc `DRAFTS <n>` và từng nhóm tối đa `10` bản nháp cùng ghi chú trong Report block.

=== "2. Áp dụng quyết định (`apply`)"
    Chạy `curate apply --run <run-id> --yes <danh-sách|none>` kèm `--decline-reasons` (bắt buộc khi có `n`) và `--veto-notes` nếu cần.
    Kết quả ghi vào `apply/shown.json`, `apply/apply.json`, `apply/dropped.json` hoặc `apply/refused.json`.

=== "3. Lưu kho và đồng bộ (`commit`)"
    Chạy `node bin/bank.mjs curate commit --run <run-id>`.
    Cặp log/stub đạt archive proof sang `archive/`, file còn vấn đề ở lại `log/`, cuối cùng `committed <sha>` và mọi dòng `warn:` được in ra.

## Đầu ra, nơi lưu và cách kiểm tra

### 1. File tạm trong run dir và dữ liệu trong bank

`bank:.cache/curate/<run>/` được bank bỏ qua khi commit, dùng để theo dõi và resume run.
Run `failed` và `reviewed` quá `curate.prune_days` (`30` ngày) được dọn khi cổng chạy nền mở; run `ready` không bị dọn theo tuổi.
Dùng chung cho mọi run có `bg.lock`, `bg.log`, `bg-skip.json` và `runs.jsonl` đặt trực tiếp trong `bank:.cache/curate/`.

??? info "Chi tiết các file trong run dir và vị trí lưu cuối trong bank"
    **Trong `bank:.cache/curate/<run>/`:**

    | Dữ liệu | Đường dẫn | Dùng để |
    |---|---|---|
    | Unit, noise và commit gốc | `units.json` | Giữ nguồn và kiểm target ở `apply`. |
    | Trạng thái `running`, `ready`, `failed`, `reviewed` | `status.json` | `gate()`, `curate status` và thông báo phiên. |
    | Batch log có đánh số dòng | `prep/batch-<k>.prompt.md` | Đầu vào extractor. |
    | Claim và lý do loại claim | `extract/`, `validate/` | Grep và các agent viết nháp. |
    | Kết quả đối chiếu và ngữ cảnh | `grep/`, `inputs/` | Writer và drafter. |
    | Ghi chú nháp và manifest | `write/stage/`, `write/manifest.json` | Verify và apply. |
    | Rule/skill nháp và chỉ mục | `draft/`, `draft/drafts.json` | Hiển thị, duyệt và apply. |
    | Kết quả duyệt và target bị chặn | `apply/` | Archive proof và audit. |
    | Kết quả kiểm, nội dung commit, mã commit | `verify/summary.txt`, `commit/body.txt`, `committed.txt` | Commit và trạng thái reviewed. |
    | Lần gọi role và lỗi | `roles.jsonl`, `findings.jsonl` | `curate status --why` và audit. |

    **Trong bank sau khi duyệt:**

    | Dữ liệu | Đường dẫn | Ai dùng |
    |---|---|---|
    | Ghi chú mới hoặc cập nhật | `knowledge/<scope>/<slug>.md` | Tìm kiếm và ngữ cảnh phiên. |
    | Rule được duyệt | `rules/<scope>/<slug>.md` | Hook nạp rule và drafter. |
    | Skill được duyệt | `skills/<scope>/<name>/SKILL.md` | Agent nạp skill và drafter. |
    | Lý do decline và các mục skip | `curate/decisions.jsonl` | Run sau đọc lát cắt quyết định, audit. |
    | Log/stub đã giải quyết | `work/<p>/log/archive/` | Hoạt động gần đây; `prep` bỏ qua. |
    | Commit của run | Lịch sử git bank | Đồng bộ, kiểm tra và audit. |

### 2. Lệnh kiểm tra và các nhánh khi chạy thủ công

Chạy các lệnh sau tại repo chứa `bin/bank.mjs`.
`curate runs`, `curate ready`, `curate status` và `apply --show` chỉ để xem; `curate prep`, `curate drive`, `curate-bg`, `apply --yes` và `commit` làm thay đổi trạng thái.

| Muốn biết | Lệnh | Đọc kết quả |
|---|---|---|
| Các run đã kết thúc | `node bin/bank.mjs curate runs` | Thời điểm, run ID, trạng thái, lỗi, chi phí và thời lượng; không liệt kê run đang chạy. |
| Run chờ duyệt | `node bin/bank.mjs curate ready` | Các run `ready` theo thứ tự cũ nhất; trống nghĩa là không có. |
| Run cụ thể hoặc lỗi | `node bin/bank.mjs curate status <run-id> --why` | Với run `failed`, in thêm bước lỗi, lần gọi role và đường dẫn log thô. |
| Nháp trước quyết định | `node bin/bank.mjs curate apply --run <run-id> --show` | `DRAFTS <n>` là số nháp cần duyệt, kèm nội dung xem trước. |
| Kết quả sau commit | Đầu ra của `curate commit` | Phân biệt `committed <sha>`, cảnh báo `warn:` và `<sha> not pushed: ...`. |

- **Các nhánh thủ công:** `/curate` nhận `run <id> ready|running|started` (run `ready` có sẵn được dùng lại, run `running` không khởi động lại). `/curate all` xử lý từng dự án một, mỗi run `ready` vẫn duyệt và commit riêng.
- **Chờ tiến trình:** `curate status <run-id> --wait` trả mã `0` (`ready`/`reviewed`), mã `2` (còn chạy), mã `1` (lỗi — xem `--why` rồi dừng, chỉ `drive --resume` khi bạn yêu cầu) và mã `3` (không đọc được run). Nếu `drive` báo `nothing to curate` hoặc `locked`, không có run mới.

??? info "Các chỉ số audit (`curate-*`) và nguồn đặc tả"
    | Mã `curate-*` | Câu hỏi được đo |
    |---|---|
    | `curate-failed-run-share` | Trong `30` run kết thúc gần nhất, tỷ lệ lỗi theo nguyên nhân và bước? |
    | `curate-success-share` | Mỗi tuần, tỷ lệ run có trạng thái mới nhất `ready`, `reviewed` hoặc `committed`? |
    | `curate-dropped-items-per-run` | Trung bình số mục `dropped` mỗi run trong tập `30` run đó? |
    | `curate-omissions-per-run` | Trung bình số finding `class: omission` của mỗi run trong tập đó (gồm cả trước retry)? |
    | `curate-fix-prs-per-month` | Mỗi tháng có bao nhiêu PR sửa mã curate? |
    | `curate-accept-share` | Theo lớp, phần được áp dụng trên tổng áp dụng, decline, veto và skip (chỉ `curate-run` v3)? |
    | `curate-accepted-items-per-run` | Trung vị và p90 mục được nhận theo `rule`, `skill`, `note`? |
    | `curate-duration-and-manual-share` | Thời gian trung vị và tỷ lệ run thủ công theo tuần? |
    | `curate-decline-reasons-by-layer` | Tỷ lệ decline/skip và lý do theo lớp? |
    | `curate-role-cost-and-timeouts` | Chi phí trung bình, tỷ lệ gọi role lỗi và thời gian trung vị theo role (timeout hiện thiếu phân lớp)? |
    | `curate-finding-share-by-kind` | Tỷ lệ finding theo `class` hoặc `severity`? |
    | `curate-written-invalidated-share` | Bao nhiêu mục đã viết bị vô hiệu hóa hoặc xóa sau đó? |
    | `curate-usd-per-kept-item` | Chi phí USD cho một mục được giữ? |
    | `curate-usd-burned` | Chi phí của run lỗi theo tuần? |

    `curate-review-seconds-per-draft` có trong đặc tả audit nhưng chưa có script đo riêng trong `bin/feature/audit/measure/`.

    **Nguồn:** `docs/map/curate.md:4-25`, `prompts/commands/curate/SKILL.md:20-60`, `bin/entity/log-list.mjs:48-84`, `config/defaults.json:75-90` và `118-129`, `bin/feature/curate/bg.mjs:22-54` và `101-147`, `bin/feature/curate/prep.mjs:40-144`, `bin/entity/run-state.mjs:38-68` và `93-118`, `bin/feature/curate/driver.mjs:90-168` và `267-289`, `bin/feature/curate/apply.mjs:57-150` và `282-448`, `bin/feature/curate/archive.mjs:89-188`, `bin/feature/curate/commit.mjs:16-158`, `docs/spec/audit/instruments.md:27-37`, `222-240`, `344-447`.

## Thuật ngữ

Run
:   Một lượt xử lý log của một dự án từ bước đóng gói batch đến khi duyệt và lưu kho.

Unit
:   Cặp gồm log phiên và stub cùng `session:` được ghép lại ở bước `prep`.

Settled
:   Trạng thái của log gắn với phiên đã kết thúc (có `closed:` hợp lệ, PID đã tắt, hoặc im lặng đủ `2` giờ khi không rõ PID).

Noise
:   Stub mồ côi đã đóng hoặc log rỗng không có nội dung trích xuất; bỏ qua các agent nhưng vẫn xét archive proof.

Claim
:   Một mệnh đề trích từ log bởi `curate-extractor`, gắn nhãn `fact` hoặc `lesson`.

Held
:   Trạng thái log đang nằm trong run `running` hoặc `ready` nên không bị run khác lấy trùng.

Archive proof
:   Điều kiện ở bước `commit`: chỉ chuyển nguyên byte cặp log/stub vào `work/<p>/log/archive/` khi mọi đầu ra bắt nguồn từ cặp đó đã được giải quyết.

Breaker
:   Cơ chế ngắt chạy nền khi `2` run liên tiếp gần nhất lỗi hạ tầng; cần sửa lỗi và chạy thủ công `curate drive` thành công một lần để mở lại.

Cooldown
:   Khoảng chờ `6` giờ sau một lỗi chạy nền trước khi `curate-bg` chọn lại dự án đó.
