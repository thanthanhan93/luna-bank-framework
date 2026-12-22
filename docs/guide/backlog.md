# Backlog và Kanban hoạt động như thế nào?

!!! abstract "Tóm tắt trong 10 giây"
    **Backlog** theo dõi các công việc vượt quá một phiên hoặc có PR chưa merge ngay; mỗi mục là một file Markdown trong bank đi qua các làn từ tạo mới tới hoàn tất.
    **Status mover** (bot hoặc coordinator, hoặc phiên giữ liên kết nhánh) là bên duy nhất đổi làn bằng `backlog status`; giao diện **Kanban** trong `bank ui` hiển thị các mục đó thành thẻ theo cột.
    Nguồn chính thức: `prompts/protocol/backlog.md`, `prompts/protocol/kanban.md`, `bin/entity/backlog.mjs`, `bin/feature/work/backlog.mjs`, `bin/feature/work/backlog-sync.mjs`.

## Các thành phần chính

<div class="grid cards" markdown>

-   :material-file-document-edit-outline:{ .lg } **Cấu trúc mục (`<id>.md`)**

    ---

    Mỗi mục nằm tại `bank:work/<p>/backlog/<id>.md` với frontmatter (`kind`, `status`, `assignee`, `waits-on`, `dispatch`), `Intent:`, danh sách `Todo:`, `## Notes` và `## Comments`.
    `Parent:`, `Measure:`, `Cause:` và `catchable:` bổ sung ngữ cảnh hoặc điều kiện đóng tùy loại mục.

-   :material-view-column-outline:{ .lg } **Bảy làn công việc**

    ---

    Làn đầu vào gồm `triage`, `todo`, `ready`; làn thực thi và chờ gồm `running`, `review`, `blocked`; làn kết thúc là `done`.
    Ba làn đầu do hệ thống tự suy ra từ `Intent:` và `waits-on:`, còn các làn sau do mover hoặc cơ chế đóng mục chuyển.

-   :material-source-branch:{ .lg } **Claim, PR và đóng mục**

    ---

    File `<id>.claim` gắn mục với một nhánh git và checkout để theo dõi worktree và PR landing.
    Khi PR landing đã merge, `bank backlog sync` chuyển mục vào `done/`; các trường hợp khác dùng `bank backlog done` để đóng tay.

-   :material-account-switch-outline:{ .lg } **Status mover & Kanban**

    ---

    Chỉ **status mover** (bot, coordinator, hoặc phiên đang giữ `.claim`) mới đổi làn qua `backlog status`; các phiên khác ghi tiến độ qua `backlog comment`.
    Tab **Kanban** (`#kanban`) trong `bank ui` dựng thẻ theo 7 cột và gọi cùng luật kiểm tra trạng thái của CLI.

</div>

## Một mục đi qua các làn thế nào?

```mermaid
flowchart TD
    input["Tạo mục<br/>triage · todo · ready"]:::input --> work["Nhận việc<br/>running"]:::work
    work --> review["Mở PR<br/>review"]:::review
    work -. "Gặp trở ngại" .-> blocked["Bị chặn bởi trở ngại<br/>blocked"]:::blocked
    review -. "Gặp trở ngại" .-> blocked
    blocked -. "Tiếp tục" .-> work
    review --> done["Hoàn tất<br/>done"]:::done
```

Đây là luồng thường gặp, không phải giới hạn mọi lần đổi làn.
Mục có thể đóng thủ công trước `review`; mục hết chờ có thể trở lại làn thích hợp, không nhất thiết là `running`.
**Status mover** là bot hoặc coordinator đang điều phối mục đó, hoặc, khi không có bot hay coordinator, phiên đang giữ liên kết nhánh của mục.
Chỉ mover đổi làn bằng `backlog status`; các phiên khác ghi tiến độ bằng `backlog comment`.

### Khi nào tạo mục, và mục vào làn nào?

Tạo bằng `bank backlog add "<tiêu đề>" --kind <loại>` khi đích công việc vượt quá phiên hiện tại hoặc để lại PR chưa merge ngay.
Công việc hoàn thành trong phiên mà không để lại PR chờ merge không cần tạo mục.
`kind` là một trong bốn giá trị: `fix` (sửa hành vi sai), `feat` (thêm hành vi), `chore` (không đổi hành vi, gồm tài liệu và tái cấu trúc), hoặc `decision` (kết thúc bằng một quyết định được ghi lại).

```mermaid
flowchart LR
    intent{"Có Intent?"}:::decision -->|"Không"| triage["triage"]:::input
    intent -->|"Có"| wait{"Còn điều kiện chờ?"}:::decision
    wait -->|"Có"| todo["todo"]:::input
    wait -->|"Không"| ready["ready"]:::input
```

- **`triage`.** Chưa có `Intent:` nêu lý do và đích hoàn thành.
- **`todo`.** Có `Intent:` nhưng `waits-on:` còn trỏ tới một mục chưa đóng hoặc một điều kiện chờ bằng chữ.
- **`ready`.** Có `Intent:` và không chờ; nếu mục được trỏ tới trong `waits-on:` đã đóng thì cũng đủ điều kiện vào đây.

`add` tự chọn làn này và không cần `assignee:` để vào `ready`.
Trước khi giao việc, sửa `--intent` hoặc `--waits-on` bằng `backlog status <id>` không kèm làn cũng tính lại làn.
`Parent:` gắn mục con với mục cha khi một mục tiêu quá lớn được chia thành nhiều mục, mỗi mục một PR; mục cha chỉ đóng khi mọi mục con đã xong.
Mục chỉ cần chạy sau mục khác dùng `waits-on:`; mục chỉ chung chủ đề không dùng `Parent:` (luật: `prompts/protocol/backlog.md` Parent).
Khi thêm mục con, `add --parent <id>` tự gán màu chưa dùng cho mục cha nếu chưa có màu; màu đã gán không đổi.
Khi bảng màu hết chỗ, lệnh từ chối tạo mục con.
Tag là nhãn chủ đề do người dùng yêu cầu thêm bằng `bank backlog tag add <id> <tag>` và xóa bằng `bank backlog tag rm <id> <tag>`; tag dùng chữ thường, số và dấu gạch nối.
`Measure:` chỉ mã chỉ số audit liên quan.
Mục `fix` cần ghi `Cause:` (điểm đầu tiên hệ thống sai) và `catchable: yes|no` (quy trình có nên bắt được lỗi) trước khi đóng.

### Ai nhận việc và ghi tiến độ?

Khi một bot hoặc coordinator khởi động ticket, nó chạy một lệnh duy nhất `bank backlog start <id> --assignee <agent>` từ repo của ticket: lệnh tự `git fetch`, tạo `.worktrees/<id>` trên nhánh `<id>` từ `origin/<default-branch>`, claim, giao agent và chuyển `running`, rồi in đường dẫn worktree tuyệt đối; `claim`, `assign`, `status` vẫn là các lệnh riêng cho handoff, đổi agent và bảng Kanban.

1. Status mover gắn mục với nhánh bằng `bank backlog claim <id>` từ worktree của nhánh đó.
   Bot hoặc coordinator ở ngoài worktree có thể truyền cả `--branch <b> --checkout <dir>`.
2. Mover chạy `bank backlog assign <id> <agent>`, rồi `bank backlog status <id> running` trước khi worker bắt đầu.
   Khi Orca worker sở hữu việc, thêm `--dispatch <ctx_id>` vào lệnh `status`.
3. Trong lúc làm, cập nhật `bank backlog todo <id> --add "<bước>"`, `--replace <n> "<bước>"` hoặc `--done <n,...>`.
   Trước mỗi `--done`, chạy `bank backlog show <id>` và đánh dấu các chỉ số đã xong trong một lệnh vì các dòng Todo còn mở được đánh số lại sau mỗi lần cập nhật.
   Dùng `bank backlog comment <id> "<tiến độ>"` để lưu kết quả và trao đổi giữa các phiên.

??? info "Chi tiết file `.claim` và ranh giới claim"
    `claim` không kèm cờ từ chối checkout chính và detached HEAD.
    Liên kết nhánh `<id>.claim` lưu tên nhánh ở dòng 1, `checkout: <git common dir>` ở dòng 2 và thời điểm gắn link `linked:` ở dòng 3.
    Link giữ chỗ cho nhánh, còn `assignee:` ghi agent làm việc; hai thông tin này không thay thế nhau.

### PR mở, chờ bạn, và hoàn tất ra sao?

Trước khi mở PR, đánh dấu xong những bước Todo đã hoàn thành trên nhánh.
`Todo:` chỉ giữ bước làm trước merge; việc cần chạy sau merge là một mục riêng được tạo trước khi mở PR.
Sau khi PR mở hoặc được cập nhật, mover chuyển sang `review` bằng `bank backlog status <id> review`.
Khi đối chiếu trạng thái, bot hoặc coordinator cũng chuyển mục `running` có PR mở sang `review`, hoặc `ready` đã có link và người nhận sang `running`.

Nếu một trở ngại chặn mục không thể hoàn tất (CI hỏng ở upstream, thiếu dữ liệu), mover chuyển mục sang `blocked` và nêu trở ngại bằng `bank backlog status <id> blocked --comment "<trở ngại>"`.
Việc chờ bạn nằm ngoài `blocked`: PR cần bạn duyệt merge ở `review`; kế hoạch cần bạn duyệt hoặc phương án cần bạn chọn nằm ở `todo` với `waits-on: owner`.
Một mục chờ mục khác hoặc một điều kiện cũng nằm ở `todo` với `waits-on:`.
Khi bạn đã trả lời, mover cập nhật làn theo công việc còn lại.

Có hai đường đóng mục:

1. **PR merge.** `bank backlog sync` kiểm tra PR có nhánh nguồn là nhánh trong `.claim` và nhánh đích là nhánh mặc định của repo (landing PR).
   Nếu không còn landing PR mở và có landing PR merge sau `linked:`, sync chuyển mục vào `done/`, xóa link và ghi bằng chứng merge.
   Hook đầu phiên gọi `backlog sync --bg`; bạn cũng có thể gọi `bank backlog sync` trực tiếp.
2. **Đóng tay.** Dùng `bank backlog done <id> [--evidence <path>]` cho quyết định không cần PR, mục cha hoàn tất, PR xếp chồng hoặc merge ngoài GitHub.
   Trước khi đóng tay, `git fetch`, xác nhận commit nằm trên nhánh mặc định của `origin` và đối chiếu các file hoặc giá trị của mục với bản ở nhánh đó.
   Nếu thay đổi mới nằm trên nhánh chưa merge, giữ mục mở.

Cả hai đường đều chuyển file vào `backlog/done/<id>-<YYYY-MM-DD>.md`, đặt `status: done`, xóa `.claim` và để lại dòng `Done:`.
Sync còn quét các mục `todo` chờ một mã mục đã đóng, xóa `waits-on:` và đưa chúng sang `ready`; điều kiện chờ bằng chữ không được tự mở khóa.

!!! warning "Cảnh báo khi đóng mục `kind: fix`"
    Mục `kind: fix` thiếu `Cause:` hoặc `catchable: yes|no` khi đóng sẽ in cảnh báo `warn:`, nhưng vẫn được đóng.

!!! danger "Không tự sửa file mục hoặc đưa bước merge vào Todo"
    Todo không bao giờ chứa bước merge hoặc `backlog done`; nếu một dòng mở còn đuôi như vậy sau khi bước trên nhánh xong, bỏ đuôi bằng `--replace` trước khi đánh dấu xong.
    Mọi thao tác tạo, đổi tên, chuyển hoặc xóa file mục và `.claim` phải đi qua lệnh `backlog` thay vì sửa tay; `## Notes` là nơi duy nhất ghi trực tiếp ngữ cảnh của mục.

## Ví dụ: một mục từ khi tạo tới khi merge PR

=== "1. Tạo mục (`add`)"

    Tạo mục mới có `Intent:` và không chờ mục nào nên hệ thống tự xếp vào làn `ready`:

    ```sh
    node bin/bank.mjs backlog add "Fix search timeout" \
      --kind fix \
      --intent "Prevent search hang when ollama is slow"
    ```

=== "2. Claim & chạy (`running`)"

    Từ worktree của nhánh làm việc, mover gắn `.claim`, giao agent, rồi chuyển sang `running`:

    ```sh
    node bin/bank.mjs backlog claim fix-search-timeout
    node bin/bank.mjs backlog assign fix-search-timeout codex
    node bin/bank.mjs backlog status fix-search-timeout running --dispatch ctx_123
    ```

=== "3. Cập nhật Todo"

    Thêm bước cần kiểm, rồi xem số thứ tự hiện tại trước khi đánh dấu hoàn thành:

    ```sh
    node bin/bank.mjs backlog todo fix-search-timeout --add "Tests: timeout fallback passes"
    node bin/bank.mjs backlog show fix-search-timeout
    node bin/bank.mjs backlog todo fix-search-timeout --done 1
    ```

=== "4. Mở PR (`review`)"

    Sau khi mở PR lên nhánh mặc định và cập nhật `Cause:` / `catchable:`, mover chuyển mục sang `review`:

    ```sh
    node bin/bank.mjs backlog status fix-search-timeout review \
      --cause "bin/feature/bank/search.mjs:180" \
      --catchable yes
    ```

=== "5. Merge & đóng (`sync`)"

    Khi PR landing đã merge, chạy `sync` (hoặc chờ hook đầu phiên) để chuyển file vào `done/`, xóa `.claim` và mở khóa các mục `todo` đang chờ mục này:

    ```sh
    node bin/bank.mjs backlog sync
    ```

## Khi nào bạn cần can thiệp?

- **Mục chờ bạn.** PR ở `review` cần bạn duyệt merge; mục `todo` có `waits-on: owner` cần bạn duyệt kế hoạch hoặc chọn phương án. Quyết định rồi để mover chuyển làn.
- **Mục `blocked`.** Đọc trở ngại trong bình luận cuối của `backlog list`; mục chỉ tiếp tục khi trở ngại được gỡ.
  Kéo thẻ sang `blocked` trong UI tự ghi bình luận chung, không thay cho mô tả trở ngại cụ thể trong mục.
- **`waits-on:` là điều kiện bằng chữ.** Sau khi điều kiện được đáp ứng, mover sửa mục; sync chỉ tự mở khóa khi giá trị là mã mục đã đóng.
- **`[drift: ...]`.** Trạng thái ghi trong mục không khớp với link, worktree hoặc kết quả PR đã lưu.
  Tra bảng dưới đây và đừng coi cờ là bằng chứng PR đã merge.
- **`[idle <n>d]`.** Mục lâu không có thay đổi, không phải một làn mới.
  Mốc tính từ lần mới nhất giữa `touched:`, bình luận và `created:`; ngưỡng mặc định là 7 ngày (amber), 14 ngày (orange), 30 ngày (red), và mục `done` không có nhãn này.
- **`Cleanup`.** Cuối `backlog list` nhắc link idle có thể cần `release`, mục cha đã có mọi mục con `done`, và Todo còn mở ở mục vừa đóng.
  Xem nội dung trước khi dọn; mục cha không tự đóng chỉ vì các mục con đã xong.

### Cờ drift nói gì?

| Cờ | Điều kiện | Hướng xử lý |
|---|---|---|
| `no worktree` | `running` nhưng không có link | Gắn nhánh bằng `claim`, hoặc đổi làn |
| `worktree missing` | Có link, checkout còn, không còn worktree hay PR tương ứng | Tạo lại worktree, `release` nếu bỏ nhánh, hoặc đóng nếu đã xong |
| `checkout missing` | Git common dir trong link không còn | `release --force` khi nhánh giữ link đã mất; gắn lại từ checkout đúng |
| `closed PR` | PR landing đã đóng mà chưa merge | Mở lại hoặc thay PR; nếu bỏ nhánh, `release` và đổi làn |
| `PR into <base>, not default` | Worktree mất, PR chỉ nhắm nhánh không mặc định | Đưa PR vào nhánh mặc định hoặc đóng tay sau khi merge |
| `landing PR merged before link time` | PR merge trước lúc link được tạo | Không coi PR cũ là bằng chứng; dùng nhánh mới hoặc xử lý link |
| `in worktree` | Mục `triage`/`todo`/`ready` đã có worktree | Chuyển `running` nếu đang làm, hoặc `release` |
| `open PR` | Mục đầu vào đã có landing PR mở | Chuyển `review` |
| `not in done/` | File mục còn mở nhưng `status: done` | Dùng `backlog done` để chuyển file |
| `done` | File đã trong `done/` nhưng status khác `done` | Sửa metadata của mục đã đóng |

??? info "`gh as of <age>`, lỗi khi sync và mã thoát khi thiếu bank"
    `gh as of <age>` không phải drift: lần sync gần nhất không đọc được GitHub, nên cache PR cũ vẫn được hiển thị và mục không tự đóng; kiểm tra `gh auth status` hoặc mạng rồi chạy `bank backlog sync`.
    Sync không dừng vì một mục lỗi: stderr nêu id mục đó, lệnh thoát `0` và các mục khác tiếp tục; nếu ghi cache lỗi thì cache cũ được giữ; link kiểu legacy hoặc checkout mất thì sync không gọi `gh`.
    Khi thiếu bank, `backlog sync --bg` thoát `0` im lặng, còn các lệnh backlog khác thoát `2`.

## Đọc và dùng bảng Kanban

Mở `node bin/bank.mjs ui`, chọn tab **Kanban** (`#kanban`).
Bảng có bảy cột `triage`, `todo`, `ready`, `running`, `review`, `blocked`, `done`.
`triage`, `done` và cột trống ban đầu thu thành thanh dọc (rail); bấm rail để mở, bấm **✕** ở đầu cột để thu.
Cột `done` chỉ hiện mục hoàn tất trong 14 ngày gần nhất cho tới khi bạn bấm **show all … done**.

### Một thẻ cho biết gì?

```text
↳ <mục cha>                       chỉ có khi có Parent:
<Tên mục>                         bấm để đọc toàn bộ mục
<Tóm tắt>
[dự án] [kind] [PR n] [@assignee] [waits-on: ...] [drift: ...]
⛔ <lý do chặn>                   chỉ có khi blocked có Todo (blocked: ...)
<ngày> [idle nd] [↩ n]           số file khác dẫn tới mục
```

Chip trạng thái có thể ghi thêm chi tiết PR hoặc tình trạng nhánh.
`gh as of <age>` báo dữ liệu GitHub cũ; `idle` cho biết thời gian không cập nhật, không phải hạn chót.
Ngày trên thẻ là ngày tạo hoặc ngày sửa, tùy lựa chọn sắp xếp.
Thẻ `done` không kéo được.

- **Bấm thẻ hoặc nhấn `Enter`/`Space`.** Mở nội dung mục; đóng trang chi tiết để trở lại Kanban.
- **Kéo thẻ sang cột khác.** UI gọi cùng quy tắc `backlog status` của CLI; chỉ chuyển thẻ sau khi máy chủ chấp nhận.
  Không kéo vào `done`; dùng `backlog done` hoặc chờ sync sau merge.
  Nếu chuyển `todo` mà chưa có `waits-on:`, UI điền điều kiện chữ `owner moved it to todo in bank ui`.
  Nếu chuyển `blocked`, UI ghi `moved to blocked in bank ui`; cần ghi rõ trở ngại trong mục.
  Khi luật từ chối, UI báo lỗi và giữ thẻ ở cột cũ.
- **Bộ lọc đầu bảng.** Chọn dự án, chuyển **Swimlane | Columns**, chọn swimlane theo **Parent | Tag**, lọc một mục cha bằng chip màu, lọc theo chip tag, hoặc **collapse all** / **expand all** các hàng.
  Thẻ mở lâu vẫn có chip `idle <n>d`.
  UI lưu cách thu cột, cách xem, hàng đã thu, mục cha và tag đang lọc trong trình duyệt theo từng bank; lần mở đầu là swimlane.

## Tra cứu điều kiện và lệnh

### Vì sao một lệnh bị từ chối?

| Lệnh | Điều kiện cần sửa |
|---|---|
| `add` | Bắt buộc có `--kind`; tiêu đề không rỗng và tối đa 5 từ; id là slug dài tối đa 60 ký tự, không trùng mục mở. `--id` cho phép chọn mã khác. |
| `add --parent` | Mục cha phải tồn tại trong mục mở hoặc `done/`. |
| `add --waits-on` | Cần `--intent`; một mã mục chưa đóng hoặc một điều kiện chữ, không phải danh sách, chính mục đó hay mục đã đóng. |
| `add/status --measure`, `--catchable` | Mã Measure phải được audit biết; `catchable` chỉ nhận `yes` hoặc `no`. |
| `status` | Không chuyển trực tiếp sang `done`; ra khỏi `triage` cần `Intent:`; vào `running` cần `assignee:`; vào `blocked` cần `--comment`; vào `todo` cần `waits-on:` hợp lệ. |
| `status ready/running` | Không chuyển khi `waits-on:` vẫn trỏ mục đang mở. `--dispatch` chỉ dùng cho `running`; `--waits-on` chỉ dùng cho `todo` hoặc sửa trước dispatch. |
| `claim` | Không claim từ checkout chính hoặc detached HEAD; `--branch` và `--checkout` phải đi cùng và checkout phải là git checkout tồn tại. |
| `claim/release/drop/done` | Khi nhánh khác giữ link thì lệnh không ghi đè; chỉ dùng `--force` khi nhánh giữ link đã mất. `done` thêm: mục cha còn mục con mở thì bị từ chối kèm danh sách, `--force` ghi đè. |
| `done` | Không ghi đè file `done/<id>-<ngày>.md` đã tồn tại. |
| `todo` | Chỉ số là số thứ tự Todo còn mở từ `show`; không dùng `--done` và `--replace` cho cùng một dòng. |

`backlog release <id>` bỏ link nhánh; `backlog drop <id>` xóa mục.
Nếu không có bank hoặc ngữ cảnh dự án hợp lệ, truyền `MEMORY_BANK` và chạy trong repo git, hoặc dùng `--project <tên>`.

### Dữ liệu nằm ở đâu?

| Phần | Vị trí | Ý nghĩa |
|---|---|---|
| Mục đang mở | `bank:work/<p>/backlog/<id>.md` | `kind`, `status`, `Intent:`, `Todo:`, ghi chú và bình luận |
| Link nhánh | `bank:work/<p>/backlog/<id>.claim` | Nhánh, git common dir, thời điểm claim; xóa khi release, drop hoặc done |
| Mục đã đóng | `bank:work/<p>/backlog/done/<id>-<YYYY-MM-DD>.md` | `status: done` và bằng chứng `Done:` |
| Sổ hành động | `bank:work/<p>/ledger/<YYYY-MM>.jsonl` | Các sự kiện add, assign, status, claim, drop, done và merge |
| Cache PR | `bank:.cache/backlog-sync.json` | PR, nhánh đích, thời điểm kiểm tra, trạng thái đọc GitHub; có thể dựng lại |
| Khóa sửa mục | `bank:.cache/backlog/<p>/<id>/` | Tránh hai tiến trình sửa cùng mục; không phải dữ liệu git |
| Worktree | `<repo>/.worktrees/<branch>` | Checkout riêng để làm việc; không nằm trong bank |

### Xem và kiểm

- `node bin/bank.mjs backlog list` liệt kê mục mở theo làn, gồm `blocked:`, drift, idle và `Cleanup` nếu có việc cần dọn.
- `node bin/bank.mjs backlog show <id>` đọc frontmatter, Intent, các bước Todo còn mở đánh số, Notes và các bình luận gần nhất (ghi chú và bình luận dài được rút gọn khi hiển thị nhưng file mục vẫn giữ nguyên).
- `node bin/bank.mjs backlog sync` đối chiếu GitHub và mở khóa mục phụ thuộc đã hoàn thành.
- `node bin/bank.mjs ui` mở giao diện Kanban cục bộ.

!!! tip "Chỉ số audit theo dõi backlog"
    Audit dùng `backlog-throughput-and-merge-time` để theo dõi việc đóng, giao và merge; `orchestrate-handoff-to-merge-hours-median` đo khoảng từ giao việc tới merge; `fix-prs-per-merged-pr` theo dõi tỷ lệ PR sửa lỗi.
    `catchable-fixes-per-merged-pr` được nêu trong đặc tả audit, nhưng chưa có script đo riêng trong `bin/feature/audit/measure/`.

## Thuật ngữ

Backlog
:   Danh sách công việc của dự án được lưu thành từng file Markdown trong `bank:work/<p>/backlog/` để theo dõi qua nhiều phiên.

Status mover
:   Bot hoặc coordinator đang điều phối mục đó, hoặc khi không có bot hay coordinator thì là phiên đang giữ file `.claim` của mục; đây là bên duy nhất được gọi `backlog status`.

Branch link (`.claim`)
:   File `<id>.claim` gắn mục với một nhánh git, git common dir của checkout và thời điểm gắn `linked:` để sync theo dõi PR landing.

Landing PR
:   Pull request có nhánh nguồn trùng với nhánh trong `.claim` và nhánh đích là nhánh mặc định của repository.

Drift
:   Tình trạng `status:` ghi trong mục không khớp với file `.claim`, worktree thực tế hoặc trạng thái PR đã lưu.

Idle
:   Nhãn thời gian không có thay đổi mới trên mục (`touched:`, bình luận, `created:`), không phải một làn công việc.

## Nguồn

- Quy trình mover, PR, đóng tay và reconcile: `prompts/protocol/kanban.md` (`## Mover`).
- Cấu trúc mục, làn, link và lệnh: `prompts/protocol/backlog.md`.
- Luật trạng thái, drift, idle, đóng mục: `bin/entity/backlog.mjs` (`updateTodos`, `formatShow`, `mutateItem`, `closeItem`).
- Luật đổi làn, claim, release, drop, done, sync: `bin/feature/work/backlog.mjs` (`statusVerb`, `applyStatus`, `claimVerb`, `releaseVerb`, `dropVerb`, `doneVerb`, `syncVerb`).
- Kiểm tra PR và mở khóa mục phụ thuộc: `bin/feature/work/backlog-sync.mjs` `syncBacklog`.
- Thẻ, cột và thao tác Kanban: `bin/feature/ui/views/kanban/` (`board.mjs`, `card.mjs`, `drawer.mjs`, `sidebar.mjs`, `worker-box.mjs`) và `bin/feature/ui/core/kanban.mjs`.
- API chuyển thẻ: `bin/feature/live/serve.mjs` `POST /api/backlog-status`, `POST /api/backlog-tag`.
- Ngưỡng idle và các lệnh kiểm: `config/defaults.json`, `bin/feature/work/backlog.mjs`.
