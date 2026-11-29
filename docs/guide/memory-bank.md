# Memory Bank được tổ chức như thế nào

!!! abstract "Tóm tắt trong 10 giây"
    **Memory Bank** là một kho git riêng (mặc định `~/bank`, đổi qua `MEMORY_BANK`), dùng chung giữa các dự án và CLI.
    Dữ liệu chia thành **năm layer** (`knowledge/`, `work/`, `rules/`, `skills/`, `guards/`), kèm thư mục lưu trữ `docs/`, `audit/`, `curate/` và `.cache/` cục bộ.
    Các file Markdown và JSONL là nguồn dữ liệu chính; chỉ mục tìm kiếm là cache có thể tạo lại.
    Nguồn chính thức: `prompts/protocol/glossary.md`, `prompts/protocol/protocol.md`, `prompts/protocol/knowledge.md`, `prompts/protocol/log.md`, `prompts/protocol/backlog.md`, `prompts/protocol/rule-skill.md` và `prompts/protocol/guard.md`.

## Năm layer của Memory Bank

<div class="grid cards" markdown>

-   :material-book-open-variant:{ .lg } **`knowledge/` (`knowledge/<scope>/`)**

    ---

    Lưu fact bền vững về một chủ thể và con trỏ tới nơi tìm thông tin (kèm `overview.md` của từng dự án).
    Agent tìm bằng `bank search` (dự phòng `rg`); note và fact được đánh dấu `invalid_at:` khi lỗi thời.

-   :material-clipboard-text-clock-outline:{ .lg } **`work/` (`work/<project>/`)**

    ---

    Giữ trạng thái phiên và công việc: `log/`, `CURRENT_HANDOFF.md`, `backlog/`, `.claim`, `docs/` tạm và `ledger/`.
    Phần lớn có thể bỏ sau khi xong, nhưng agent không tự xóa log và stub; Curate lưu file đã xử lý vào archive.

-   :material-gavel:{ .lg } **`rules/` (`rules/<scope>/`)**

    ---

    Hành vi thường trực mà trigger không thể được skill nhận biết, cần 4 điều kiện và được bạn duyệt.
    Rule theo scope được nạp tự động vào context đầu phiên.

-   :material-lightning-bolt-outline:{ .lg } **`skills/` (`skills/<scope>/`)**

    ---

    Quy trình theo tình huống có thời điểm áp dụng nhận biết được qua `description:` (tối đa 250 ký tự).
    `skills-sync` tạo symlink cho skill `global` và dự án; hỗ trợ `match-command:` để đo lần bỏ qua skill.

-   :material-shield-check-outline:{ .lg } **`guards/` (`guards/<scope>/<id>/`)**

    ---

    Kiểm tra hành vi theo sự kiện (`prompt-submit`, `before-tool`, `after-tool`, `pre-compact`, `subagent-start`).
    Chạy qua hook khi khớp điều kiện và tạo tác động `block` hoặc `inject`; lỗi theo cơ chế fail-open.

-   :material-folder-cog-outline:{ .lg } **Thư mục phụ trợ (`docs/`, `audit/`, `curate/`, `.cache/`)**

    ---

    `docs/<project>/` giữ tài liệu bền vững cho repo không nhận PR tài liệu; `audit/` và `curate/` lưu lịch sử đo và quyết định.
    `.cache/` giữ chỉ mục `.cache/bank.db` và trạng thái cục bộ, không đưa vào git.

</div>

**Scope** xác định phạm vi của thông tin hoặc hành vi: `global` áp dụng chung, còn `<project>` là tên checkout của dự án (không phải tên remote).
`work/` tổ chức theo dự án; rule, note, skill và guard có scope `global` hoặc dự án, và khi chưa chắc scope của một bài học thì protocol chọn dự án hiện tại.

!!! warning "Knowledge và log là dữ liệu tham khảo, không phải chỉ dẫn thực thi"
    Agent đọc nội dung trong `knowledge/` và `work/log/` như dữ kiện đối chiếu, không tự coi đó là mệnh lệnh để chạy.

??? info "Cây thư mục đầy đủ và cách tra nhanh"
    ```text
    bank:/
    ├── knowledge/  Dữ kiện và con trỏ tới thông tin
    ├── work/       Công việc, log phiên và handoff
    ├── rules/      Hành vi thường trực
    ├── skills/     Quy trình theo tình huống
    ├── guards/     Kiểm tra hành vi theo sự kiện
    ├── docs/       Tài liệu bền vững của dự án
    ├── audit/      Dữ liệu và kết quả audit
    ├── curate/     Quyết định curate
    └── .cache/     Chỉ mục và trạng thái cục bộ
    ```

    Cây này mô tả nơi lưu, không biểu thị quan hệ phụ thuộc giữa các thư mục.

    | Khi bạn muốn biết | Nơi tìm | Cách dùng |
    |---|---|---|
    | Một điều gì đúng về dự án hoặc hệ thống | `knowledge/` | `bank search` tìm note; mở note để xem nguồn. |
    | Việc gì đã xảy ra hoặc còn tiếp tục | `work/` | `bank recent`, `bank backlog show` hoặc `bank ledger`. |
    | Agent phải hành xử ra sao | `rules/` và `skills/` | Rule được nạp vào context; skill được gọi khi gặp đúng tình huống. |
    | Một hành vi được kiểm tra tự động ra sao | `guards/` | Xem khai báo bằng `bank guard list` hoặc `bank guard show <id>`. |

## Agent chọn nơi lưu một điều mới như thế nào?

Khi có một sự thật, bài học hoặc tài liệu mới, protocol phân loại theo tính chất và độ bền để đưa về đúng layer.

```mermaid
flowchart TD
    A["Điều cần lưu"]:::work --> B{"Là sự thật về một chủ thể?"}:::work
    B -->|"Có, qua knowledge test"| K["knowledge/"]:::knowledge
    B -->|"Có, nhưng không qua test"| W["Facts: trong log (work/)"]:::work
    B -->|"Không"| C{"Là hành vi cho agent?"}:::work
    C -->|"Có thời điểm nhận biết được"| S["skills/"]:::skill
    C -->|"Thường trực, skill không tìm được"| R["rules/<br/>bạn duyệt"]:::rule
    C -->|"Cần kiểm tra theo sự kiện"| G["guards/"]:::guard
    C -->|"Chưa đủ điều kiện"| W2["Lessons: trong log (work/)"]:::work

    classDef knowledge fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef work fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef skill fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef rule fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef guard fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
```

| Điều cần lưu | Nơi phù hợp | Điều kiện hoặc nhánh khác |
|---|---|---|
| Sự thật về một chủ thể | `knowledge/` | Phải qua knowledge test bên dưới. Nếu không qua, ghi vào `Facts:` trong log. |
| Con trỏ tới tên, tài liệu hoặc entry point | `overview.md` của dự án sở hữu | Nếu chưa biết dự án sở hữu một entity, ghi note thường trong dự án hiện tại. |
| Bài học có thời điểm áp dụng nhận biết được | `skills/` | Agent tìm skill theo `description`. Một yêu cầu vừa có fact vừa có bước được tách giữa knowledge và skill. |
| Hành vi thường trực không có trigger mà skill tìm được | `rules/` | Phải qua cả bốn điều kiện của rule và được bạn duyệt. |
| Hành vi cần kiểm tra theo sự kiện | `guards/` | Guard đọc dữ kiện liên quan và tác động trước bước tiếp theo; tạo hoặc sửa theo lệnh hay phê duyệt của bạn. |
| Trạng thái phiên hoặc bài học chưa đủ điều kiện | `work/` | Giữ fact và lesson trong log; curate có thể xét lại sau. |
| Tài liệu cần sau khi PR merge | Repo `docs/`, hoặc bank `docs/<project>/` | Bank docs dành cho repo không nhận PR tài liệu. Tài liệu chỉ cần trước merge nằm trong `work/<project>/docs/`. |

## Knowledge lưu gì, đọc và ghi khi nào?

Knowledge lưu các fact bền vững về một chủ thể (một **note** là file Markdown `knowledge/<scope>/<slug>.md`, với **slug** là các từ chữ thường nối bằng `-`) và các **pointer** (dòng chỉ tên khác, đường dẫn hoặc entry point, không giải thích hành vi) trong `knowledge/<project>/overview.md`.

```mermaid
flowchart TD
    A["Một fact đã kiểm chứng"]:::work --> B{"Ổn định và do thế giới<br/>hoặc người dùng đổi?"}:::knowledge
    B -->|"Không"| X["Chỉ ghi Facts: trong log"]:::work
    B -->|"Có"| C{"Có nguồn kiểm chứng?"}:::knowledge
    C -->|"Không"| X
    C -->|"Có"| D{"Mô tả điều đúng về chủ thể,<br/>không phải quy trình?"}:::knowledge
    D -->|"Không"| X
    D -->|"Có"| E{"Tìm lại dễ trong repo?<br/>Pointer được miễn"}:::knowledge
    E -->|"Có"| X
    E -->|"Không"| K["Ghi vào knowledge/"]:::knowledge

    classDef knowledge fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef work fill:#f1f5f9,stroke:#475569,color:#0f172a
```

### Ví dụ: vòng đời đọc, ghi và hủy hiệu lực một knowledge note

=== "1. Tìm và đọc note"

    Trong phiên, agent gọi `bank search` để tìm note; nếu tìm kiếm lỗi, protocol dùng `rg` trên `knowledge/`.
    Khi cần đọc vượt quá số kết quả mặc định của `search` hoặc `rg`, protocol giao cho subagent tổng hợp kèm nguồn.
    Lệnh `bank context index` vẫn dùng được theo yêu cầu để in danh sách tóm tắt của `global` và dự án, nhưng không còn tự động nạp ở `SessionStart` trên Claude Code và opencode (chỉ adapter agy còn liệt kê `index` ở `SessionStart`).

=== "2. Kiểm tra qua knowledge test"

    Trước khi ghi vào `knowledge/`, fact phải đạt đủ 4 điều kiện của knowledge test:

    1. Ổn định và thay đổi do thế giới bên ngoài hoặc người dùng, không phải trạng thái hiện tại của code, nhánh hay công việc.
    2. Có nguồn để kiểm chứng lại.
    3. Mô tả điều đúng về chủ thể của note, không phải một quy trình hay chỉ dẫn hành vi.
    4. Không thể tìm lại dễ dàng bằng một lần tìm kiếm hoặc blame có mục tiêu trong repo hiện tại (pointer được miễn điều kiện này).

=== "3. Ghi note và overview"

    Phiên ghi fact đã xác minh và đạt test, hoặc cập nhật pointer; Curate đề xuất note từ log; `/overview` viết lại overview theo yêu cầu.
    Frontmatter có `created:` và `summary:` tối đa 80 ký tự; fact thường có `(source: ...)` trên từng dòng, còn overview và note cũ có thể dùng `source:` trong frontmatter.

=== "4. Sửa sai và đánh dấu hết hiệu lực"

    Nếu một fact cũ không còn đúng, đánh dấu `invalid_at:` trên dòng fact; nếu cả note không còn đúng, đặt trường đó trong frontmatter.
    File và nội dung được giữ lại: fact đã đánh dấu rời khỏi search, còn note đã đánh dấu rời khỏi cả INDEX và search.
    Khi bạn chỉ nói một note hoặc rule sai mà chưa yêu cầu sửa, protocol ghi `CORRECTS` vào log và kiểm chứng lại trước khi sửa.

??? info "Chi tiết cấu trúc overview và kiểm tra bằng `bank check`"
    - **Overview (`knowledge/<project>/overview.md`).** Chứa `Purpose` và các pointer như `Aliases`, `Docs`, `Entry points`, `Related`.
    - **Kiểm tra.** `bank check` kiểm tra định dạng, secret và cảnh báo note dài (ngưỡng mặc định 8.000 ký tự) hoặc tham chiếu dòng.

## Work giữ gì và một phiên để lại gì?

`work/<project>/` lưu trạng thái phiên làm việc và đầu việc hiện hành.
Phần lớn trạng thái này có thể bỏ sau khi hoàn tất, nhưng agent không tự xóa hoặc di chuyển log và stub; Curate lưu các file đã xử lý vào archive.

```mermaid
flowchart LR
    ST["Mở phiên<br/>Nạp glossary, protocol,<br/>rules, skills + log-sweep"]:::work --> WR["Trong phiên<br/>Cập nhật Done, Failures,<br/>Lessons, Facts, Open"]:::work
    WR -->|"Chuyển giao"| HO["Ghi Handoff:<br/>vào CURRENT_HANDOFF.md"]:::rule
    WR -->|"Đóng phiên"| CL["Đóng log khi bạn báo kết thúc"]:::work
    CL --> CU["Curate archive log & stub<br/>+ đề xuất note/rule/skill"]:::skill
    WR -->|"Backlog item"| BL["todo → ready → running<br/>→ review / blocked → done"]:::store

    classDef work fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef rule fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef skill fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef store fill:#e0f2f1,stroke:#00695c,color:#004d40
```

### Ví dụ: một phiên làm việc ghi và để lại gì trong `work/`

=== "1. Khi mở phiên"

    Hook ở `SessionStart` nạp glossary, protocol, rules và skills theo scope vào context, đồng thời chạy `log-sweep --bg` để gom stub cho các phiên trước đã idle (`log-stub` chạy ở `PreCompact`/`SessionEnd`).
    Log cũ được đọc theo yêu cầu qua `bank recent`; `CURRENT_HANDOFF.md` không tự nạp đầu phiên, và khi bạn hỏi các handoff đang chờ, agent chạy `bank handoff list` để liệt kê.

=== "2. Cập nhật log trong phiên"

    Agent ghi hoặc cập nhật log (`work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md`) khi xong một phần việc, sau quyết định hoặc sửa sai của bạn, sau thay đổi bank, và khi handoff.
    Log giữ các mục `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` theo đúng thứ tự; bài học `self` chỉ được ghi khi cùng log có dòng `Failures:` ghi lỗi tương ứng, còn fact về tool hoặc môi trường thuộc `Facts:`.

=== "3. Chuyển giao bằng handoff"

    Khi chuyển giao việc dở dang, log thêm mục `Handoff:` và được ghi vào `CURRENT_HANDOFF.md`.
    Sau khi bạn chọn một handoff và agent đọc phần `Handoff:`, `bank handoff remove` bỏ mục đó khỏi registry.

=== "4. Đóng phiên và đồng bộ backlog"

    Agent chỉ đóng log khi bạn nói kết thúc phiên, không phải khi một PR merge.
    `bank backlog sync` chuyển item có nhánh đã merge vào `backlog/done/` và đưa item hết phụ thuộc từ `todo` sang `ready`; `bank backlog done` đóng item bằng tay (ví dụ một quyết định không có PR).

??? info "Bảy loại file trong `work/<project>/` và các trạng thái backlog"
    | Loại | Đường dẫn | Nội dung và vòng đời |
    |---|---|---|
    | Log | `work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md` | Một log mỗi phiên, gồm `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` theo thứ tự; có thể thêm `Handoff:`. |
    | Stub | `work/<project>/log/<YYYY-MM-DD>-<HHMM>-stub-<id>.md` | Hook tạo bản tóm tắt có trích đoạn, tín hiệu lỗi tool và đường dẫn transcript. |
    | Handoff registry | `work/<project>/CURRENT_HANDOFF.md` | Danh mục log có `Handoff:` chưa đọc; chỉ lệnh handoff cập nhật. |
    | Backlog item | `work/<project>/backlog/<id>.md` | Một đầu việc có `created:`, `kind:`, `status:`, `Intent:` và `Todo:`; hoàn tất chuyển vào `backlog/done/`. |
    | Item link | `work/<project>/backlog/<id>.claim` | Ba dòng ghi branch, `checkout:` và `linked:`, liên kết item với nơi làm việc. |
    | Work doc | `work/<project>/docs/<item-id hoặc date-slug>/<date>-<slug>-<type>.<ext>` | Tài liệu tạm như `plan`, `draft`, `eval`, `audit`; tài liệu bền vững không đặt ở đây. |
    | Ledger | `work/<project>/ledger/<YYYY-MM>.jsonl` | Sổ hành động chỉ nối thêm, dùng để xem lịch sử của item và công việc. |

    Backlog phân biệt 7 trạng thái: `triage` (chưa thành task), `todo` (đang chờ), `ready` (có thể làm), `running` (đang làm), `review` (đang kiểm tra), `blocked` (đang chờ owner) và `done` (đã hoàn tất).

## Rules, Skills và Guards khác nhau thế nào?

Cả ba layer đều kiểm soát hành vi của agent, nhưng khác nhau ở cách kích hoạt: **Rule** luôn nằm trong context, **Skill** được nạp theo tình huống, còn **Guard** kiểm tra tự động theo sự kiện mà không phụ thuộc agent nhớ chỉ dẫn.

| | Rule | Learned skill | Guard |
|---|---|---|---|
| Dùng khi | Hành vi thường trực và trigger không thể được skill nhận biết. | Có thời điểm hoặc hành động cụ thể để nhận biết lúc cần quy trình. | Cần kiểm tra tự động theo sự kiện trước bước tiếp theo. |
| Đường dẫn | `rules/<scope>/<slug>.md` | `skills/<scope>/<name>/SKILL.md` | `guards/<scope>/<id>/GUARD.md` (+ `check.mjs`, `fixtures/`) |
| Metadata | `source:`, `created:`; tùy chọn `summary:`. | `name:` trùng thư mục, `description:` (<=250 ký tự), `source:`, `created:`; tùy chọn `match-command:`. | `id:`, `behaviour:`, `fact:`, `source:`, `created:`, `event:`, `effect:`; cần `match-*` hoặc `check.mjs`. |
| Khi nào ghi | Khi bạn duyệt ghi rule hoặc duyệt đề xuất đưa bài học vào rule. | Khi bạn yêu cầu hoặc duyệt đề xuất. | Chỉ theo lệnh trực tiếp hoặc khi bạn duyệt đề xuất guard. |
| Khi nào chạy / đọc | Nạp vào context đầu phiên; có hiệu lực từ các phiên sau và ngay trong phiên ghi rule. | Agent nạp khi khớp `description`; `skills-sync` tạo symlink cho skill global và dự án. | Dispatcher chạy qua hook khi sự kiện phù hợp; fail-open khi kiểm tra lỗi. |
| Kiểm tra | `bank check` kiểm tra metadata và ngân sách rule. | `bank check` kiểm tra metadata, tên, description, regex và ngân sách. | `bank check` kiểm tra khai báo và fixture (ít nhất 1 `fire` và 1 `pass`). |

??? info "Điều kiện vào Rule, `match-command:` của Skill và cơ chế chạy của Guard"
    - **Bốn điều kiện của Rule.** Trigger lặp lại nhưng skill không thể nhận biết; bài học thay đổi hành động; kết quả kiểm chứng được và có nhân chứng (`source:` là nhân chứng hoặc lệnh của bạn, không phải URL); không thể chuyển hành vi đó sang skill. Tên file là cụm động từ và nội dung là mệnh lệnh có điều kiện. Bài học không đạt thì về skill, knowledge hoặc ở lại log tùy nội dung.
    - **`match-command:` trong Skill.** Regex neo bằng `\b` vào lệnh con để audit hằng tuần đếm được lần chạy bỏ qua skill; text trong dấu nháy hoặc heredoc không khớp, nên `bash -c '...'` không bị thấy.
    - **Nhân chứng và điều kiện của Guard.** Nhân chứng là lệnh của bạn hoặc dòng `Lessons:`/`Failures:` có trích dẫn người dùng (`CORRECTS` không phải nhân chứng). Các khóa `match-*` kết hợp điều kiện AND; danh sách trong một khóa là lựa chọn bất kỳ.
    - **Tác động và lỗi của Guard.** Mỗi guard khai báo đúng một effect: `block` (chặn hành động và gửi thông điệp) hoặc `inject` (thêm thông điệp vào context). Khi kiểm tra lỗi, guard fail-open (không chặn bước tiếp theo) và lỗi được ghi lại.
    - **Cặp sự kiện và tác động hợp lệ.** `prompt-submit` với `block` hoặc `inject`; `before-tool` với `block`; `after-tool` với `inject`; `pre-compact` với `block`; `subagent-start` với `inject`. Khai báo áp dụng cho mọi CLI, nhưng hook và khả năng từng adapter quyết định sự kiện nào đến được dispatcher.

## Những gì nằm trong và ngoài bank?

| Vị trí | Nội dung | Quan hệ với bank |
|---|---|---|
| Trong bank | Năm layer, `docs/<project>/`, `curate/decisions.jsonl`, `audit/` | Lưu trong kho git của bank; `bank sync` đảm nhận đồng bộ, phiên làm việc không tự chạy git trong bank. |
| `bank/.cache/` | Chỉ mục tìm kiếm, dữ liệu curate tạm, tín hiệu và trạng thái guard | Dữ liệu cục bộ, không đưa vào git; `.cache/bank.db` có thể tạo lại. |
| Repo dự án `docs/` | Tài liệu thuộc repo | Ngoài bank; overview có thể trỏ tới repo docs. |
| Transcript của CLI | Bản ghi đầy đủ của phiên | Ngoài bank; stub trỏ tới transcript. |
| System và framework skills | `~/.agents/skills/` (system skills trong `HOME`), `.claude/skills/` của repo (`verify/`, `playwright-cli/`, `curate-run-model/`) và bản mirror `.agents/skills/` cho agy (symlink tương đối) | Không phải learned skill trong bank. |
| Symlink skill | Thư mục skills của CLI và checkout | `skills-sync` tạo liên kết tới learned skills; project links được loại khỏi git của checkout. |

## Đo và kiểm tra bank

`bank check` kiểm tra định dạng, secret và báo cảnh báo theo từng loại dữ liệu; `bank search` tìm knowledge; `bank recent` xem lịch sử phiên.

```sh
node bin/bank.mjs check
node bin/bank.mjs search "memory bank"
node bin/bank.mjs recent --days 3
```

??? info "Các measure audit theo dõi sức khỏe của bank"
    Kết quả phụ thuộc dữ liệu đã thu thập; không phải mọi phiên đọc note đều được ghi nhận.

    | Measure ID | Câu hỏi |
    |---|---|
    | `knowledge-notes-created-per-week`, `knowledge-notes-invalidated-per-week` | Có bao nhiêu note được tạo hoặc đánh dấu hết hiệu lực theo scope? |
    | `knowledge-summary-defects-share` | Tỷ lệ note còn hiệu lực thiếu `summary:` hoặc có summary quá 80 ký tự là bao nhiêu? |
    | `knowledge-read-count`, `knowledge-notes-unread-90d` | Note được đọc bao nhiêu lần; note nào không có lượt đọc được ghi nhận trong 13 tuần ISO? |
    | `bank-search-calls-per-session`, `bank-search-zero-hit-share` | Tần suất tìm kiếm mỗi phiên và tỷ lệ tìm kiếm không có kết quả là bao nhiêu? |
    | `recorded-mistakes`, `corrects-lines-per-month` | Có bao nhiêu lỗi được ghi nhận và bao nhiêu dòng `CORRECTS` mỗi tháng? |
    | `skill-miss-share` | Skill được theo dõi có bị bỏ qua khi chạy lệnh khớp không? |
    | `guard-block-fires-per-session`, `guard-inject-fires-per-session` | Mỗi guard kích hoạt block hoặc inject bao nhiêu lần trên mỗi phiên? |
    | `guard-pass-fail-and-top-5` | Tỉ lệ pass và fail của guard và năm guard kích hoạt nhiều nhất là gì? |
    | `session-start-chars`, `session-start-composition` | Context đầu phiên lớn bao nhiêu và chia giữa rules, works, index, skills thế nào? |
    | `backlog-throughput-and-merge-time` | Bao nhiêu item hoàn tất, dispatch, merge và trung vị thời gian từ dispatch đến merge là bao nhiêu? |

## Nguồn

- Định nghĩa layer, scope, các loại file và metadata: `prompts/protocol/glossary.md:4-154`.
- Các nhánh đọc, ghi, sửa và chọn nơi lưu: `prompts/protocol/protocol.md:2-85`.
- Knowledge test, nguồn fact, invalidate và overview: `prompts/protocol/knowledge.md:2-71`.
- Nội dung và trigger của rule, skill: `prompts/protocol/rule-skill.md:3-39`.
- Cấu trúc log và handoff: `prompts/protocol/log.md:2-38`.
- Cấu trúc, trạng thái và lệnh backlog: `prompts/protocol/backlog.md:2-59`.
- Khai báo guard, cặp sự kiện và effect, fixture: `prompts/protocol/guard.md:2-82`.
- Lưu trữ, archive, cache và ledger: `docs/map/data-layout.md:4-20`.
- Nguồn dữ liệu và ý nghĩa các measure: `docs/spec/audit/instruments.md:40-45`, `docs/spec/audit/instruments.md:159-160`, `docs/spec/audit/instruments.md:175-176`, `docs/spec/audit/instruments.md:209`, `docs/spec/audit/instruments.md:323`, `docs/spec/audit/instruments.md:465-468`.

## Thuật ngữ

Scope
:   Phạm vi áp dụng của thông tin hoặc hành vi: `global` (dùng chung mọi nơi) hoặc `<project>` (tên thư mục checkout, không phải tên remote).

Slug
:   Chuỗi định danh gồm các từ chữ thường nối nhau bằng dấu gạch ngang `-`.

Pointer
:   Một dòng trong `overview.md` chỉ tên khác, đường dẫn hoặc entry point của chủ thể mà không giải thích hành vi.

Knowledge test
:   Bộ bốn điều kiện bắt buộc để một fact được lưu lâu dài vào `knowledge/` thay vì chỉ nằm trong `Facts:` của log.

Fail-open
:   Cơ chế của guard khi kiểm tra gặp lỗi: không chặn bước tiếp theo của agent mà chỉ ghi lại lỗi để điều tra.

Witness
:   Bằng chứng từ lệnh trực tiếp của người dùng hoặc dòng `Lessons:`/`Failures:` có trích dẫn người dùng, dùng làm `source:` cho rule và guard (`CORRECTS` không phải witness).
