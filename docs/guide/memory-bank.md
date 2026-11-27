# Memory Bank được tổ chức như thế nào

**Bank** (kho trí nhớ dùng chung) là một kho git riêng chứa các file Markdown (mặc định ở `~/bank`, ghi đè bằng biến môi trường `MEMORY_BANK`), dùng chung cho mọi dự án và mọi công cụ CLI mà không có cơ sở dữ liệu gốc.
Toàn bộ tệp trong bank chia thành **5 lớp (layer)** theo thư mục cấp một gồm `rules/`, `knowledge/`, `work/`, `skills/`, `guards/`, và phân theo **scope** (phạm vi áp dụng: một dự án `<project>` hoặc toàn cục `global`).
Phiên làm việc ghi nhận hoạt động vào `work/`, tra cứu kiến thức từ `knowledge/`, và không bao giờ tự chạy git trong bank (`bank sync` đảm nhận đồng bộ); bạn là người duyệt mọi thay đổi đi vào `rules/`, `skills/` và `guards/`.

## Sơ đồ cấu trúc 5 lớp

```mermaid
flowchart TD
    W["Work (work/)<br/>Log, stub, backlog, handoff"] -->|"Bài học và dữ kiện"| C["Curate và Duyệt"]
    C -->|"Quy tắc thường trực"| R["Rules (rules/)"]
    C -->|"Sự thật bền vững"| K["Knowledge (knowledge/)"]
    C -->|"Quy trình theo ngữ cảnh"| S["Skills (skills/)"]
    W -.->|"Nhân chứng và lệnh chủ"| G["Guards (guards/)"]
```

## Chi tiết từng lớp

### 1. Rules (`rules/`)

**Rule** (quy tắc thường trực) là bài học đã được kiểm chứng và nạp thẳng vào ngữ cảnh đầu mỗi phiên làm việc của scope tương ứng.

| Mục | Chi tiết |
|---|---|
| **Nó giữ gì** | Các quy tắc hành vi dạng mệnh lệnh có thể kiểm chứng, mỗi file một hành vi; tên file là **slug** (chữ thường nối bằng `-`) dạng cụm động từ |
| **Đường dẫn và tên file** | `rules/<scope>/<slug>.md` (`<scope>` là `global` hoặc tên thư mục checkout của `<project>`) |
| **Frontmatter bắt buộc** | `source:` (nhân chứng: lỗi đã ghi nhận, `user YYYY-MM-DD "<trích dẫn>"`, `file:line`, commit hoặc lệnh chủ; cấm dùng URL), `created:` (`YYYY-MM-DD`); tùy chọn `summary:` (≤ 80 ký tự); cấm `paths:` |
| **Ai ghi và khi nào** | Chỉ ghi khi bạn duyệt qua `/curate` hoặc đồng ý trực tiếp ("duyệt", "đồng ý", "vào rule") |
| **Ai đọc và khi nào** | `bank context rules` nạp toàn bộ nội dung đầu phiên (cắt nguyên file nếu vượt `10.000` ký tự và liệt kê đường dẫn phần còn lại để agent tự đọc); `curate-drafter` đọc để tránh trùng |
| **Phép thử để được vào layer** | Đạt đủ **4 điều kiện**: (1) trigger lặp lại nhưng tự ẩn khiến tra cứu skill không chạm tới được; (2) thay đổi hành động chứ không chỉ thay đổi niềm tin; (3) có kết quả kiểm chứng được kèm nhân chứng `source:`; (4) không thể hạ xuống thành skill |
| **Cách kiểm (`bank check`)** | Báo lỗi nếu thiếu frontmatter/`source:`/`created:`, dùng URL làm `source:`, có `paths:`, hoặc dính secret; cảnh báo khi tổng nội dung một scope vượt `10.000` ký tự (`context.rules_warn_chars`) |

---

### 2. Knowledge (`knowledge/`)

**Knowledge** lưu các sự thật bền vững về dự án, hệ thống bên ngoài hoặc sở thích người dùng.
Nội dung trong `knowledge/` luôn được coi là dữ liệu tham khảo, không bao giờ là mệnh lệnh thực thi.

| Mục | Chi tiết |
|---|---|
| **Nó giữ gì** | **Knowledge note** (ghi chú sự thật về một chủ thể duy nhất), **Overview note** (hồ sơ tổng quan dự án chỉ chứa `Purpose` và các **pointer** — con trỏ nơi mở tài liệu hoặc tên gọi khác), và đầu vào dựng **INDEX** (bảng mục lục 1 dòng mỗi note từ `summary:`) |
| **Đường dẫn và tên file** | `knowledge/<scope>/<slug>.md` cho ghi chú chủ thể; `knowledge/<project>/overview.md` (duy nhất một file mỗi dự án) |
| **Frontmatter bắt buộc** | `created:` và `summary:` (≤ 80 ký tự) cho mọi note; `source:` bắt buộc trên `overview.md` hoặc note không có `(source: ...)` theo từng dòng; `invalid_at:` (`YYYY-MM-DD`) khi đánh dấu hết hiệu lực (**invalidate**) |
| **Ai ghi và khi nào** | Phiên làm việc ghi ngay khi xác minh xong một sự thật đạt chuẩn hoặc khi tạo/sửa pointer; `curate-writer` đề xuất từ log (bạn có quyền phủ quyết); `/overview` viết lại `overview.md` |
| **Ai đọc và khi nào** | Đầu phiên nhận **INDEX** (`bank context index`, tối đa `120` dòng, gồm `global` + `<project>`, bỏ qua note có `invalid_at:`); trong phiên tra cứu qua `bank search` (chỉ mục kết hợp FTS và vector tại `.cache/bank.db`) hoặc `rg` |
| **Phép thử để được vào layer** | Đạt đủ **4 điều kiện của knowledge test**: (1) ngoài phạm vi tự thay đổi và ổn định (không phải ảnh chụp trạng thái tức thời); (2) kiểm chứng lại được qua `source:`; (3) mỗi note đúng một chủ thể với mệnh đề sự thật; (4) không dễ tìm lại ngay trong repo hiện tại (pointer được miễn điều kiện 4) |
| **Cách kiểm (`bank check`)** | Báo lỗi nếu thiếu frontmatter bắt buộc hoặc dính secret; cảnh báo nếu note (không phải overview, chưa invalidate) vượt `8.000` ký tự (`knowledge.note_warn_chars`), tham chiếu số dòng (`file:line`), đường dẫn không tồn tại, commit lạ hoặc `INDEX` vượt `120` dòng |

!!! note "Vô hiệu hóa (invalidate) thay vì xóa file"
    Khi một sự thật hoặc ghi chú trở nên sai lệch, hệ thống gắn `invalid_at: YYYY-MM-DD` (ở dòng sự thật hoặc ở frontmatter) và giữ nguyên file để bảo toàn lịch sử; mục bị vô hiệu hóa tự động biến mất khỏi `INDEX` và `bank search`.

---

### 3. Work (`work/`) và Bank docs (`docs/`)

**Work** là lớp trạng thái tạm theo từng dự án và từng phiên làm việc.
Mọi tệp trong `work/` đều mang tính tiêu hủy được sau khi xong việc (trừ log và stub chỉ được `curate` chuyển sang `log/archive/`, không ai tự xóa).

| Mục | Chi tiết |
|---|---|
| **Nó giữ gì** | Nhật ký phiên (`log`), phiếu tự động của hook (`stub`), sổ bàn giao (`CURRENT_HANDOFF.md`), danh sách đầu việc (`backlog` và `claim`), tài liệu nháp tạm (`work doc`), sổ hành động (`ledger`) |
| **Đường dẫn và tên file** | Dưới `work/<project>/` (chi tiết từng loại con ở bảng dưới); riêng **Bank docs** bền vững nằm ở `docs/<project>/` tại gốc bank |
| **Frontmatter bắt buộc** | Tùy loại con: `backlog item` bắt buộc `created:`, `kind:`, `status:`; `log` không bắt buộc frontmatter (hook thêm `closed:` khi đóng phiên); `stub` có frontmatter metadata do hook sinh |
| **Ai ghi và khi nào** | Agent ghi `log` khi xong một phần việc, có chỉnh sửa hoặc bàn giao; hook tự ghi `stub`; lệnh `bank backlog` ghi đầu việc và `claim`; `/handoff` cập nhật `CURRENT_HANDOFF.md` |
| **Ai đọc và khi nào** | `bank context works` nạp đầu việc đang gắn nhánh, số log chưa curate và cảnh báo đồng bộ vào đầu phiên; `bank recent` đọc lịch sử log/stub; `curate` đọc `log/` đã xong; `bank handoff list` đọc `CURRENT_HANDOFF.md` khi bạn yêu cầu |
| **Phép thử để được vào layer** | Bất kỳ trạng thái phiên, đầu việc mở, sự thật không qua knowledge test hoặc bài học chưa rõ quy luật nào; tài liệu chỉ cần trước khi PR gộp vào `main` |
| **Cách kiểm (`bank check`)** | Báo lỗi nếu dính secret; cảnh báo nếu `log` thiếu hoặc sai thứ tự 5 mục `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` (hoặc dùng tiêu đề Markdown `#`), hoặc nếu `work/<project>/docs/` có file rơi tự do hay thư mục không khớp mã backlog/phiên |

#### Các loại tệp con trong `work/` và `docs/`

| Loại tệp | Đường dẫn | Vai trò chính |
|---|---|---|
| **Log** | `work/<p>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md` | Nhật ký một phiên: 5 mục `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` và tùy chọn `Handoff:`; sau khi curate chuyển sang `log/archive/` |
| **Stub** | `work/<p>/log/<YYYY-MM-DD>-<HHMM>-stub-<id>.md` | Phiếu tóm tắt do hook tự tạo (trích đoạn lời người dùng, tín hiệu lỗi tool, đường dẫn transcript); đi cặp với log khi curate |
| **Handoff registry** | `work/<p>/CURRENT_HANDOFF.md` | Danh mục các log đang có mục `Handoff:` chưa đọc; chỉ `bank handoff add/remove` cập nhật, không nạp tự động đầu phiên |
| **Backlog item** | `work/<p>/backlog/<id>.md` (xong chuyển sang `backlog/done/`) | Một đầu việc mở có `kind` (`fix\|feat\|chore\|decision`), `status` (`triage\|todo\|ready\|running\|review\|blocked\|done`), `Intent:` và danh sách `Todo:` |
| **Claim (Item link)** | `work/<p>/backlog/<id>.claim` | Tệp 3 dòng (branch, `checkout:`, `linked:`) gắn một đầu việc với nhánh và worktree đang làm |
| **Work doc** | `work/<p>/docs/<item-id hoặc date-slug>/<date>-<slug>-<type>.<ext>` | Tài liệu tạm bỏ sau khi PR gộp (`<type>` là `plan\|draft\|eval\|audit`, không dùng cho `spec`/`adr`/`proposal`/`report`) |
| **Bank docs** | `docs/<p>/` (ở gốc bank, ngoài `work/`) | Tài liệu bền vững (`proposals/`, `reports/`, `spec/`, `adr/`, `research/`) dành riêng cho các repo không nhận PR tài liệu |

---

### 4. Skills (`skills/`)

**Learned skill** (kỹ năng học được) là quy trình từng bước dành cho một tình huống cụ thể có dấu hiệu nhận biết rõ ràng.

| Mục | Chi tiết |
|---|---|
| **Nó giữ gì** | Quy trình thao tác theo thứ tự chạy (trước / trong / sau) kèm dòng mô tả kích hoạt (`description`) để agent tự nạp đúng lúc |
| **Đường dẫn và tên file** | `skills/<scope>/<name>/SKILL.md` (`<name>` là cụm động từ mệnh lệnh, trùng với tên thư mục) |
| **Frontmatter bắt buộc** | `name:` (trùng tên thư mục), `description:` (một dòng trong ngoặc kép `"<cues>. Use to <outcome>."`, tối đa `250` ký tự, không chứa `"` hoặc `\`), `source:` (nhân chứng, cấm URL), `created:`; tùy chọn `match-command:` (regex lệnh shell để audit đo tỷ lệ bỏ sót) |
| **Ai ghi và khi nào** | Chỉ ghi khi bạn duyệt qua `/curate` hoặc yêu cầu trực tiếp ("lần sau khi X thì làm Y") |
| **Ai đọc và khi nào** | `skills-sync` tạo symlink cho `skills/global/*` vào `~/.claude/skills/` và `skills/<project>/*` vào `<checkout>/.claude/skills/` (git-excluded); `bank context skills` liệt kê danh sách project skill đầu phiên; agent tự nạp khi gặp dấu hiệu khớp `description` |
| **Phép thử để được vào layer** | Bài học gắn với một khoảnh khắc hoặc hành động cụ thể có thể nhận diện qua `description` (ngược với `rules/` là hành vi liên tục không có điểm dừng) |
| **Cách kiểm (`bank check`)** | Báo lỗi nếu thiếu `SKILL.md`, thiếu trường bắt buộc, `name` khác thư mục, `description` sai định dạng hoặc vượt `250` ký tự, `source` là URL, `match-command` sai regex, hoặc dính secret; cảnh báo khi trùng tên system/framework skill hoặc tổng `description` vượt ngân sách (`10.000` ký tự learned skills hoặc `8.000` ký tự ngân sách danh sách CLI) |

---

### 5. Guards (`guards/`)

**Guard** (chốt chặn cơ học) là kiểm tra tự động chạy theo sự kiện để giữ một hành vi đúng mà không phụ thuộc vào việc agent có nhớ hay không.

| Mục | Chi tiết |
|---|---|
| **Nó giữ gì** | Khai báo điều kiện kích hoạt (`GUARD.md`), thông điệp gửi tới agent khi kích hoạt, mã kiểm tra tùy chọn (`check.mjs`) và bộ kiểm thử mẫu (`fixtures/`) |
| **Đường dẫn và tên file** | `guards/<scope>/<id>/GUARD.md`, tùy chọn `check.mjs` và `fixtures/<name>.json` (`<id>` tối đa `60` ký tự, duy nhất trên toàn mọi scope) |
| **Frontmatter bắt buộc** | `id:`, `behaviour:`, `fact:`, `source:` (`user order` hoặc dòng `Lessons:`/`Failures:` kèm trích dẫn người dùng; cấm `CORRECTS`), `created:`, `event:` (`prompt-submit`, `before-tool`, `after-tool`, `pre-compact`, `subagent-start`), `effect:` (duy nhất một trong `block` hoặc `inject`), kèm ít nhất một khóa `match-*` hoặc file `check.mjs` |
| **Ai ghi và khi nào** | Chỉ tạo/sửa theo lệnh trực tiếp của bạn (hoặc khi bạn duyệt đề xuất); tác giả sửa mã nguồn rồi kiểm tra bằng `bank check` |
| **Ai đọc và khi nào** | Bộ điều phối `bank guard run` gọi qua hook của CLI ở từng sự kiện (lỗi kiểm tra luôn fail-open và ghi tín hiệu vào `.cache/guards/`); `bank guard list` và `bank guard show <id>` để tra cứu |
| **Phép thử để được vào layer** | Đạt đủ **3 điều kiện**: (1) phục vụ đúng một hành vi; (2) đọc chính dữ kiện của sự kiện hoặc trạng thái liên quan đến hành vi đó; (3) tác động (`block` hoặc `inject`) trước bước kế tiếp của agent, thuộc đúng 6 cặp `(event, effect)` hợp lệ |
| **Cách kiểm (`bank check`)** | Báo lỗi nếu thiếu trường bắt buộc, `source` không phải nhân chứng hợp lệ, cặp `(event, effect)` ngoài 6 ô hợp lệ, nội dung vượt `2.000` ký tự, trùng `id` giữa các scope, thiếu `match-*` lẫn `check.mjs`, dính secret, hoặc `fixtures/` lỗi (bắt buộc có ít nhất 1 mẫu `fire` và 1 mẫu `pass`); cảnh báo nếu không thấy bản ghi dispatcher trong các phiên gần đây hoặc còn khóa `cli:` cũ |

## Một bài học nên nằm ở layer nào

Khi một bài học (**lesson**) xuất hiện trong `log`, hệ thống định tuyến nó theo 4 câu hỏi ngắn:

```mermaid
flowchart LR
    L["Bài học mới trong log"] -->|"Sự thật ổn định, kiểm lại được"| K["Knowledge (knowledge/)"]
    L -->|"Có thời điểm hoặc lệnh cụ thể"| S["Skills (skills/)"]
    L -->|"Áp dụng liên tục, đủ 4 điều kiện"| R["Rules (rules/)"]
    L -->|"Chưa rõ quy luật hoặc của phiên"| W["Ở lại work/log/"]
```

Nếu một hành vi đã biết cách kiểm tra tự động bằng điều kiện khớp hoặc mã `check.mjs` và bạn ra lệnh chốt cứng, bài học đó được nâng thành **Guard** (`guards/`).

## Trong bank và ngoài bank

### (a) Nằm trong bank (`~/bank/`)

| Thành phần | Đường dẫn trong bank | Đồng bộ git? |
|---|---|---|
| 5 lớp bộ nhớ chính | `rules/`, `knowledge/`, `work/`, `skills/`, `guards/` | Có (`bank sync`) |
| Tài liệu bền vững cho repo không nhận docs PR | `docs/<project>/` | Có (`bank sync`) |
| Sổ quyết định từ chối/bỏ qua của curate | `curate/decisions.jsonl` | Có (`bank sync`) |
| Lịch sử ảnh chụp và kết quả chấm điểm audit | `audit/history.jsonl`, `audit/judge/` | Có (`bank sync`) |
| Bộ nhớ đệm cục bộ (chỉ mục SQLite `bank.db`, nháp curate, tín hiệu guard, trạng thái `role-map`) | `.cache/` | Không (tự `.gitignore`) |

### (b) Nằm ngoài bank

| Thành phần | Vị trí thực tế | Quan hệ với bank |
|---|---|---|
| **Repo docs** | `docs/` trong từng kho mã nguồn dự án | Nơi lưu tài liệu thuộc về chính repo; bank chỉ giữ con trỏ trong `overview.md` |
| **Transcript** | Bản ghi phiên gốc của Claude Code (JSONL), OpenCode (`opencode.db`), Antigravity (`transcript_full.jsonl`) | Không lưu trong bank; `stub` trong `work/<p>/log/` chỉ trỏ đường dẫn tới transcript |
| **System skills** | `~/.agents/skills/` | Bank không bao giờ tự chỉnh sửa; `bank check` cảnh báo nếu learned skill trùng tên |
| **Framework skills & commands** | `prompts/skills/` và `prompts/commands/` trong repo framework | Đi kèm mã nguồn framework, được `bank setup` symlink vào CLI |
| **Symlink kỹ năng cấp máy/repo** | `~/.claude/skills/` và `<checkout>/.claude/skills/` | Chỉ là liên kết trỏ về `bank/skills/` do `skills-sync` quản lý (git-excluded trong repo) |

## Đo và kiểm

### Các chỉ số đo lường về Memory Bank

| Mã chỉ số | Câu hỏi nó trả lời |
|---|---|
| `knowledge-notes-created-per-week` | Mỗi tuần có bao nhiêu ghi chú kiến thức mới được tạo theo từng scope? |
| `knowledge-notes-invalidated-per-week` | Mỗi tuần có bao nhiêu ghi chú kiến thức bị vô hiệu hóa (`invalid_at:`) theo từng scope? |
| `knowledge-summary-defects-share` | Tỷ lệ ghi chú còn hiệu lực bị thiếu `summary:` hoặc vượt quá `80` ký tự là bao nhiêu? |
| `knowledge-read-count` | Các ghi chú dưới `knowledge/` được đọc bao nhiêu lần mỗi tuần (chia theo CLI)? |
| `knowledge-notes-unread-90d` | Có bao nhiêu ghi chú còn hiệu lực không được đọc lần nào trong `13` tuần ISO gần nhất (`91` ngày)? |
| `bank-search-calls-per-session` | Trung bình mỗi phiên gọi `bank search` bao nhiêu lần? |
| `bank-search-zero-hit-share` | Tỷ lệ lệnh `bank search` trả về `# no matches` hoặc rỗng là bao nhiêu? |
| `recorded-mistakes` | Mỗi tháng có bao nhiêu dòng lỗi và bài học được ghi nhận trong `Failures:` và `Lessons:`? |
| `corrects-lines-per-month` | Mỗi tháng có bao nhiêu dòng `CORRECTS` báo ghi chú hoặc quy tắc bị sai/lỗi thời? |
| `skill-miss-share` | Tỷ lệ phiên chạy lệnh khớp `match-command` nhưng quên nạp skill tương ứng, và số skill chưa từng được nạp? |
| `guard-block-fires-per-session`, `guard-inject-fires-per-session` | Tần suất kích hoạt `block` và `inject` của từng guard trên mỗi phiên? |
| `guard-pass-fail-and-top-5` | Tỷ lệ kết quả pass/fail của guard và top 5 guard kích hoạt nhiều nhất mỗi tuần? |
| `session-start-chars`, `session-start-composition` | Tổng số ký tự nạp đầu phiên theo scope và phân bổ theo từng khối (`rules`, `works`, `index`, `skills`)? |
| `backlog-throughput-and-merge-time` | Số đầu việc `backlog:done`, `dispatch`, `merge` và trung vị thời gian từ dispatch tới merge mỗi tuần? |

### Các lệnh kiểm tra chỉ đọc đã chạy thực tế

1. **Kiểm tra toàn vẹn định dạng, ngân sách ngữ cảnh và fixture của bank**:
   ```sh
   node bin/bank.mjs check
   ```
   Kết quả quan sát thực tế (mã thoát `0`): in dòng tổng kết `bank check: 0 error, 44 warn`, gom cảnh báo theo nhóm (`[Guards]`, `[Log format]`, `[Context size]`, `[Skills]`, `[Settings]`, `[Other]`), và kết thúc bằng bảng `SIZE (chars)` cho `global` (`33937 / 45000`, `75%`) và `luna-bank-framework` (`44032 / 45000`, `98%`).
   Nếu có bất kỳ lỗi định dạng, fixture hỏng hoặc secret nào, lệnh in mục `ERROR` và thoát mã `1`.

2. **Tra cứu ghi chú kiến thức**:
   ```sh
   node bin/bank.mjs search "memory bank"
   ```
   Kết quả quan sát thực tế (mã thoát `0`): trả về top `5` ghi chú khớp nhất theo chế độ kết hợp `fts+sem` kèm điểm cosine và đoạn trích, mở đầu bằng `knowledge/bank/overview.md` (`cos=0.662`) và `knowledge/luna-bank-framework/memory-bank-decisions-2.md` (`cos=0.603`).

3. **Xem hoạt động và nhật ký phiên gần đây**:
   ```sh
   node bin/bank.mjs recent --days 3
   ```
   Kết quả quan sát thực tế (mã thoát `0`): liệt kê các phiên của dự án hiện tại trong `3` ngày gần nhất theo thứ tự mới nhất trước, gồm giờ mở/đóng, trạng thái `closed` hoặc `open <thời lượng>`, slug log và dòng `intent:` gắn mã backlog.

4. **Kiểm tra cấu trúc thư mục thực tế của bank (chỉ đọc)**:
   ```sh
   ls -1 ~/bank/rules ~/bank/knowledge ~/bank/work ~/bank/skills ~/bank/guards ~/bank/docs
   ```
   Kết quả quan sát thực tế (mã thoát `0`): hiển thị đủ 5 thư mục lớp cùng `docs/` ở gốc `~/bank/`, bên trong chia theo `global` và tên từng dự án (ví dụ `luna-bank-framework` trong `work/` chứa `backlog`, `CURRENT_HANDOFF.md`, `docs`, `ledger`, `log`, `RENAMES.md`).

## Nguồn

- Thuật ngữ, 5 lớp, loại tệp con và ranh giới trong/ngoài bank: `prompts/protocol/glossary.md:5-157`
- Giao thức đọc/ghi từng lớp và 4 điều kiện vào `rules/`: `prompts/protocol/protocol.md:3-79`
- Định dạng knowledge note, knowledge test, `overview.md` và `invalid_at:`: `prompts/protocol/knowledge.md:1-72`
- Quy chuẩn nội dung rule và skill, định dạng `description` và `match-command`: `prompts/protocol/rule-skill.md:1-40`
- Định dạng session log (5 mục chuẩn và `Handoff:`): `prompts/protocol/log.md:1-39`
- Định dạng backlog item, `.claim` và các lệnh backlog: `prompts/protocol/backlog.md:1-60`
- Khai báo `GUARD.md`, 6 ô `(event, effect)`, `check.mjs` và `fixtures/`: `prompts/protocol/guard.md:1-83`
- Bố cục lưu trữ bank và bảng tín hiệu bền vững / `.cache/`: `docs/map/data-layout.md:5-51`
- Đặc tả hành vi `bank context`, `bank check`, `bank ui` và bất biến: `docs/spec/memory/README.md:7-100`, `docs/spec/memory/README.md:245-315`
- Đặc tả kiểm định guard và dispatcher: `docs/spec/memory/guards.md:1-70`
- Khai báo lớp và kiểm tra lint thực tế trong mã nguồn: `bin/entity/layers.mjs:9-23`, `bin/entity/rule.mjs:16-23`, `bin/entity/note.mjs:65-79`, `bin/entity/skill.mjs:10-28`, `bin/entity/skill.mjs:45-116`, `bin/entity/guard-lint.mjs:8-94`
- Triển khai `bank check` và chạy fixture guard: `bin/feature/check.mjs:71-348`, `bin/feature/guard-check.mjs:95-125`
- Các ngưỡng cấu hình mặc định (`note_warn_chars`, `rules_warn_chars`, `skills_desc_warn_chars`, `warn_chars`, `index_max_lines`, `default_k_count`): `config/defaults.json:12-28`, `config/defaults.json:130-139`
- Định nghĩa và script các chỉ số đo lường audit về bank: `docs/spec/audit/instruments.md:154-220`, `docs/spec/audit/instruments.md:290-330`, `docs/spec/audit/instruments.md:447-490`, `bin/feature/audit/measure/skill-miss-share.mjs:1-54`, `bin/feature/audit/measure/guard-pass-fail-and-top-5.mjs:1-69`, `bin/feature/audit/measure/session-start-chars.mjs:1-8`, `bin/feature/audit/measure/session-start-composition.mjs:1-44`, `bin/feature/audit/measure/backlog-throughput-and-merge-time.mjs:1-71`
