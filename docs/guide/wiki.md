# Personal Wiki hoạt động như thế nào

!!! abstract "Tóm tắt trong 10 giây"
    **Personal Wiki** (`~/bank/wiki`) là kho tri thức cá nhân theo mẫu Karpathy LLM Wiki: bạn bỏ tài liệu gốc vào `raw/` và đọc trên Obsidian, còn LLM viết và bảo trì toàn bộ trang trong `pages/`.
    Dù nằm trong thư mục `~/bank`, đây **không phải** một layer của Memory Bank: các quy tắc về `knowledge/`, curate và `bank search` không áp dụng ở đây.
    Nguồn chính thức: `~/bank/wiki/CLAUDE.md`, `~/bank/wiki/wiki.base` và `work/luna-bank-framework/docs/2026-12-02-personal-wiki/2026-12-02-personal-wiki-in-bank-plan.md` (mục 12, 13, 13b, 13d).

## Tại sao có Personal Wiki và nó khác gì Memory Bank?

Personal Wiki áp dụng mẫu **LLM Wiki** của Karpathy: thay vì để người dùng tự viết và sắp xếp ghi chú, bạn chỉ cần đưa nguồn thô vào `raw/`, còn agent đọc nguồn, tạo hoặc cập nhật trang, gắn liên kết và giữ chỉ mục nhất quán.

Wiki nằm tại `~/bank/wiki` bên trong kho git của Memory Bank để dùng chung hạ tầng lưu trữ, nhưng tách biệt hoàn toàn về quy tắc:

- **Không phải layer của bank.** Các quy tắc của `knowledge/`, quy trình curate và lệnh `bank search` không áp dụng cho `~/bank/wiki`.
- **Không ghi chéo sang bank.** Agent không bao giờ tạo knowledge note của bank từ nội dung trong wiki.

Thiết kế của wiki phục vụ **ba mục tiêu ngang nhau**:

1. **Agent đọc được:** Cấu trúc nhất quán, có `index.md`, `aliases` song ngữ và trích dẫn rõ đoạn nguồn để agent tìm và đọc đúng phần cần thiết.
2. **Bạn đọc tốt trên Obsidian:** Đáp ứng đủ bốn nhu cầu đọc — đọc lướt một trang, duyệt theo chủ đề, nhìn quan hệ giữa các trang, và biết có gì mới.
3. **Dữ liệu giữ được chất lượng:** Không xóa claim có trích dẫn khi gộp/tách trang, đánh dấu mâu thuẫn và thông tin bị thay thế (`superseded`) thay vì ghi đè âm thầm.

## Cấu trúc vault `~/bank/wiki` gồm những gì?

<div class="grid cards" markdown>

-   :material-file-lock-outline:{ .lg } **`raw/` (chỉ đọc)**

    ---

    Chứa tài liệu gốc do bạn đưa vào; agent không bao giờ sửa, di chuyển hay xóa file ở đây.
    Gồm `raw/assets/` (ảnh và tệp đính kèm Obsidian dán vào) và `raw/private/` (vùng riêng tư tuyệt đối).

-   :material-note-text-outline:{ .lg } **`pages/` và `pages/sources/`**

    ---

    `pages/` giữ các atomic note do LLM viết, cấu trúc phẳng, tên file kebab-case không gắn ngày.
    `pages/sources/` lưu mỗi nguồn đã ingest thành một trang `<descriptive-name>-<YYYY-MM-DD>.md`.

-   :material-format-list-bulleted:{ .lg } **`index.md` và `log.md`**

    ---

    `index.md` là danh mục một dòng cho từng trang, chia theo `Topics`, `Entities`, `Syntheses`, `Sources`.
    `log.md` là nhật ký chỉ nối thêm (append-only) ghi lại mọi lượt `ingest`, `query`, `lint`, `edit`.

-   :material-table-cog:{ .lg } **`wiki.base` và `CLAUDE.md`**

    ---

    `wiki.base` định nghĩa ba view Obsidian Bases tại thư mục gốc vault để lọc và duyệt trang.
    `CLAUDE.md` quy định schema trang, quy trình ingest/query/lint và cách tìm kiếm.

</div>

!!! danger "Ranh giới riêng tư của `raw/private/`"
    `raw/private/` **không bao giờ** được commit vào git, không index và không ingest.
    Agent không được đọc thư mục này hay viết bất kỳ nội dung suy ra từ nó vào `pages/`, `index.md` hoặc `log.md`.

## Mỗi trang wiki được viết theo schema nào?

Mỗi trang trong `pages/*.md` bắt buộc có frontmatter YAML chuẩn và mở đầu phần thân bằng callout `> [!summary]` ngay dưới tiêu đề H1.
Trường `summary` **không** đặt trong frontmatter mà nằm ở callout trong thân trang.

### Các loại trang (`type`)

| Loại (`type`) | Mục đích | Vị trí và quy tắc |
|---|---|---|
| `topic` | Một chủ đề hoặc khái niệm (ví dụ: giấc ngủ, đầu tư, ý tưởng lập trình) | `pages/<slug>.md`, mỗi trang đúng một chủ đề; tách trang nếu bắt đầu ôm hai chủ đề. |
| `entity` | Một thực thể có tên riêng: người, sách, công cụ, địa điểm, tổ chức | `pages/<slug>.md`, kèm tag `entity`. |
| `synthesis` | Câu trả lời, so sánh hoặc phân tích có thể dùng lại từ một lượt query | `pages/<slug>.md`, kèm tag `synthesis`; claim trích dẫn các trang được tổng hợp. |
| `overview` | Bản đồ toàn bộ wiki: các chủ đề chính và trang hub tương ứng | `pages/overview.md`. |
| `source` | Tóm tắt và danh sách trích xuất cho một nguồn đã ingest | `pages/sources/<descriptive-name>-<YYYY-MM-DD>.md`, có `kind`, `date`, `raw` hoặc `url`. |

### Quy tắc frontmatter, trích dẫn và bảo toàn dữ kiện

- **Frontmatter chuẩn:** Gồm `type`, `aliases` (song ngữ Việt–Anh, giữ nguyên thuật ngữ kỹ thuật tiếng Anh để tìm kiếm và Quick Switcher của Obsidian khớp được cả hai ngôn ngữ), `tags`, `topic: "[[hub-page]]"` (tùy chọn, giữ nguyên dấu ngoặc kép), `created`, `updated` (`YYYY-MM-DD`) và `sources` (số nguồn riêng biệt đã đóng góp). Khi cập nhật trang, luôn đặt lại `updated` và tăng `sources` nếu cập nhật đến từ nguồn mới.
- **Trích dẫn `[[page#heading|Short name]]`:** Trỏ tới đúng heading trong trang nguồn khi có mục phù hợp (chỉ dùng `[[page|Short name]]` khi không có heading khớp). Mọi wikilink đều không ghi `.md` và không ghi tiền tố thư mục.
- **Embed `![[page#heading]]`:** Chỉ dùng trong `pages/overview.md` và các trang hub, và mỗi embed **phải** đặt cạnh một wikilink thường hoặc dòng tóm tắt bằng chữ. Phép thử probe ngày 2026-12-02 (LBF-56) đo được rằng agent đọc file thô chỉ thấy đúng dòng `![[...]]`, không thấy nội dung được nhúng.
- **Link trong property (`topic: "[[x]]"`):** Phép thử probe ngày 2026-12-02 xác nhận Obsidian tính các link này vào `backlinks`, `links` và dữ liệu đồ thị (`resolvedLinks`), nên được giữ lại để Bases nhóm theo chủ đề.
- **Mâu thuẫn và thay thế (`superseded`):** Khi dữ kiện mới mâu thuẫn với claim cũ, giữ cả hai, trích dẫn cả hai và thêm callout `> [!warning] Contradiction`, không ghi đè âm thầm. Khi một nguồn mới thay thế claim cũ, giữ claim cũ và nối thêm `(superseded YYYY-MM-DD by [[source-page]])`; nếu cả trang bị thay thế, thêm `superseded_by: "[[new-page]]"` vào frontmatter.
- **Bảo toàn fact và liên kết:** Khi viết lại, gộp hoặc tách trang, mọi claim có trích dẫn phải còn tồn tại ở một trang nào đó; chỉ xóa khi bạn yêu cầu. Mọi trang viết bằng tiếng Việt (giữ thuật ngữ tiếng Anh) và kết thúc bằng mục `## Related` liệt kê ít nhất một trang khác.

??? info "Mẫu trang chuẩn (`pages/*.md` và `pages/sources/*.md`)"
    **Trang nội dung (`pages/*.md`):**

    ```markdown
    ---
    type: topic
    aliases: [giấc ngủ, sleep]
    tags: [health, sleep]
    topic: "[[hub-page]]"
    created: YYYY-MM-DD
    updated: YYYY-MM-DD
    sources: 2
    ---
    # Tiêu đề trang

    > [!summary]
    > 1-3 câu tóm tắt nội dung trang.

    ## Nội dung chính

    Một nhận định có trích dẫn. ([[source-page-name#Heading|Short name]])

    ## Related

    - [[other-page]]
    ```

    **Trang nguồn (`pages/sources/<descriptive-name>-<YYYY-MM-DD>.md`):**

    ```markdown
    ---
    type: source
    kind: article        # article | paper | book | note | journal | screenshot | other
    date: YYYY-MM-DD
    raw: raw/<file>      # hoặc url: https://...
    ---
    # Tiêu đề nguồn

    > [!summary]
    > Tóm tắt 3-5 dòng về tài liệu nguồn.

    ## Extracted to

    - [[page]]: nội dung đã thêm hoặc cập nhật
    ```

## Xem và lọc trang bằng `wiki.base` như thế nào?

Tệp `wiki.base` ở thư mục gốc vault lọc chung trên thư mục `pages/` với đuôi `.md` (`file.inFolder("pages")` và `file.ext == "md"`), cung cấp ba view bảng:

| View | Cách lọc và sắp xếp | Mục đích |
|---|---|---|
| `by-topic` | Nhóm theo property `topic` tăng dần, sắp xếp theo `file.name` | Duyệt trang theo chủ đề hoặc hub. |
| `recently-updated` | Sắp xếp theo `updated` giảm dần, giới hạn `20` dòng | Xem nhanh các trang mới được tạo hoặc sửa gần đây. |
| `needs-review` | Loại trừ `type == "source"`, giữ các trang thiếu `aliases` (`aliases.isEmpty()`) hoặc có `superseded_by` | Phát hiện trang cần bổ sung alias hoặc đã bị thay thế. |

Vì `> [!summary]` là callout trong thân bài chứ không phải property của frontmatter, `wiki.base` không lọc được trang thiếu tóm tắt; việc đó do bước lint kiểm tra bằng `grep`.

Để agent truy vấn một view qua Obsidian CLI (hỗ trợ `format=csv|tsv|md|paths|json`):

```sh
obsidian vault=wiki base:query path=wiki.base view=needs-review format=json </dev/null
```

!!! warning "Không dùng `base:views` từ CLI"
    Phép thử probe ngày 2026-12-02 cho thấy lệnh `obsidian vault=wiki base:views path=wiki.base` trả về `Error: No active file.` vì chỉ chạy trên base đang mở trong giao diện.
    Hãy đọc trực tiếp file `wiki.base` để lấy danh sách view, và luôn truyền `path=` thay vì `file=`.

## Quy trình ingest một nguồn mới và tra cứu wiki diễn ra ra sao?

Quy trình ingest chạy từng nguồn một khi bạn gọi `"ingest <path>"` hoặc `"ingest new"` (quét mọi file trong `raw/` chưa có tên trong `log.md`, trừ `raw/private/`).

```mermaid
flowchart TD
    R["Đọc nguồn trong raw/<br/>(ảnh: đọc chữ trước, xem ảnh sau;<br/>bỏ qua raw/private/)"]:::source --> F["Tìm trang đã có:<br/>đọc index.md + grep -ril Việt/Anh trên pages/"]:::agent
    F --> P["Báo bạn 3-5 ý chính<br/>và trang dự kiến tạo/sửa"]:::agent
    P --> G{"Bạn đồng ý<br/>hoặc điều hướng?"}:::decision
    G -->|"Chỉnh hướng"| P
    G -->|"Đồng ý"| S["Viết trang nguồn<br/>pages/sources/name-YYYY-MM-DD.md"]:::store
    S --> U["Tạo/cập nhật trang topic & entity<br/>kèm aliases song ngữ & link hai chiều"]:::store
    U --> I["Cập nhật index.md, pages/overview.md<br/>và nối log.md"]:::agent
    I --> D["Báo cáo danh sách trang đã tạo/sửa"]:::owner

    classDef source fill:#f3e8ff,stroke:#7e22ce,color:#3b0764
    classDef agent fill:#ccfbf1,stroke:#0f766e,color:#134e4a
    classDef decision fill:#fef3c7,stroke:#b45309,color:#78350f
    classDef store fill:#dbeafe,stroke:#1d4ed8,color:#1e3a8a
    classDef owner fill:#f1f5f9,stroke:#475569,color:#0f172a
```

### Tra cứu (`query`) và ghi nhật ký (`log.md`)

- **Tra cứu (`query`):** Agent đọc `index.md` (kèm `pages/overview.md` với câu hỏi rộng) để chọn trang và đọc toàn bộ trang đó. Chỉ khi trang thiếu chi tiết cụ thể mới mở file `raw/` được liên kết từ trang nguồn (không tìm tràn lan trong `raw/`). Câu trả lời luôn kèm wikilink trích dẫn, nói rõ nếu wiki chưa có thông tin, và đề xuất lưu thành trang `synthesis` nếu là phần so sánh hoặc phân tích dùng lại được.
- **Định dạng `log.md`:** Mỗi thao tác nối thêm một mục ở cuối file với tiền tố cố định (`ingest`, `query`, `lint`, `edit`) để lọc nhanh bằng `grep "^## \[" log.md | tail -5`.

??? info "Mẫu một mục trong `log.md`"
    ```markdown
    ## [YYYY-MM-DD] ingest | <source title>
    - created: [[a]], [[b]]
    - updated: [[c]]
    ```

## Kiểm tra sức khỏe wiki bằng Lint như thế nào?

Khi bạn gọi `"lint"`, agent chạy hai nhóm kiểm tra, xếp hạng kết quả và chỉ sửa những mục bạn chọn.

Nhóm kiểm tra cơ học dùng Obsidian CLI (yêu cầu ứng dụng Obsidian đang mở). Lưu ý rằng Obsidian CLI **luôn trả về exit code 0**, nên script hoặc agent phải kiểm tra chuỗi `Error:` trên stdout để phát hiện lỗi và luôn truyền `</dev/null` để tránh treo hoặc báo `No active file.`.

| Kiểm tra cơ học | Lệnh hoặc cách kiểm tra | Ghi chú |
|---|---|---|
| Trang mồ côi (không có link trỏ tới) | `obsidian vault=wiki orphans </dev/null \| grep '^pages/'` | Lệnh gốc liệt kê mọi file trong vault nên cần lọc `^pages/` (`CLAUDE.md`, `index.md`, `log.md`, `wiki.base`, `raw/` là mồ côi hợp lệ); kết hợp grep tìm trang thiếu `## Related`. |
| Wikilink bị gãy | `obsidian vault=wiki unresolved </dev/null` | Phát hiện liên kết trỏ tới trang chưa tồn tại. |
| Thiếu `aliases` hoặc đã `superseded_by` | `obsidian vault=wiki base:query path=wiki.base view=needs-review format=json </dev/null` | Lọc theo định nghĩa view `needs-review` trong `wiki.base`. |
| Thiếu callout `> [!summary]` | `grep -L "\[!summary\]" pages/*.md pages/sources/*.md` | Kiểm tra callout trong thân trang vì `wiki.base` không lọc được trường này. |
| Lệch danh mục `index.md` | Đối chiếu các dòng trong `index.md` với danh sách file thực tế trong `pages/` | Đảm bảo mọi trang mới, đổi tên hoặc xóa đều khớp `index.md`. |

Ngoài các kiểm tra trên, bước **kiểm tra phán đoán** rà soát mâu thuẫn giữa các trang và claim đã bị nguồn mới thay thế, chủ đề xuất hiện ở từ 3 trang trở lên nhưng chưa có trang riêng, các trang cùng chủ đề chưa liên kết nhau, và khoảng trống tri thức có thể gợi ý tìm kiếm bổ sung.

## Tìm kiếm và kết quả đo retrieval hiện tại

Hiện tại vault chưa bật embedding hay vector search. Quy tắc tìm kiếm đang áp dụng là đi từ `index.md`, sau đó dùng `grep -ril` trên `pages/` với cả từ khóa tiếng Việt lẫn tiếng Anh (nhờ `aliases` song ngữ nên ngôn ngữ nào cũng khớp).

Ngày 2026-12-02 (LBF-57, *đã đo*), nhóm đã chạy phép thử sớm đánh giá khả năng tìm đúng trang trong 5 kết quả đầu (**Hit@5**) trên 30 câu hỏi (20 tiếng Việt, 10 tiếng Anh):

| Phương án | Hit@5 vi (20) | Hit@5 en (10) | Tổng (30) | Thời gian trung vị mỗi câu |
|---|---|---|---|---|
| A: Agent đọc `_index.md` (28,9 KB) | 18 | 10 | 28 | ~60 giây cho cả 30 câu (một lượt) |
| B: `obsidian search` | 12 | 8 | 20 | 20 ms |
| C: `qmd` chỉ vector (`bge-m3` qua `localhost:11434`) | 16 | 7 | 23 | 189 ms |
| D: `qmd query` đầy đủ (BM25 + vector + expansion + rerank) | 20 | 10 | 30 | 5,5 giây (câu đầu 257 giây gồm tải model) |

!!! warning "Giới hạn của phép đo ngày 2026-12-02"
    Phép đo này chạy trên bản sao của `cds-brain` gồm 219 trang tiếng Anh (bỏ `_*.md` và `sources/`), hoàn toàn chưa có `aliases` — đây là trường hợp bất lợi nhất cho phương án B.
    Bộ 30 câu hỏi do một mô hình viết nên chênh lệch vài câu là nhiễu; phép đo cần được chạy lại sau khi wiki có khoảng 30 nguồn thật có `aliases` (và phương án A cũng cần đo lại khi `index.md` dài ra).
    Xem chi tiết thiết kế phép thử và kết quả probe tại `work/luna-bank-framework/docs/2026-12-02-personal-wiki/2026-12-02-personal-wiki-in-bank-plan.md` (mục 13b, 13d).

## Nguồn

- Schema trang, quy trình ingest/query/lint và quy tắc tìm kiếm: `~/bank/wiki/CLAUDE.md`.
- Cấu hình ba view Bases (`by-topic`, `recently-updated`, `needs-review`): `~/bank/wiki/wiki.base`.
- Quyết định đã chốt, bộ tính năng, phép thử retrieval và kết quả probe Obsidian CLI: `work/luna-bank-framework/docs/2026-12-02-personal-wiki/2026-12-02-personal-wiki-in-bank-plan.md` (mục 12, 13, 13b, 13d).

## Thuật ngữ

Raw
:   Tài liệu gốc do bạn đưa vào `~/bank/wiki/raw/`, giữ nguyên bất biến; vùng `raw/private/` bị cô lập hoàn toàn khỏi git, index và ingest.

Source page
:   Trang tóm tắt và danh sách trích xuất cho một tài liệu đã ingest, lưu tại `pages/sources/<descriptive-name>-<YYYY-MM-DD>.md`.

Synthesis
:   Trang tổng hợp lưu câu trả lời, so sánh hoặc phân tích có thể tái sử dụng từ một lượt tra cứu (`query`), mang tag `synthesis`.

Alias
:   Tên thay thế song ngữ Việt–Anh trong frontmatter `aliases`, giúp cả Quick Switcher của Obsidian lẫn `grep -ril` khớp được câu hỏi ở cả hai ngôn ngữ.

Superseded
:   Trạng thái thông tin cũ bị nguồn mới thay thế; claim cũ được giữ lại kèm ghi chú `(superseded YYYY-MM-DD by [[source-page]])`, hoặc cả trang gắn `superseded_by: "[[new-page]]"`.

Bases
:   Plugin lõi của Obsidian hiển thị trang dưới dạng bảng lọc theo frontmatter; cấu hình của wiki nằm tại `~/bank/wiki/wiki.base`.
