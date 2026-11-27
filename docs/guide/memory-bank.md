# Memory Bank được tổ chức như thế nào

**Bank** (kho trí nhớ dùng chung) là một kho git riêng chứa các file Markdown (mặc định ở `~/bank`, ghi đè bằng biến môi trường `MEMORY_BANK`), dùng chung cho mọi dự án và mọi công cụ **CLI** (giao diện dòng lệnh như Claude Code, OpenCode, Antigravity) mà không có cơ sở dữ liệu gốc.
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
| **Nó giữ gì** | Các quy tắc hành vi dạng mệnh lệnh có thể kiểm chứng, mỗi file một hành vi; tên file là **slug** (tên định danh viết thường nối bằng dấu `-`) dạng cụm động từ |
| **Đường dẫn và tên file** | `rules/<scope>/<slug>.md` (`<scope>` là `global` hoặc tên thư mục checkout của `<project>`) |
| **Frontmatter bắt buộc** | **Frontmatter** (khối siêu dữ liệu YAML giữa hai dấu `---` ở đầu file) phải có `source:` (nhân chứng: lỗi đã ghi nhận, `user YYYY-MM-DD "<trích dẫn>"`, vị trí file, commit hoặc lệnh chủ; cấm dùng URL) và `created:` (`YYYY-MM-DD`); tùy chọn `summary:` (≤ 80 ký tự); cấm `paths:` |
| **Ai ghi và khi nào** | Chỉ ghi khi bạn duyệt qua `/curate` hoặc đồng ý trực tiếp ("duyệt", "đồng ý", "vào rule") |
| **Ai đọc và khi nào** | Trên Claude Code, `rules/global/` nạp thẳng qua `~/.claude/rules/bank` (do `bank setup` nối vào), còn `bank context rules` nạp rule của dự án (cắt nguyên file nếu vượt `10.000` ký tự và liệt kê đường dẫn phần còn lại để agent tự đọc); khi gọi kèm `--global` (như trên OpenCode), lệnh nạp cả rule toàn cục trước rule dự án và không áp giới hạn `10.000` ký tự; bước chuẩn bị của `curate` cũng đọc danh sách rule để tránh trùng |
| **Phép thử để được vào layer** | Đạt đủ **4 điều kiện**: (1) **trigger** (tín hiệu kích hoạt) lặp lại nhưng tự ẩn khiến tra cứu skill không chạm tới được; (2) thay đổi hành động chứ không chỉ thay đổi niềm tin; (3) có kết quả kiểm chứng được kèm nhân chứng `source:`; (4) không thể hạ xuống thành skill |
| **Cách kiểm (`bank check`)** | Báo lỗi nếu thiếu frontmatter/`source:`/`created:`, dùng URL làm `source:`, có `paths:`, hoặc dính **secret** (khóa API, mật khẩu, dữ liệu nhạy cảm); cảnh báo khi tổng nội dung một scope vượt ngưỡng `10.000` ký tự |

---

### 2. Knowledge (`knowledge/`)

**Knowledge** lưu các sự thật bền vững về dự án, hệ thống bên ngoài hoặc sở thích người dùng.
Nội dung trong `knowledge/` luôn được coi là dữ liệu tham khảo, không bao giờ là mệnh lệnh thực thi.

| Mục | Chi tiết |
|---|---|
| **Nó giữ gì** | **Knowledge note** (ghi chú sự thật về một chủ thể duy nhất), **Overview note** (hồ sơ tổng quan dự án chỉ chứa `Purpose` và các **pointer** — con trỏ nơi mở tài liệu hoặc tên gọi khác), và đầu vào dựng **INDEX** (bảng mục lục một dòng mỗi ghi chú từ `summary:`) |
| **Đường dẫn và tên file** | `knowledge/<scope>/<slug>.md` cho ghi chú chủ thể; `knowledge/<project>/overview.md` (duy nhất một file mỗi dự án) |
| **Frontmatter bắt buộc** | `created:` và `summary:` (≤ 80 ký tự) cho mọi note; `source:` bắt buộc trên `overview.md` hoặc note không có `(source: ...)` theo từng dòng; `invalid_at:` (`YYYY-MM-DD`) khi đánh dấu hết hiệu lực (**invalidate** — vô hiệu hóa mà không xóa file) |
| **Ai ghi và khi nào** | Phiên làm việc ghi ngay khi xác minh xong một sự thật đạt chuẩn hoặc khi tạo/sửa pointer; bước viết của `curate` đề xuất từ log (bạn có quyền phủ quyết); `/overview` viết lại `overview.md` |
| **Ai đọc và khi nào** | Đầu phiên nhận **INDEX** (`bank context index`, tối đa `120` dòng, gồm `global` + `<project>`, bỏ qua note có `invalid_at:`); trong phiên tra cứu qua `bank search` (kết hợp **FTS** — tìm kiếm toàn văn theo từ khóa — và **vector** — tìm kiếm theo ngữ nghĩa — tại `.cache/bank.db`) hoặc `rg` |
| **Phép thử để được vào layer** | Đạt đủ **4 điều kiện của knowledge test**: (1) ngoài phạm vi tự thay đổi và ổn định (không phải ảnh chụp trạng thái tức thời); (2) kiểm chứng lại được qua `source:`; (3) mỗi note đúng một chủ thể với mệnh đề sự thật; (4) không dễ tìm lại ngay trong repo hiện tại (pointer được miễn điều kiện 4) |
| **Cách kiểm (`bank check`)** | Báo lỗi (thoát mã `1`) nếu thiếu frontmatter bắt buộc, dính secret, hoặc `INDEX` vẫn vượt `120` dòng sau khi đã gộp gọn; cảnh báo nếu note (không phải overview, chưa invalidate) vượt ngưỡng `8.000` ký tự, tham chiếu kèm số dòng, đường dẫn không tồn tại, commit lạ hoặc `INDEX` vượt `120` dòng nên phải gộp xuống một dòng mỗi scope |

!!! note "Vô hiệu hóa (invalidate) thay vì xóa file"
    Khi một sự thật hoặc ghi chú trở nên sai lệch, hệ thống gắn `invalid_at: YYYY-MM-DD` (ở dòng sự thật hoặc ở frontmatter) và giữ nguyên file để bảo toàn lịch sử; mục bị vô hiệu hóa tự động biến mất khỏi `INDEX` và `bank search`.

---

### 3. Work (`work/`) và Bank docs (`docs/`)

**Work** là lớp trạng thái tạm theo từng dự án và từng phiên làm việc.
Mọi tệp trong `work/` đều mang tính tiêu hủy được sau khi xong việc (trừ log và stub chỉ được `curate` chuyển sang `log/archive/`, không ai tự xóa).

| Mục | Chi tiết |
|---|---|
| **Nó giữ gì** | Nhật ký phiên (`log`), phiếu tự động của **hook** (lệnh tự động chạy theo sự kiện CLI) gọi là `stub`, sổ bàn giao (`CURRENT_HANDOFF.md`), danh sách đầu việc (`backlog` và `claim`), tài liệu nháp tạm (`work doc`), sổ hành động (`ledger`) |
| **Đường dẫn và tên file** | Dưới `work/<project>/` (chi tiết từng loại con ở bảng dưới); riêng **Bank docs** bền vững nằm ở `docs/<project>/` tại gốc bank |
| **Frontmatter bắt buộc** | Tùy loại con: `backlog item` bắt buộc `created:`, `kind:`, `status:`; `log` không bắt buộc frontmatter (agent gọi `bank log-close` để gắn `closed:` khi bạn yêu cầu đóng phiên, và hook kết thúc phiên cũng tự gắn `closed:` cho log phiên đó vừa ghi cùng phiếu `stub`); `stub` có frontmatter siêu dữ liệu do hook sinh |
| **Ai ghi và khi nào** | Agent ghi `log` khi xong một phần việc, có chỉnh sửa hoặc bàn giao, và chạy `bank log-close` khi bạn bảo kết thúc phiên; hook tự ghi `stub`; lệnh `bank backlog` ghi đầu việc và `claim`; `/handoff` cập nhật `CURRENT_HANDOFF.md`; lệnh backlog, handoff, log-close và git hook ghi thêm dòng vào `ledger` |
| **Ai đọc và khi nào** | `bank context works` nạp đầu việc đang gắn nhánh, số log chưa curate và cảnh báo đồng bộ vào đầu phiên; `bank recent` đọc lịch sử log/stub; `curate` đọc `log/` đã xong; `bank handoff list` đọc `CURRENT_HANDOFF.md` khi bạn yêu cầu; `bank ledger` và bộ đo audit đọc `ledger` |
| **Phép thử để được vào layer** | Bất kỳ trạng thái phiên, đầu việc mở, sự thật không qua knowledge test hoặc bài học chưa rõ quy luật nào; tài liệu chỉ cần trước khi PR gộp vào `main` |
| **Cách kiểm (`bank check`)** | Báo lỗi nếu dính secret; cảnh báo nếu `log` thiếu hoặc sai thứ tự 5 mục `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` (hoặc dùng tiêu đề Markdown `#`), hoặc nếu `work/<project>/docs/` có file rơi tự do hay thư mục không khớp mã backlog/phiên |

#### Các loại tệp con trong `work/` và `docs/`

| Loại tệp | Đường dẫn | Vai trò chính |
|---|---|---|
| **Log** | `work/<p>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md` | Nhật ký một phiên: 5 mục `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` và tùy chọn `Handoff:`; sau khi curate chuyển sang `log/archive/` |
| **Stub** | `work/<p>/log/<YYYY-MM-DD>-<HHMM>-stub-<id>.md` | Phiếu tóm tắt do hook tự tạo (trích đoạn lời người dùng, tín hiệu lỗi tool, đường dẫn transcript); đi cặp với log khi curate |
| **Handoff registry** | `work/<p>/CURRENT_HANDOFF.md` | Danh mục các log đang có mục `Handoff:` chưa đọc; chỉ `bank handoff add/remove` cập nhật, không nạp tự động đầu phiên |
| **Backlog item** | `work/<p>/backlog/<id>.md` (xong chuyển sang `backlog/done/`) | Một đầu việc mở có `kind` (`fix\|feat\|chore\|decision`), `status` (`triage\|todo\|ready\|running\|review\|blocked\|done`), `Intent:` và danh sách `Todo:` |
| **Claim (Item link)** | `work/<p>/backlog/<id>.claim` | Tệp 3 dòng (branch, `checkout:`, `linked:`) gắn một đầu việc với nhánh và **worktree** (thư mục làm việc tách nhánh của cùng một kho git) |
| **Action ledger** | `work/<p>/ledger/<YYYY-MM>.jsonl` | Sổ nhật ký hành động chỉ ghi thêm theo tháng (commit, merge, backlog, handoff, log-close); `curate` không đọc hay lưu kho tệp này, dùng cho theo dõi và đo audit |
| **Work doc** | `work/<p>/docs/<item-id hoặc date-slug>/<date>-<slug>-<type>.<ext>` | Tài liệu tạm bỏ sau khi PR gộp (`<type>` là `plan\|draft\|eval\|audit`, không dùng cho `spec`/`adr`/`proposal`/`report`) |
| **Bank docs** | `docs/<p>/` (ở gốc bank, ngoài `work/`) | Tài liệu bền vững (`proposals/`, `reports/`, `spec/`, `adr/`, `research/`) dành riêng cho các repo không nhận PR tài liệu |

---

### 4. Skills (`skills/`)

**Learned skill** (kỹ năng học được) là quy trình từng bước dành cho một tình huống cụ thể có dấu hiệu nhận biết rõ ràng.

| Mục | Chi tiết |
|---|---|
| **Nó giữ gì** | Quy trình thao tác theo thứ tự chạy (trước / trong / sau) kèm dòng mô tả kích hoạt (`description`) để agent tự nạp đúng lúc |
| **Đường dẫn và tên file** | `skills/<scope>/<name>/SKILL.md` (`<name>` là cụm động từ mệnh lệnh, trùng với tên thư mục) |
| **Frontmatter bắt buộc** | `name:` (trùng tên thư mục), `description:` (một dòng trong ngoặc kép `"<cues>. Use to <outcome>."`, tối đa `250` ký tự, không chứa `"` hoặc `\`), `source:` (nhân chứng, cấm URL), `created:`; tùy chọn `match-command:` (**regex** — biểu thức chính quy khớp lệnh shell để audit đo tỷ lệ bỏ sót) |
| **Ai ghi và khi nào** | Chỉ ghi khi bạn duyệt qua `/curate` hoặc yêu cầu trực tiếp ("lần sau khi X thì làm Y") |
| **Ai đọc và khi nào** | Lệnh `bank skills-sync` (chạy tự động mỗi đầu phiên qua hook trên Claude Code và phiên chính trên OpenCode, cũng có thể chạy thủ công) tạo **symlink** (liên kết tượng trưng trỏ về thư mục gốc) cho `skills/global/*` vào `~/.claude/skills/` và `skills/<project>/*` vào `<checkout>/.claude/skills/` ở chế độ **git-excluded** (loại khỏi theo dõi git cục bộ để không làm bẩn repo); `bank context skills` liệt kê danh sách project skill đầu phiên; agent tự nạp khi gặp dấu hiệu khớp `description` |
| **Phép thử để được vào layer** | Bài học gắn với một khoảnh khắc hoặc hành động cụ thể có thể nhận diện qua `description` (ngược với `rules/` là hành vi liên tục không có điểm dừng) |
| **Cách kiểm (`bank check`)** | Báo lỗi nếu thiếu `SKILL.md`, thiếu trường bắt buộc, `name` khác thư mục, `description` sai định dạng hoặc vượt `250` ký tự, `source` là URL, `match-command` sai regex, hoặc dính secret; cảnh báo khi trùng tên system/framework skill hoặc tổng `description` vượt ngân sách (`10.000` ký tự cho learned skills hoặc `8.000` ký tự ngân sách danh sách CLI) |

---

### 5. Guards (`guards/`)

**Guard** (chốt chặn cơ học) là kiểm tra tự động chạy theo sự kiện để giữ một hành vi đúng mà không phụ thuộc vào việc agent có nhớ hay không.

| Mục | Chi tiết |
|---|---|
| **Nó giữ gì** | Khai báo điều kiện kích hoạt (`GUARD.md`), thông điệp gửi tới agent khi kích hoạt, tệp mã kiểm tra tùy chọn và bộ **fixture** (dữ liệu kiểm thử mẫu định sẵn đầu vào và kết quả mong đợi) dưới `fixtures/` |
| **Đường dẫn và tên file** | `guards/<scope>/<id>/GUARD.md`, tùy chọn tệp mã kiểm tra và `fixtures/<name>.json` (`<id>` tối đa `60` ký tự, duy nhất trên toàn mọi scope) |
| **Frontmatter bắt buộc** | `id:`, `behaviour:`, `fact:`, `source:` (`user order` hoặc dòng `Lessons:`/`Failures:` kèm trích dẫn người dùng; cấm dòng **CORRECTS** — dòng ghi trong `Facts:` của log khi phát hiện ghi chú hoặc quy tắc bị sai/lỗi thời), `created:`, `event:` (`prompt-submit`, `before-tool`, `after-tool`, `pre-compact`, `subagent-start`), `effect:` (duy nhất một trong `block` hoặc `inject`), kèm ít nhất một khóa `match-*` hoặc tệp mã kiểm tra |
| **Ai ghi và khi nào** | Chỉ tạo/sửa theo lệnh trực tiếp của bạn (hoặc khi bạn duyệt đề xuất); tác giả sửa mã nguồn rồi kiểm tra bằng `bank check` |
| **Ai đọc và khi nào** | **Dispatcher** (bộ điều phối `bank guard run` nhận sự kiện từ hook CLI và gọi các guard phù hợp); mọi lỗi khi kiểm tra đều chạy **fail-open** (cho thao tác đi tiếp thay vì chặn nhầm phiên làm việc) và ghi tín hiệu vào `.cache/guards/`; `bank guard list` và `bank guard show <id>` để tra cứu |
| **Phép thử để được vào layer** | Đạt đủ **3 điều kiện**: (1) phục vụ đúng một hành vi; (2) đọc chính dữ kiện của sự kiện hoặc trạng thái liên quan đến hành vi đó; (3) tác động (`block` hoặc `inject`) trước bước kế tiếp của agent, thuộc đúng 6 cặp `(event, effect)` hợp lệ |
| **Cách kiểm (`bank check`)** | Báo lỗi nếu thiếu trường bắt buộc, `source` không phải nhân chứng hợp lệ, cặp `(event, effect)` ngoài 6 ô hợp lệ, nội dung vượt `2.000` ký tự, trùng `id` giữa các scope, thiếu cả khóa `match-*` lẫn tệp mã kiểm tra, dính secret, hoặc `fixtures/` lỗi (bắt buộc có ít nhất 1 mẫu `fire` và 1 mẫu `pass`); cảnh báo nếu khai báo guard chặn `pre-compact` (`effect: block`, chưa được định tuyến trên OpenCode và Antigravity), không thấy bản ghi dispatcher trong các phiên gần đây, hoặc còn khóa `cli:` cũ |

## Một bài học nên nằm ở layer nào

Khi một bài học (**lesson**) xuất hiện trong `log`, hệ thống định tuyến nó theo 4 câu hỏi ngắn:

```mermaid
flowchart LR
    L["Bài học mới trong log"] -->|"Sự thật ổn định, kiểm lại được"| K["Knowledge (knowledge/)"]
    L -->|"Có thời điểm hoặc lệnh cụ thể"| S["Skills (skills/)"]
    L -->|"Áp dụng liên tục, đủ 4 điều kiện"| R["Rules (rules/)"]
    L -->|"Chưa rõ quy luật hoặc của phiên"| W["Ở lại work/log/"]
```

Nếu một hành vi đã biết cách kiểm tra tự động bằng điều kiện khớp hoặc tệp mã kiểm tra và bạn ra lệnh chốt cứng, bài học đó được nâng thành **Guard** (`guards/`).

## Trong bank và ngoài bank

### (a) Nằm trong bank (`~/bank/`)

| Thành phần | Đường dẫn trong bank | Đồng bộ git? |
|---|---|---|
| 5 lớp bộ nhớ chính | `rules/`, `knowledge/`, `work/`, `skills/`, `guards/` | Có (`bank sync`) |
| Tài liệu bền vững cho repo không nhận docs PR | `docs/<project>/` | Có (`bank sync`) |
| Sổ quyết định từ chối/bỏ qua của curate | `curate/decisions.jsonl` | Có (`bank sync`) |
| Lịch sử ảnh chụp và kết quả chấm điểm audit | `audit/history.jsonl`, `audit/judge/` | Có (`bank sync`) |
| Bộ nhớ đệm cục bộ (chỉ mục SQLite `bank.db`, nháp curate, tín hiệu guard, trạng thái **role-map** — bảng ánh xạ phiên làm việc với vai trò chính hoặc worker) | `.cache/` | Không (tự `.gitignore`) |

### (b) Nằm ngoài bank

| Thành phần | Vị trí thực tế | Quan hệ với bank |
|---|---|---|
| **Repo docs** | `docs/` trong từng kho mã nguồn dự án | Nơi lưu tài liệu thuộc về chính repo; bank chỉ giữ con trỏ trong `overview.md` |
| **Transcript** | Bản ghi phiên gốc của Claude Code (JSONL), OpenCode (`opencode.db`), Antigravity (`transcript_full.jsonl`) | Không lưu trong bank; `stub` trong `work/<p>/log/` chỉ trỏ đường dẫn tới transcript |
| **System skills** | `~/.agents/skills/` | Bank không bao giờ tự chỉnh sửa; `bank check` cảnh báo nếu learned skill trùng tên |
| **Framework skills & commands** | `prompts/skills/` và `prompts/commands/` trong repo framework | Đi kèm mã nguồn framework, được `bank setup` tạo symlink vào `~/.claude/skills/` và `~/.gemini/config/skills/` |
| **Symlink kỹ năng và rule cấp máy/repo** | `~/.claude/rules/bank`, `~/.claude/skills/`, `<checkout>/.claude/skills/` | Liên kết trỏ về `bank/rules/global` và `bank/skills/` do `bank setup` và `bank skills-sync` quản lý (`<checkout>/.claude/skills/` được git-excluded) |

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

Các lệnh dưới đây dùng lệnh `bank` đã được `bank setup` cài vào `~/.local/bin/bank`.

1. **Xem giá trị các chỉ số audit của bank**:
   ```sh
   bank audit report --id session-start-chars --offline
   ```
   (Bỏ `--id` để chạy toàn bộ các chỉ số.)
   Dạng đầu ra chuẩn (mã thoát `0`): gom theo tên nhóm mục tiêu (ví dụ `bank-memory / Lean context`), dưới đó mỗi dòng có dạng `<mã-chỉ-số>.<scope>  <kỳ>  <giá-trị>  n=<số-mẫu>  <đơn-vị>` (kèm `missing: ...` nếu thiếu nguồn dữ liệu).

2. **Kiểm tra toàn vẹn định dạng, ngân sách ngữ cảnh và fixture của bank**:
   ```sh
   bank check
   ```
   Dạng đầu ra chuẩn (mã thoát `0` khi không có lỗi): dòng đầu in `bank check: ok` hoặc `bank check: <n> error, <m> warn`, tiếp theo là các cảnh báo gom nhóm (`[Guards]`, `[Log format]`, `[Context size]`, `[Skills]`, `[Settings]`, `[Other]`), và cuối cùng là bảng `SIZE (chars)` liệt kê dung lượng từng khối (`rules`, `index`, `lines`, `skills`, `session / limit`) cho `global` và dự án hiện tại.
   Nếu có bất kỳ lỗi định dạng, fixture hỏng hoặc secret nào, lệnh in mục `ERROR` và thoát mã `1`.

3. **Tra cứu ghi chú kiến thức**:
   ```sh
   bank search "memory bank"
   ```
   Dạng đầu ra chuẩn (mã thoát `0`): khi không gọi được mô hình nhúng (embedding), đầu ra có thêm một dòng trạng thái mở đầu `# mode: fts-only (...)`; bên dưới là danh sách ghi chú khớp nhất (mặc định `5` kết quả, hoặc `# no matches` nếu không có).
   Mỗi kết quả gồm 2 dòng: dòng đầu có 4 cột phân tách bằng tab là đường dẫn `knowledge/<scope>/<slug>.md`, kênh khớp (`fts+sem`, `fts` hoặc `sem`), điểm khớp (`cos=...` cho kết quả có `sem`/`fts+sem` — độ tương đồng ngữ nghĩa **cosine** từ `0` đến `1`, hoặc `bm25=...` cho kết quả thuần `fts` — điểm xếp hạng từ khóa **BM25**), và câu tóm tắt ở cột thứ 4 (không có nhãn `summary:`); dòng thứ hai là đoạn trích bắt đầu bằng `> `.

4. **Xem hoạt động và nhật ký phiên gần đây**:
   ```sh
   bank recent --days 3
   ```
   Dạng đầu ra chuẩn (mã thoát `0`): nhóm theo từng dự án và sắp xếp phiên mới nhất trước, mỗi dòng hiển thị giờ mở → giờ đóng (hoặc `open <thời lượng>`), trạng thái `closed`/`open`, slug log và dòng `intent:` gắn mã backlog nếu có.

5. **Kiểm tra cấu trúc thư mục thực tế của bank (chỉ đọc)**:
   ```sh
   ls -1 ~/bank/rules ~/bank/knowledge ~/bank/work ~/bank/skills ~/bank/guards ~/bank/docs
   ls -1 ~/bank/work/<project>
   ```
   Dạng đầu ra chuẩn (mã thoát `0`): lệnh đầu liệt kê 5 thư mục lớp cùng `docs/` ở gốc `~/bank/`, bên trong chia theo `global` và tên từng dự án; lệnh thứ hai liệt kê các mục bên trong một dự án cụ thể (ví dụ `backlog`, `CURRENT_HANDOFF.md`, `docs`, `ledger`, `log`, `RENAMES.md`).

## Nguồn

- Thuật ngữ, 5 lớp, loại tệp con và ranh giới trong/ngoài bank: `prompts/protocol/glossary.md:5-157`
- Giao thức đọc/ghi từng lớp, 4 điều kiện vào `rules/` và lệnh đóng log: `prompts/protocol/protocol.md:3-79`
- Định dạng knowledge note, knowledge test, `overview.md` và `invalid_at:`: `prompts/protocol/knowledge.md:1-72`
- Quy chuẩn nội dung rule và skill, định dạng `description` và `match-command`: `prompts/protocol/rule-skill.md:1-40`
- Định dạng session log (5 mục chuẩn và `Handoff:`): `prompts/protocol/log.md:1-39`
- Định dạng backlog item, `.claim` và các lệnh backlog: `prompts/protocol/backlog.md:1-60`
- Khai báo `GUARD.md`, 6 ô `(event, effect)`, `check.mjs` và `fixtures/`: `prompts/protocol/guard.md:1-83`
- Bố cục lưu trữ bank và bảng tín hiệu bền vững / `.cache/`: `docs/map/data-layout.md:5-51`
- Đặc tả hành vi `bank context`, `bank check`, `bank ui` và bất biến: `docs/spec/memory/README.md:7-100`, `docs/spec/memory/README.md:245-315`
- Đặc tả kiểm định guard và dispatcher: `docs/spec/memory/guards.md:1-70`
- Khai báo lớp, cặp guard chưa định tuyến (`UNROUTED`) và kiểm tra lint thực tế: `bin/entity/layers.mjs:9-23`, `bin/entity/rule.mjs:16-23`, `bin/entity/note.mjs:65-79`, `bin/entity/skill.mjs:10-28`, `bin/entity/skill.mjs:45-116`, `bin/entity/guard.mjs:9-23`, `bin/entity/guard-lint.mjs:8-94`
- Nạp ngữ cảnh đầu phiên (`bank context`, `--global` không giới hạn `10.000` ký tự, ghi chú `~/.claude/rules/bank`): `bin/feature/context.mjs:120-239`
- Tìm kiếm kết hợp (`bank search`: `fts+sem`/`fts`/`sem`, `# mode: fts-only`, `cos=`/`bm25=`, cột tóm tắt thứ 4): `bin/feature/search.mjs:200-275`
- Đồng bộ symlink skill đầu phiên (`bank skills-sync`): `hooks/hooks.json:44-49`, `adapters/opencode/bank.js:203-205`
- Đóng log (`bank log-close`) và gắn `closed:` khi `SessionEnd` (`bank log-stub`): `bin/feature/log-close.mjs:1-17`, `bin/feature/log-stub.mjs:22-261`
- Chuẩn bị đầu vào cho curate (`rules`, `index`, `decisions`, `skills`): `bin/feature/curate/inputs.mjs:1-48`
- Thiết lập symlink framework skills, `~/.claude/rules/bank` và `~/.local/bin/bank`: `bin/feature/setup.mjs:131-149`, `bin/feature/setup.mjs:225-249`
- Triển khai `bank check` (bao gồm lỗi `INDEX` vượt `120` dòng sau khi gộp) và chạy fixture guard: `bin/feature/check.mjs:71-348`, `bin/feature/guard-check.mjs:95-125`
- Lệnh xem báo cáo chỉ số audit (`bank audit report`): `bin/cmd/audit.mjs:1-10`, `bin/feature/audit/report.mjs:1-48`
- Các ngưỡng cấu hình mặc định (`note_warn_chars`, `rules_warn_chars`, `skills_desc_warn_chars`, `warn_chars`, `index_max_lines`, `default_k_count`): `config/defaults.json:12-28`, `config/defaults.json:130-139`
- Định nghĩa, bộ thu thập và script các chỉ số đo lường audit về bank: `docs/spec/audit/instruments.md:154-220`, `docs/spec/audit/instruments.md:290-330`, `docs/spec/audit/instruments.md:447-490`, `bin/feature/audit-bank-scan.mjs:9-14`, `bin/feature/audit/collect/bank-use.mjs:6-24`, `bin/feature/audit/measure/bank-search-zero-hit-share.mjs:7-14`, `bin/feature/audit/measure/skill-miss-share.mjs:1-54`, `bin/feature/audit/measure/guard-pass-fail-and-top-5.mjs:1-69`, `bin/feature/audit/measure/session-start-chars.mjs:1-8`, `bin/feature/audit/measure/session-start-composition.mjs:1-44`, `bin/feature/audit/measure/backlog-throughput-and-merge-time.mjs:1-71`
