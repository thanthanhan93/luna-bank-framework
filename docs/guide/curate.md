# Curate hoạt động như thế nào

Curate chuyển **log** (nhật ký ghi lại bài học, sự cố và dữ kiện sau mỗi phiên làm việc) thành ghi chú kiến thức (`knowledge/`), quy tắc (`rules/`) và kỹ năng (`skills/`) trong kho trí nhớ **bank**.
Quy trình tự động chạy nền (`curate-bg`) khi một dự án gom đủ `8` log đã xong, hoặc chạy thủ công qua lệnh `/curate` (mỗi lượt xử lý gọi là một **run**).
Mọi thay đổi chỉ nằm ở vùng nháp tạm cho đến khi bạn duyệt qua cổng **gate**, đồng ý/từ chối/phủ quyết từng mục và xác nhận lưu kho (**archive**).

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

**Settled** (đã xong) là trạng thái cho thấy phiên làm việc gắn với log đó đã kết thúc và không còn nội dung mới ghi thêm vào.
Hệ thống đánh giá theo **thứ tự ưu tiên 3 bước** (không phải 3 điều kiện ngang hàng):

1. **Dấu đóng phiên (`closed:`):** Nếu frontmatter có `closed:` và thời gian sửa file (`mtime`) không vượt quá mốc `closed` cộng `windows.log_closed_tolerance_ms` (`5` giây), log tính là đã xong ngay (với **stub** — phiếu tóm tắt phiên do hook tạo kèm, chỉ cần có `closed:` là tính đã xong).
2. **Trạng thái tiến trình (`PID`):** Nếu chưa đóng ở bước 1 nhưng log có `session:` trỏ tới file phiên của Claude (`~/.claude/sessions/<pid>.json`) hoặc OpenCode (`.cache/opencode-sessions/<pid>.json`), hệ thống kiểm tra tiến trình còn sống hay không. Tiến trình còn sống (`live`) giữ log ở trạng thái đang mở dù file im lặng quá `2` giờ; tiến trình đã tắt (`dead`) cho log xong ngay.
3. **Ngưỡng im lặng `2` giờ:** Chỉ khi không truy được PID (hoặc thiếu `session:`), hệ thống mới dùng ngưỡng `windows.session_idle_ms` (`2` giờ) tính từ lần sửa cuối để coi là đã xong.

```mermaid
flowchart LR
    S1["1. Dấu closed:<br/>Nếu hợp lệ → đã xong"] -->|"chưa đóng"| S2["2. Trạng thái PID<br/>PID tắt → đã xong<br/>PID sống → đang mở"]
    S2 -->|"không có PID"| S3["3. Im lặng ≥ 2 giờ<br/>Nếu đúng → đã xong"]
    S3 -->|"dưới 2 giờ"| S4(["Còn lại:<br/>Đang mở"])
```

!!! warning "Tiến trình còn sống giữ log ở trạng thái đang mở"
    Một phiên Claude hoặc OpenCode mở ngầm không hoạt động nhiều giờ vẫn giữ `PID` ở trạng thái `live`, nên log của phiên đó không bị gom vào curate cho tới khi phiên đóng hẳn.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Mỗi lần `curate-bg`, `curate prep`, `log-sweep` hoặc lệnh đếm log kiểm tra thư mục `work/<p>/log/` |
| **Ai làm** | Hook ghi `closed:` khi phiên đóng; lệnh `bank` chạy `sessionEnded()`, `readSessionPids()` và `logState()` |
| **Điều kiện chặn** | Thiếu `closed:` hợp lệ, hoặc PID vẫn còn sống (`live`), hoặc file mới sửa dưới `2` giờ khi không có PID |
| **Để lại gì** | File log giữ nguyên trong `work/<p>/log/`, đủ điều kiện vào danh sách `settledLogDates()` |
| **Measure phủ** | Chưa kiểm chứng (không có script `curate-*` riêng cho bước đánh dấu `settled`) |
| **Cách kiểm** | Hiện **chưa có lệnh CLI chỉ-đọc** đếm số log đã `settled` so với ngưỡng `8`; lưu ý `node bin/bank.mjs curate-bg` **không phải chỉ đọc** (cả khi bị chặn vẫn có thể ghi hoặc xoá `bg-skip.json`, còn nếu qua cổng sẽ giữ `bg.lock`, xoá `bg-skip.json` và chạy nền thật) |

---

### 2. Chọn log cho một lượt chạy (batch và threshold)

Ở bước chuẩn bị (`prep`), hệ thống ghép mỗi log với `stub` cùng `session:` thành một đơn vị (**unit**).
Nếu một `stub` mồ côi đã kết thúc phiên mà không có log đi kèm, hoặc một log đã xong nhưng trống ở các mục cần trích xuất, chúng được phân loại là **noise** (nhiễu) để đi thẳng tới bước lưu kho khi commit mà không tốn chi phí gọi AI.

- Khi chạy nền (`curate-bg`), cổng `gate()` chỉ kích hoạt khi có ít nhất một dự án đạt ngưỡng `curate.trigger_logs_count` (`8` log đã xong chưa bị giữ) và không đang nằm trong thời gian chờ lỗi (**cooldown** — `6` giờ sau một lượt chạy nền bị lỗi).
- `pick()` chọn dự án có log đã xong cũ nhất, rồi `prep --one-batch` đóng gói **một gói (`batch`) cũ nhất** trong giới hạn `curate.batch_budget_chars` (`40.000` ký tự); các log mới hơn ở lại cho lượt chạy sau.
- Các log đang nằm trong một run ở trạng thái `running` hoặc `ready` sẽ bị **giữ (`held`)** để lượt chạy khác không lấy trùng (nếu run chuyển sang `failed`, log được giải phóng).

```mermaid
flowchart LR
    F1["Thư mục log/<br/>(bỏ stub & held)"] -->|"chỉ lấy settled"| F2["Kiểm ngưỡng 8 log<br/>& cooldown 6 giờ"]
    F2 -->|"đủ điều kiện"| F3(["Chọn dự án cũ nhất<br/>đóng 1 batch ≤ 40.000 ký tự"])
    F2 -->|"< 8 log"| F4(["Dừng:<br/>below-threshold"])
    F2 -->|"đang cooldown"| F5(["Dừng:<br/>cooldown"])
```

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Đầu mỗi lượt chạy `curate-bg` hoặc khi gọi `node bin/bank.mjs curate prep` / `curate drive` |
| **Ai làm** | `curate-bg` gọi `gate()` và `pick()`; `prep` chạy `collectEntries()`, `classifyUnits()`, `packBatches()` và `writeRun()` |
| **Điều kiện chặn** | Dưới `8` log đã xong chưa bị giữ (`below-threshold`), đang trong `cooldown` `6` giờ, hoặc đã bị giữ bởi run `running`/`ready` |
| **Để lại gì** | Thư mục `bank:.cache/curate/<run>/` với `units.json` (`startCommit`, `units`, `noise`), `status.json` (`running`), và `prep/batch-<k>.prompt.md` |
| **Measure phủ** | `curate-duration-and-manual-share`, `curate-success-share` |
| **Cách kiểm** | `node bin/bank.mjs curate prep --project <p>` (chạy thử) hoặc `node bin/bank.mjs curate runs` |

---

### 3. Agent đọc log, tách thông tin và viết nháp

Quy trình xử lý chạy **theo thứ tự các bước, trong từng bước có phần chạy song song**, và toàn bộ đầu ra chỉ nằm trong vùng tạm (**staging** — thư mục cache của run, tách biệt hoàn toàn với dữ liệu chính thức của bank):

1. **Extract (song song nhóm 4):** `driver` gọi `curate-extractor` theo pool `curate.bg_parallel_count` (`4` batch cùng lúc) để tách từng dòng log thành các **claim** (mệnh đề đơn lẻ gắn nhãn `fact` hoặc `lesson`).
2. **Validate, Grep & Inputs:** `validate` kiểm tra số dòng và nhãn hợp lệ (batch lỗi được thử lại một lần theo pool `4`); `grep` đối chiếu `fact` với mã nguồn repo của scope (bỏ qua `global`); `inputs` gom danh mục `index.txt`, `rules.json`, `skills.txt` và lát cắt `90` ngày gần nhất của `curate/decisions.jsonl`.
3. **Write & Draft (chạy song song cùng lúc):** `curate-writer` và `curate-drafter` được gọi đồng thời qua `Promise.all`. `curate-writer` soạn ghi chú kiến thức vào vùng tạm `write/stage/` và khai báo `write/manifest.json`; `curate-drafter` soạn bản nháp cho `rules/` hoặc `skills/` vào `draft/` kèm `decline_hint` (gợi ý lý do từ chối chỉ để tham khảo).
4. **Repair & Verify:** `repair` và `verify` kiểm tra chéo mã claim, phạm vi target, frontmatter và đối chiếu chữ ký nháp; nếu lỗi, role tương ứng được gọi lại một lần trước khi chuyển run sang trạng thái `ready`.

```mermaid
flowchart TD
    H["Hook (kích hoạt)"] --> D["Driver (prep, validate, verify)"]
    D <-->|"gọi & kiểm tra"| A["3 Agent (extractor, writer, drafter)"]
    A --> S["Vùng nháp (.cache/curate)"]
    S --> G["Cổng duyệt (Owner gate)"]
    G -->|"apply & commit"| B["Bank & archive"]
```

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Ngay sau `prep` thành công (hoặc khi chạy `curate drive --resume <run>` với run đang `failed`) |
| **Ai làm** | `driver.mjs` điều phối 3 agent (`curate-extractor`, `curate-writer`, `curate-drafter`) qua `claude -p` cùng các bước CLI `validate`, `grep`, `inputs`, `repair`, `verify` |
| **Điều kiện chặn** | Lỗi hạ tầng `preflight` (thiếu `claude`, thiếu `9router`), `context agent` lỗi, timeout, hoặc `verify` thất bại sau khi thử lại |
| **Để lại gì** | `extract/batch-<k>.json`, `validate/*`, `grep/*`, `inputs/*`, `write/manifest.json`, `write/stage/*`, `draft/*`, `verify/summary.txt`, `roles.jsonl`, `findings.jsonl`, `status.json` (`ready` hoặc `failed`) |
| **Measure phủ** | `curate-failed-run-share`, `curate-role-cost-and-timeouts`, `curate-finding-share-by-kind`, `curate-omissions-per-run`, `curate-usd-burned` |
| **Cách kiểm** | `node bin/bank.mjs curate status <run-id> --why` hoặc `node bin/bank.mjs curate ready` |

---

### 4. Cổng duyệt của bạn (owner gate)

**Gate** (cổng kiểm tra/duyệt) là điểm chặn bắt buộc trước khi bất kỳ thay đổi nào được ghi vào bank chính thức.
Khi bạn mở `/curate` (hoặc `/curate review`), hệ thống hiển thị bảng tóm tắt các thay đổi (**Report block**) cho ghi chú kiến thức, rồi liệt kê từng bản nháp rule/skill theo nhóm tối đa `10` mục kèm diff, `quote:`, `src:`, `declined-before:` (nếu từng bị từ chối) và `decline-hint:`.

- **Approve (`y` / `--yes`):** Ghi rule/skill vào `rules/` hoặc `skills/` và đẩy ghi chú kiến thức từ vùng tạm `write/stage/` vào `knowledge/`.
- **Decline (`n` / `--decline-reasons`):** Không ghi bản nháp; bạn phải nhập lý do của chính mình (hệ thống không cho dùng `decline_hint` có sẵn). Lý do được lưu vào `curate/decisions.jsonl` để lần sau `curate-drafter` tránh lặp lại.
- **Edit (`e`):** Bạn đưa nội dung chỉnh sửa, trợ lý sửa file nháp trong run dir và hiển thị lại để bạn chọn `y`/`n`.
- **Veto (`--veto-notes`):** Phủ quyết một ghi chú kiến thức; file nháp bị xoá khỏi vùng tạm (hoặc khôi phục về `startCommit` nếu run không staged) và **log nguồn của ghi chú đó sẽ bị giữ lại ở `log/`** khi commit.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Khi bạn chạy `/curate`, `/curate review`, hoặc `bank curate apply --run <id>` trên một run đang `ready` |
| **Ai làm** | Bạn ra quyết định `y`/`n`/`e`/`veto`; `/curate` gọi `bank curate apply` để ghi nhận và xuất bản |
| **Điều kiện chặn** | Từ chối không kèm `--decline-reasons`, file đích đã bị sửa từ bên ngoài sau `startCommit` (`target-changed` -> `dropped`/`refused`), hoặc danh sách nháp thay đổi sau `--show` |
| **Để lại gì** | Các file được duyệt trong `knowledge/`, `rules/`, `skills/`; nhật ký `apply/apply.json` (có `shownAt`, `appliedAt`), `apply/dropped.json`, `apply/refused.json`, và `curate/decisions.jsonl` |
| **Measure phủ** | `curate-accept-share`, `curate-accepted-items-per-run`, `curate-decline-reasons-by-layer`, `curate-dropped-items-per-run` |
| **Cách kiểm** | `node bin/bank.mjs curate apply --run <run-id> --show` |

---

### 5. Lưu trữ log ở cuối quy trình (archive)

**Archive** là bước chuyển các log và `stub` đã xử lý xong từ `work/<p>/log/` vào `work/<p>/log/archive/`.
Lệnh `commit` gọi `archiveProof()` để kiểm tra từng file nguồn:

- Một log hoặc `stub` chỉ được chuyển sang `archive/` khi **mọi đầu ra bắt nguồn từ nó đều đã giải quyết xong** (ghi chú đã được áp dụng hoặc `skip`; bản nháp đã được `approve`, `decline` hoặc `skip`; hoặc file là `noise`).
- Cặp `log` và `stub` của cùng một phiên luôn đi cùng nhau (`holdUnitPairs`): nếu một bên còn đầu ra bị `dropped`, `refused`, `vetoed`, chứa secret bị giữ lại (`held`), hoặc chưa giải quyết, **cả hai đều ở lại `work/<p>/log/`**.
- File được chuyển bằng `linkNew` + `unlinkSync` để giữ nguyên từng byte, không ghi thêm frontmatter và không bao giờ bị xoá.
- Sau khi chuyển file, `commit` ghi `commit/body.txt`, chạy `bank sync` tạo một git commit duy nhất kèm `run: <id>`, và ghi `committed.txt` (chuyển trạng thái run sang `reviewed`, nên các file giữ lại ở `log/` thoát trạng thái `held` và quay về `Đã xong` cho lượt sau).

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Ngay sau khi bước `apply` hoàn tất và gọi `bank curate commit --run <id>` |
| **Ai làm** | `commit.mjs` gọi `archiveProof()`, `archiveSourceFiles()`, `checkData()`, và `syncBank()` |
| **Điều kiện chặn** | Thiếu `apply/apply.json`, còn bản nháp chưa quyết định (`undecided draft`), thiếu `verify/summary.txt`, run đã có `committed.txt`, hoặc `bank sync` lỗi |
| **Để lại gì** | Log đã giải quyết nằm trong `work/<p>/log/archive/`; log chưa giải quyết ở lại `work/<p>/log/`; `commit/body.txt`, `committed.txt` (run thành `reviewed`), và 1 git commit `curate: <project>: ...` |
| **Measure phủ** | `curate-written-invalidated-share`, `curate-usd-per-kept-item` |
| **Cách kiểm** | Kiểm tra dòng xác nhận `committed <sha>: curate: ...`, cảnh báo `warn:` từ `bank check`, và trạng thái thư mục `work/<p>/log/` |

## Khi curate không chạy

Trong `gate()`, hệ thống kiểm tra tuần tự theo thứ tự mã nguồn: `off` → `no-claude` → `no-key` → `running` → `breaker` → `unreviewed` → `pick` (`cooldown` / `below-threshold`) → `no-router` → `locked`. Dưới đây là các lý do được gom theo cách bạn xử lý để mở lại:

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
| `running` | Đang có một lượt chạy khác chưa xong | Chờ lượt chạy hiện tại hoàn tất hoặc kiểm tra `node bin/bank.mjs curate status <run-id>` (không dùng `curate runs` vì lệnh này chỉ liệt kê các lượt đã kết thúc) |
| `locked` | Tiến trình chạy ngầm khác đang giữ khóa `bg.lock` | Chờ tiến trình kia nhả khóa (khóa quá `3` giờ tự bị thu hồi) |
| `breaker` | Hai lượt chạy gần nhất liên tiếp lỗi hạ tầng (`infra`: model, auth, budget, router) | Sửa lỗi hạ tầng rồi chạy `node bin/bank.mjs curate drive` thành công một lần |
| `unreviewed` | Đang có ít nhất một lượt chạy `ready` chờ bạn duyệt (ở bất kỳ dự án nào) | Chạy `/curate review` để duyệt và `commit` lượt chạy đang chờ |

### Chưa đủ log

| Lý do | Ý nghĩa dễ hiểu | Cách mở lại |
|---|---|---|
| `below-threshold` | Chưa có dự án nào đủ `8` log đã xong chưa bị giữ | Tiếp tục làm việc; khi đủ ngưỡng lượt chạy sẽ tự kích hoạt |
| `cooldown` | Dự án đủ log vừa bị lỗi ở lượt chạy tự động trong vòng `6` giờ (`curate_failed_cooldown_ms`) | Chờ hết `6` giờ hoặc chạy thủ công `node bin/bank.mjs curate drive --project <p>` |

### Thoát im lặng (trước cổng `gate()`)

| Trường hợp | Ý nghĩa dễ hiểu | Cách xử lý |
|---|---|---|
| Không có thư mục bank | Thư mục `BANK` không tồn tại (thoát `0` im lặng) | Tạo hoặc khai báo đúng đường dẫn `MEMORY_BANK` |
| `BANK_BG` đang bật | Tiến trình hiện tại chính là tiến trình nền do curate sinh ra (thoát `0` im lặng) | Tự động bỏ qua để tránh đẻ nhánh vô tận |
| Đang là Orca worker | Phiên hiện tại là worker do Orca điều phối (thoát `0` im lặng) | Chỉ phiên chính mới gọi `curate-bg`, không cần làm gì |

## Bank thay đổi gì

### (a) Không gian làm việc tạm của một lượt chạy (dưới `bank:.cache/curate/`)

Tất cả các file dưới đây đều nằm trong thư mục tự động `.gitignore` của cache, không đi vào lịch sử git của bank.

| Nó là gì (dễ hiểu) | Nằm ở đâu | Ai đọc nó |
|---|---|---|
| Danh sách cặp log/stub, noise và `startCommit` | `bank:.cache/curate/<run>/units.json` | Các bước `prep`, `validate`, `verify`, `apply`, `commit` |
| Trạng thái chạy hiện tại (`running`, `ready`, `failed`, `reviewed`) | `bank:.cache/curate/<run>/status.json` | Driver, `gate()`, `curate status`, thông báo đầu phiên |
| Văn bản log đánh số dòng gửi cho extractor | `bank:.cache/curate/<run>/prep/batch-<k>.prompt.md` | Agent `curate-extractor` |
| Kết quả trích xuất thô và danh sách claim hợp lệ / bị loại | `bank:.cache/curate/<run>/extract/`, `validate/` | `validate`, `grep`, `inputs`, `curate-writer`, `curate-drafter` |
| Kết quả tìm kiếm đối chiếu mã nguồn và ngữ cảnh đầu vào | `bank:.cache/curate/<run>/grep/`, `inputs/` | `curate-writer`, `curate-drafter` |
| Bản khai báo note và các file knowledge note tạm (`staging`) | `bank:.cache/curate/<run>/write/manifest.json`, `write/stage/` | `repair`, `verify`, `apply` |
| Bản nháp rule, skill và danh sách `drafts.json` | `bank:.cache/curate/<run>/draft/` | `verify`, `apply` (hiển thị `--show` và ghi khi `--yes`) |
| Nhật ký duyệt, từ chối, phủ quyết và các mục bị rơi/từ chối | `bank:.cache/curate/<run>/apply/` | `commit`, `archiveProof()`, audit measures |
| Biên bản kiểm tra cuối, nội dung commit và mã commit đã lưu | `bank:.cache/curate/<run>/verify/summary.txt`, `commit/body.txt`, `committed.txt` | `commit`, `runState()` (`reviewed`) |
| Nhật ký từng lần gọi agent và các sự kiện lỗi/cảnh báo | `bank:.cache/curate/<run>/roles.jsonl`, `findings.jsonl` | `curate status --why`, bộ thu thập audit |
| Khóa chạy ngầm toàn cục, log nền, thông báo skip và sổ các lần kết thúc | `bank:.cache/curate/bg.lock`, `bg.log`, `bg-skip.json`, `runs.jsonl` | `curate-bg`, `gate()`, `context works`, audit measures |

### (b) Những gì thực sự đi vào bank sau khi bạn duyệt

| Nó là gì (dễ hiểu) | Nằm ở đâu | Ai đọc nó |
|---|---|---|
| Các ghi chú kiến thức mới hoặc được cập nhật | `knowledge/<scope>/<slug>.md` | Phiên làm việc (tìm kiếm/nạp ngữ cảnh), `curate-writer` |
| Các quy tắc mới hoặc được cập nhật sau khi bạn chọn `y` | `rules/<scope>/<slug>.md` | Hook nạp rule đầu phiên, `curate-drafter` |
| Các kỹ năng học được sau khi bạn chọn `y` | `skills/<scope>/<name>/SKILL.md` | Agent khi nạp skill, `curate-drafter`, `stub` |
| Lý do bạn từ chối bản nháp và các mục bị agent `skip` | `curate/decisions.jsonl` | `inputs` (cắt lát `90` ngày gần nhất cho writer/drafter), audit |
| Các file log và stub đã giải quyết xong toàn bộ đầu ra | `work/<p>/log/archive/` | `recentData()` (đánh dấu đã curate); `prep` và `check` bỏ qua |
| Một git commit duy nhất (`curate: <project>: ...`) chứa toàn bộ thay đổi | Lịch sử git của bank (qua `bank sync`) | `commit` (ghi `committed.txt`), audit (`curate-written-invalidated-share`) |

## Đo và kiểm

### Các chỉ số đo lường (`curate-*`)

| Mã chỉ số | Câu hỏi nó trả lời |
|---|---|
| `curate-failed-run-share` | Trong 30 lượt chạy gần nhất đã kết thúc, tỷ lệ lượt chạy thất bại là bao nhiêu (chia theo nguyên nhân và bước)? |
| `curate-success-share` | Theo từng tuần, tỷ lệ lượt chạy đi tới trạng thái `ready`, `reviewed` hoặc `committed` là bao nhiêu? |
| `curate-dropped-items-per-run` | Trung bình mỗi lượt chạy có bao nhiêu mục bị loại bỏ (`severity: dropped`)? |
| `curate-omissions-per-run` | Trung bình mỗi lượt chạy có bao nhiêu lỗi bỏ sót (`class: omission`) còn lại sau khi thử lại? |
| `curate-fix-prs-per-month` | Mỗi tháng phải mở bao nhiêu PR sửa lỗi cho chính mã nguồn curate? |
| `curate-accept-share` | Tỷ lệ bản nháp được bạn đồng ý trên tổng số bản nháp (đồng ý + từ chối + phủ quyết + skip) theo từng lớp là bao nhiêu? |
| `curate-accepted-items-per-run` | Trung vị và p90 số mục được chấp nhận mỗi lượt chạy là bao nhiêu (chia theo `rule`, `skill`, `note`)? |
| `curate-duration-and-manual-share` | Theo từng tuần, thời gian chạy trung vị và tỷ lệ lượt chạy kích hoạt thủ công là bao nhiêu? |
| `curate-decline-reasons-by-layer` | Tỷ lệ bản nháp bị từ chối/skip và phân bố lý do từ chối theo từng lớp (`rule`, `skill`, `note`) ra sao? |
| `curate-role-cost-and-timeouts` | Chi phí USD trung bình, tỷ lệ lỗi/timeout và thời gian chạy trung vị của từng role (`extractor`, `writer`, `drafter`) là bao nhiêu? |
| `curate-finding-share-by-kind` | Tỷ lệ các sự cố trong `findings.jsonl` phân theo loại lỗi hoặc mức độ nghiêm trọng là bao nhiêu? |
| `curate-written-invalidated-share` | Trong các mục curate đã viết vào bank, tỷ lệ bị vô hiệu hóa hoặc xoá về sau theo từng tháng là bao nhiêu? |
| `curate-usd-per-kept-item` | Trung bình tốn bao nhiêu USD cho mỗi mục thực sự được giữ lại trong bank? |
| `curate-usd-burned` | Theo từng tuần, tổng chi phí USD bị đốt cho các lượt chạy thất bại là bao nhiêu? |

!!! note "Ghi chú về chỉ số chưa triển khai"
    `curate-review-seconds-per-draft` được nhắc trong đặc tả audit nhưng hiện chưa có script đo riêng dưới `bin/feature/audit/measure/`.

### Cách kiểm tra hệ thống đang chạy đúng

1. **Kiểm tra trạng thái cổng chạy ngầm** (chạy trong worktree hiện tại, thoát `0` im lặng vì tiến trình đang là Orca worker):
   ```sh
   node bin/bank.mjs curate-bg
   ```
   Kết quả quan sát thực tế: thoát với mã `0` và không in gì ra stdout. (Khi chạy ở phiên thường mà bị chặn, lệnh in `bank: curate-bg: <reason>: <giải thích>` với mã thoát `1`, và **vẫn ghi đĩa**: ghi `bg-skip.json` với các lý do `off`, `no-claude`, `no-key`, `no-router`, `breaker`, hoặc xoá `bg-skip.json` với các lý do còn lại).

2. **Xem danh sách các lượt chạy gần đây**:
   ```sh
   node bin/bank.mjs curate runs
   ```
   Kết quả quan sát thực tế (trích 5 dòng cuối, mã thoát `0`):
   ```text
   2026-11-26T20:54:21.460Z 20261126-205420-morpheus-jobs ready - - $0.00 4s
   2026-11-26T20:55:23.259Z 20261126-205424-semantic-ids-sequential ready - - $0.25 62s
   2026-11-26T20:56:44.931Z 20261126-205525-text-search-categorisation ready - - $0.35 82s
   2026-11-26T20:58:00.543Z 20261126-205647-vector-search ready - - $0.30 76s
   2026-11-27T08:43:13.587Z 20261127-083551-luna-bank-framework ready - - $1.45 445s
   ```
   Đầu ra gồm: thời điểm cập nhật, `<run-id>`, trạng thái (`ready`/`running`/`failed`/`reviewed`), bước/lỗi (hoặc `- -`), chi phí và thời lượng.

3. **Xem các lượt chạy đang chờ bạn duyệt**:
   ```sh
   node bin/bank.mjs curate ready
   ```
   Kết quả quan sát thực tế: thoát với mã `0`, không in dòng nào trong ngữ cảnh lệnh hiện tại (khi có run khớp ngữ cảnh, lệnh in danh sách run `ready` theo thứ tự cũ nhất trước — *chưa kiểm chứng định dạng dòng in khi có run*).

4. **Các lệnh kiểm tra khác (chưa chạy trong phiên này — chưa kiểm chứng đầu ra thực tế)**:
   - `node bin/bank.mjs curate status <run-id> --why`: in trạng thái run; riêng khi run đang ở trạng thái `failed` mới in thêm bước lỗi, chuỗi lỗi, chi tiết từng lần gọi role, lỗi verify trong `findings.jsonl` và đường dẫn log thô.
   - `node bin/bank.mjs curate apply --run <run-id> --show`: xem trước `DRAFTS <n>`, bảng thay đổi và các bản nháp đánh số trước khi quyết định `y`/`n`/`e`.

## Nguồn

- Bản đồ luồng và file cache: `docs/map/curate.md:1-26`
- Tài liệu điều phối `/curate`: `prompts/commands/curate/SKILL.md:1-60`
- Cấu hình mặc định (ngưỡng `8` log, `2` giờ im lặng, `5` giây closed tolerance, `6` giờ cooldown, `40.000` ký tự batch, `4` worker song song): `config/defaults.json:75-90`, `config/defaults.json:118-129`
- Luật `settled` theo thứ tự ưu tiên (`sessionEnded()`, `readSessionPids()`, `logState()`, `settledLogDates()`): `bin/entity/log-list.mjs:21-83`
- Định dạng `stub` và kiểm tra `noise`: `bin/entity/stub.mjs:1-138`
- Cổng `gate()`, chọn dự án `pick()`, và các lối thoát im lặng trong `curateBg()`: `bin/feature/curate/bg.mjs:16-148`
- Gom batch và giữ log (`prep()`, `classifyUnits()`, `packBatches()`, `--one-batch`): `bin/feature/curate/prep.mjs:40-144`
- Điều phối song song (`pool()` 4 extractor, `Promise.all` cho writer và drafter, `runDriver()`): `bin/feature/curate/driver.mjs:37-44`, `bin/feature/curate/driver.mjs:90-151`, `bin/feature/curate/driver.mjs:267-289`
- Trạng thái run, `infraBreaker()`, `recentFailure()`, `pruneRuns()`: `bin/entity/run-state.mjs:9-139`
- Đường dẫn thư mục run và file tạm: `bin/entity/run.mjs:13-52`, `bin/entity/cache.mjs:5-14`
- Cơ chế duyệt, từ chối, phủ quyết (`apply()`, `applyVetoes()`, `logApply()`): `bin/feature/curate/apply.mjs:57-150`, `bin/feature/curate/apply.mjs:282-448`
- Chứng minh lưu trữ và di chuyển byte nguyên vẹn (`archiveProof()`, `archiveOne()`): `bin/feature/curate/archive.mjs:89-188`
- Đóng gói commit và đồng bộ (`commit()`, `skipDecisions()`, `commitMessage()`, `syncAndStamp()`): `bin/feature/curate/commit.mjs:16-158`
- Định nghĩa các chỉ số `curate-*`: `docs/spec/audit/instruments.md:27-37`, `docs/spec/audit/instruments.md:223`, `docs/spec/audit/instruments.md:236-240`, `docs/spec/audit/instruments.md:350-354`, `docs/spec/audit/instruments.md:433-434`
- Danh sách script chỉ số `curate-*`: `bin/feature/audit/measure/curate-*.mjs`
