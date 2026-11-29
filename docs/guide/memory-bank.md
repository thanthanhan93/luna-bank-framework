# Memory Bank được tổ chức như thế nào

Memory Bank là một kho git riêng, dùng chung giữa các dự án và CLI.
Mặc định bank nằm ở `~/bank`; biến môi trường `MEMORY_BANK` chọn vị trí khác.
Các file là nguồn dữ liệu chính, còn chỉ mục tìm kiếm là cache có thể tạo lại.

## Nhìn nhanh

Các thư mục chính trong bank có vai trò riêng.
Năm thư mục đầu là các layer; những thư mục còn lại giữ tài liệu, dữ liệu audit, quyết định curate và cache.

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

`bank:docs/<project>/` dành cho tài liệu bền vững của dự án có repo không nhận PR tài liệu.
`.cache/` là dữ liệu cục bộ, không đưa vào git.
Cây này mô tả nơi lưu, không biểu thị quan hệ phụ thuộc giữa các thư mục.

| Khi bạn muốn biết | Nơi tìm | Cách dùng |
|---|---|---|
| Một điều gì đúng về dự án hoặc hệ thống | [Knowledge](#knowledge-luu-ieu-gi) | `bank search` tìm note; mở note để xem nguồn. |
| Việc gì đã xảy ra hoặc còn tiếp tục | [Work](#work-giu-nhung-gi-cua-phien) | `bank recent`, `bank backlog show` hoặc `bank ledger`. |
| Agent phải hành xử ra sao | [Rules và Skills](#rules-va-skills-khac-nhau-the-nao) | Rule được nạp vào context; skill được gọi khi gặp đúng tình huống. |
| Một hành vi được kiểm tra tự động ra sao | [Guards](#guards-kiem-tra-hanh-vi-nhu-the-nao) | Xem khai báo bằng `bank guard list` hoặc `bank guard show <id>`. |

**Scope** là phạm vi của thông tin hoặc hành vi. `global` áp dụng chung; `<project>` là tên checkout của dự án, không phải tên remote.
`work/` được tổ chức theo dự án. Rule, note, skill và guard có scope `global` hoặc dự án.
Khi chưa chắc scope của một bài học, protocol chọn dự án hiện tại.
Nội dung knowledge và log là dữ liệu tham khảo, không phải chỉ dẫn thực thi.

## Chọn nơi lưu một điều mới

```mermaid
flowchart TD
    A["Điều cần lưu"] --> B{"Là sự thật về một chủ thể?"}
    B -->|"Có, qua knowledge test"| K["knowledge/"]
    B -->|"Có, nhưng không qua test"| W["Facts: trong log (work/)"]
    B -->|"Không"| C{"Là hành vi cho agent?"}
    C -->|"Có thời điểm nhận biết được"| S["skills/"]
    C -->|"Thường trực, skill không tìm được"| R["rules/<br/>bạn duyệt"]
    C -->|"Cần kiểm tra theo sự kiện"| G["guards/"]
    C -->|"Chưa đủ điều kiện"| W2["Lessons: trong log (work/)"]
```

Bảng dưới đây liệt kê thêm các nhánh và điều kiện, gồm con trỏ và tài liệu.

| Điều cần lưu | Nơi phù hợp | Điều kiện hoặc nhánh khác |
|---|---|---|
| Sự thật về một chủ thể | `knowledge/` | Phải qua knowledge test bên dưới. Nếu không qua, ghi vào `Facts:` trong log. |
| Con trỏ tới tên, tài liệu hoặc entry point | `overview.md` của dự án sở hữu | Nếu chưa biết dự án sở hữu một entity, ghi note thường trong dự án hiện tại. |
| Bài học có thời điểm áp dụng nhận biết được | `skills/` | Agent tìm skill theo `description`. Một yêu cầu vừa có fact vừa có bước được tách giữa knowledge và skill. |
| Hành vi thường trực không có trigger mà skill tìm được | `rules/` | Phải qua cả bốn điều kiện của rule và được bạn duyệt. |
| Hành vi cần kiểm tra theo sự kiện | `guards/` | Guard đọc dữ kiện liên quan và tác động trước bước tiếp theo; tạo hoặc sửa theo lệnh hay phê duyệt của bạn. |
| Trạng thái phiên hoặc bài học chưa đủ điều kiện | `work/` | Giữ fact và lesson trong log; curate có thể xét lại sau. |
| Tài liệu cần sau khi PR merge | Repo `docs/`, hoặc bank `docs/<project>/` | Bank docs dành cho repo không nhận PR tài liệu. Tài liệu chỉ cần trước merge nằm trong `work/<project>/docs/`. |

## Knowledge lưu điều gì?

Knowledge lưu những fact bền vững về một chủ thể và các con trỏ tới nơi tìm thông tin.
Một **note** là file Markdown; một **pointer** là dòng chỉ tên khác, đường dẫn hoặc entry point, không giải thích hành vi.

| Thuộc tính | Cách hoạt động |
|---|---|
| Đường dẫn | `knowledge/<scope>/<slug>.md`; mỗi dự án có một `knowledge/<project>/overview.md`. **Slug** là các từ chữ thường nối bằng `-`. |
| Nội dung | Mỗi note thường mô tả một chủ thể. Overview chứa `Purpose` và các pointer như `Aliases`, `Docs`, `Entry points`, `Related`. |
| Metadata | Frontmatter có `created:` và `summary:` tối đa 80 ký tự. Fact thường có `(source: ...)` trên từng dòng; overview và note cũ có thể dùng `source:` trong frontmatter. |
| Ai ghi | Phiên ghi fact đã xác minh và đạt test, hoặc cập nhật pointer. Curate đề xuất note từ log; `/overview` viết lại overview theo yêu cầu. |
| Ai đọc | Lệnh `bank context index` vẫn dùng được theo yêu cầu để in danh sách tóm tắt của `global` và dự án, nhưng không còn tự động nạp ở `SessionStart` trên Claude Code và opencode (chỉ adapter agy còn liệt kê `index` ở `SessionStart`). Trong phiên, `bank search` tìm note; nếu tìm kiếm lỗi, protocol dùng `rg` trên `knowledge/`. Khi cần đọc quá số kết quả mặc định của `search` hoặc `rg`, protocol giao cho subagent tổng hợp kèm nguồn. |
| Kiểm tra | `bank check` kiểm tra định dạng, secret và cảnh báo note dài hoặc tham chiếu dòng. Ngưỡng dài mặc định là 8.000 ký tự. |

### Khi nào một fact được giữ lâu dài?

```mermaid
flowchart TD
    A["Một fact đã kiểm chứng"] --> B{"Ổn định và do thế giới<br/>hoặc người dùng đổi?"}
    B -->|"Không"| X["Chỉ ghi Facts: trong log"]
    B -->|"Có"| C{"Có nguồn kiểm chứng?"}
    C -->|"Không"| X
    C -->|"Có"| D{"Mô tả điều đúng về chủ thể,<br/>không phải quy trình?"}
    D -->|"Không"| X
    D -->|"Có"| E{"Tìm lại dễ trong repo?<br/>Pointer được miễn"}
    E -->|"Có"| X
    E -->|"Không"| K["Ghi vào knowledge/"]
```

Knowledge test yêu cầu cả bốn điều kiện sau.

1. Fact ổn định và thay đổi do thế giới bên ngoài hoặc người dùng, không phải trạng thái hiện tại của code, nhánh hay công việc.
2. Fact có nguồn để kiểm chứng lại.
3. Fact mô tả điều đúng về chủ thể của note, không phải một quy trình hay chỉ dẫn hành vi.
4. Fact không thể tìm lại dễ dàng bằng một lần tìm kiếm hoặc blame có mục tiêu trong repo hiện tại. Pointer được miễn điều kiện này.

Nếu một fact cũ không còn đúng, đánh dấu `invalid_at:` trên dòng fact; nếu cả note không còn đúng, đặt trường đó trong frontmatter.
File và nội dung được giữ lại. Fact đã đánh dấu rời khỏi search; note đã đánh dấu rời khỏi cả INDEX và search.
Khi bạn chỉ nói một note hoặc rule sai mà chưa yêu cầu sửa, protocol ghi `CORRECTS` vào log và kiểm chứng lại trước khi sửa.

## Work giữ những gì của phiên?

Work chứa trạng thái công việc và phiên, dưới `work/<project>/`.
Phần lớn trạng thái này có thể bỏ sau khi hoàn tất, nhưng agent không tự xóa hoặc di chuyển log và stub. Curate lưu các file đã xử lý vào archive.

| Loại | Đường dẫn | Nội dung và vòng đời |
|---|---|---|
| Log | `work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md` | Một log mỗi phiên, với `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` theo thứ tự. Có thể thêm `Handoff:`. Bài học `self` chỉ được ghi khi cùng log có dòng `Failures:` ghi lỗi tương ứng; fact về tool hoặc môi trường thuộc `Facts:`. |
| Stub | `work/<project>/log/<YYYY-MM-DD>-<HHMM>-stub-<id>.md` | Hook tạo bản tóm tắt có trích đoạn, tín hiệu lỗi tool và đường dẫn transcript. |
| Handoff registry | `work/<project>/CURRENT_HANDOFF.md` | Danh mục log có `Handoff:` chưa đọc. Chỉ lệnh handoff cập nhật; không tự nạp đầu phiên. |
| Backlog item | `work/<project>/backlog/<id>.md` | Một đầu việc có `created:`, `kind:`, `status:`, `Intent:` và `Todo:`. Item hoàn tất chuyển vào `backlog/done/`. |
| Item link | `work/<project>/backlog/<id>.claim` | Ba dòng ghi branch, `checkout:` và `linked:`, liên kết item với nơi làm việc. |
| Work doc | `work/<project>/docs/<item-id hoặc date-slug>/<date>-<slug>-<type>.<ext>` | Tài liệu tạm như `plan`, `draft`, `eval`, `audit`. Tài liệu bền vững không đặt ở đây. |
| Ledger | `work/<project>/ledger/<YYYY-MM>.jsonl` | Sổ hành động chỉ nối thêm, dùng để xem lịch sử của item và công việc. |

### Log, handoff và backlog thay đổi khi nào?

- Agent ghi hoặc cập nhật log khi xong một phần việc, sau quyết định hoặc sửa sai của bạn, sau thay đổi bank, và khi handoff. Agent chỉ đóng log khi bạn nói kết thúc phiên, không phải khi một PR merge.
- Khi bạn hỏi các handoff đang chờ, `bank handoff list` liệt kê chúng. Sau khi bạn chọn và agent đọc phần `Handoff:`, `bank handoff remove` bỏ mục khỏi registry.
- Backlog phân biệt `triage` chưa thành task, `todo` đang chờ, `ready` có thể làm, `running` đang làm, `review` đang kiểm tra, `blocked` đang chờ owner, và `done` đã hoàn tất.
- `bank backlog sync` chuyển item có nhánh đã merge vào `done/` và đưa item hết phụ thuộc từ `todo` sang `ready`. `bank backlog done` cũng đóng item bằng tay, chẳng hạn một quyết định không có PR.

## Rules và Skills khác nhau thế nào?

Cả hai đều chứa chỉ dẫn có thể kiểm chứng, nhưng khác cách agent gặp chúng.

| | Rule | Learned skill |
|---|---|---|
| Dùng khi | Hành vi cần thường trực và trigger không thể được skill nhận biết. | Có thời điểm hoặc hành động cụ thể để nhận biết lúc cần quy trình. |
| Đường dẫn | `rules/<scope>/<slug>.md` | `skills/<scope>/<name>/SKILL.md` |
| Metadata | `source:`, `created:`; tùy chọn `summary:`. `source:` là nhân chứng hoặc lệnh của bạn, không phải URL. | `name:` trùng tên thư mục, `description:`, `source:`, `created:`; tùy chọn `match-command:`. |
| Nội dung | Mệnh lệnh có điều kiện, kết quả kiểm chứng được. Tên file là cụm động từ. | Các bước theo thứ tự thực hiện. `description:` nêu dấu hiệu và kết quả, tối đa 250 ký tự. |
| Khi nào ghi | Khi bạn duyệt ghi rule hoặc duyệt đề xuất đưa bài học vào rule. | Khi bạn yêu cầu hoặc duyệt đề xuất. |
| Khi nào đọc | Rule của scope được đưa vào context đầu phiên. | Agent nạp skill khi tình huống khớp `description`; `skills-sync` tạo symlink cho skill global và project. |
| Kiểm tra | `bank check` kiểm tra metadata và cảnh báo ngân sách rule. | `bank check` kiểm tra metadata, tên, định dạng description, regex và ngân sách. |

`match-command:` là regex neo bằng `\b` vào lệnh con để audit hằng tuần đếm được lần chạy bỏ qua skill; text trong dấu nháy hoặc heredoc không khớp, nên `bash -c '...'` không bị thấy.
Một bài học chỉ vào rule khi đồng thời thỏa bốn điều kiện.
Trigger lặp lại nhưng skill không thể nhận biết; bài học thay đổi hành động; kết quả kiểm chứng được và có nhân chứng; không thể chuyển hành vi đó sang skill.
Bài học không đạt thì về skill, knowledge hoặc ở lại log tùy nội dung.
Rule mới có hiệu lực với các phiên sau; agent ghi rule cũng làm theo ngay trong phiên hiện tại.

## Guards kiểm tra hành vi như thế nào?

Guard là kiểm tra theo sự kiện, không phụ thuộc agent nhớ chỉ dẫn.
Mỗi guard phục vụ một hành vi, đọc dữ kiện liên quan đến hành vi đó và đưa tác động tới agent hoặc người dùng trước bước tiếp theo.

| Thuộc tính | Cách hoạt động |
|---|---|
| Đường dẫn | `guards/<scope>/<id>/GUARD.md`, có thể có `check.mjs` và `fixtures/`. |
| Khai báo | `id:`, `behaviour:`, `fact:`, `source:`, `created:`, `event:`, `effect:`; cần ít nhất một `match-*` hoặc `check.mjs`. |
| Nhân chứng | Lệnh của bạn hoặc dòng `Lessons:` hay `Failures:` có trích dẫn người dùng. Dòng `CORRECTS` không phải nhân chứng. |
| Khi nào ghi | Chỉ theo lệnh trực tiếp hoặc khi bạn duyệt đề xuất guard. |
| Khi nào chạy | Dispatcher chạy qua hook khi sự kiện phù hợp. Các khóa `match-*` kết hợp điều kiện AND; danh sách trong một khóa là lựa chọn bất kỳ. |
| Tác động | `block` chặn hành động và gửi thông điệp; `inject` thêm thông điệp vào context. Một guard khai báo đúng một effect. |
| Khi kiểm tra lỗi | Guard thất bại theo cách fail-open, tức không chặn bước tiếp theo, và lỗi được ghi lại. |
| Kiểm tra | `bank check` kiểm tra khai báo và fixture. Fixture cần ít nhất một trường hợp `fire` và một trường hợp `pass`. |

Các cặp sự kiện và tác động hợp lệ là `prompt-submit` với `block` hoặc `inject`, `before-tool` với `block`, `after-tool` với `inject`, `pre-compact` với `block`, và `subagent-start` với `inject`.
Một khai báo áp dụng cho các CLI, nhưng hook và khả năng của từng adapter quyết định sự kiện nào đến được dispatcher.

## Những gì nằm trong và ngoài bank?

| Vị trí | Nội dung | Quan hệ với bank |
|---|---|---|
| Trong bank | Năm layer, `docs/<project>/`, `curate/decisions.jsonl`, `audit/` | Dữ liệu được giữ trong kho git của bank. `bank sync` đảm nhận đồng bộ; phiên làm việc không tự chạy git trong bank. |
| `bank/.cache/` | Chỉ mục tìm kiếm, dữ liệu curate tạm, tín hiệu và trạng thái guard | Dữ liệu cục bộ, không đưa vào git; `.cache/bank.db` có thể tạo lại. |
| Repo dự án `docs/` | Tài liệu thuộc repo | Ngoài bank; overview có thể trỏ tới repo docs. |
| Transcript của CLI | Bản ghi đầy đủ của phiên | Ngoài bank; stub trỏ tới transcript. |
| System và framework skills | `~/.agents/skills/` (system skills trong `HOME`), `.claude/skills/` của repo (`verify/`, `playwright-cli/`, `curate-run-model/`) và bản mirror `.agents/skills/` cho agy (symlink tương đối) | Không phải learned skill trong bank. |
| Symlink skill | Thư mục skills của CLI và checkout | `skills-sync` tạo liên kết tới learned skills; project links được loại khỏi git của checkout. |

## Đo và kiểm tra bank

`bank check` kiểm tra định dạng và secret, đồng thời báo cảnh báo theo từng loại dữ liệu.
`bank search` tìm knowledge; `bank recent` xem lịch sử phiên. Các lệnh dưới đây chạy tại repo framework.

```sh
node bin/bank.mjs check
node bin/bank.mjs search "memory bank"
node bin/bank.mjs recent --days 3
```

Audit dùng các measure ID sau để đặt câu hỏi về bank. Kết quả phụ thuộc dữ liệu đã thu thập; không phải mọi phiên đọc note đều được ghi nhận.

| Measure ID | Câu hỏi |
|---|---|
| `knowledge-notes-created-per-week`, `knowledge-notes-invalidated-per-week` | Có bao nhiêu note được tạo hoặc đánh dấu hết hiệu lực theo scope? |
| `knowledge-summary-defects-share` | Tỷ lệ note còn hiệu lực thiếu `summary:` hoặc có summary quá 80 ký tự là bao nhiêu? |
| `knowledge-read-count`, `knowledge-notes-unread-90d` | Note được đọc bao nhiêu lần; note nào không có lượt đọc được ghi nhận trong 13 tuần ISO? |
| `bank-search-calls-per-session`, `bank-search-zero-hit-share` | Tần suất tìm kiếm mỗi phiên và tỷ lệ tìm kiếm không có kết quả là bao nhiêu? |
| `recorded-mistakes`, `corrects-lines-per-month` | Có bao nhiêu lỗi được ghi nhận và bao nhiêu dòng `CORRECTS` mỗi tháng? |
| `skill-miss-share` | Skill được theo dõi có bị bỏ qua khi chạy lệnh khớp không? |
| `guard-block-fires-per-session`, `guard-inject-fires-per-session` | Mỗi guard kích hoạt block hoặc inject bao nhiêu lần trên mỗi phiên? |
| `guard-pass-fail-and-top-5` | Tỷ lệ pass và fail của guard và năm guard kích hoạt nhiều nhất là gì? |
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
