# Search và retrieval

!!! abstract "Tóm tắt trong 10 giây"
    `bank search` tìm kiếm các **knowledge note** trong `knowledge/` bằng cách kết hợp khớp từ khóa (**FTS**) và khớp theo nghĩa (**semantic**), rồi trả về tối đa 5 note mặc định để bạn mở đọc và kiểm chứng `source`.
    Khi embedding lỗi hoặc `OLLAMA_HOST` không phải loopback, lệnh tự rơi về `fts-only`; nếu cả `bank search` lỗi, chuỗi fallback chuyển sang `rg -i` trực tiếp trên `knowledge/`.
    Nguồn chính thức: `docs/spec/memory/README.md` (mục Search), `prompts/protocol/knowledge.md` và `bin/feature/search.mjs`.

## Các thành phần chính

<div class="grid cards" markdown>

-   :material-magnify:{ .lg } **Hai đường tìm kiếm (`FTS` + `semantic`)**

    ---

    Mặc định chạy song song **FTS5** (khớp từ khóa, tính điểm `bm25`) và **semantic search** qua Ollama embedding (tính tương đồng `cos`), sau đó gộp thứ hạng bằng RRF (`rrf_k_count`).
    Kết quả chỉ giúp chọn note để mở đọc và kiểm chứng `source`, không thay thế việc đọc note.

-   :material-text-search:{ .lg } **Chế độ `fts-only`**

    ---

    Khi embedding không khả dụng, quá hạn hoặc `OLLAMA_HOST` không phải loopback (hoặc khi truyền `--fts-only`), search tự chuyển sang tìm từ khóa.
    Với câu hỏi tiếng Việt trộn tiếng Anh, FTS chỉ giữ các từ tiếng Anh, nên khi chỉ còn FTS cần dịch từ tìm sang tiếng Anh.

-   :material-transit-connection-variant:{ .lg } **Chuỗi fallback (`rg -i`)**

    ---

    Nếu `bank search` lỗi hoặc thoát khác `0` (kể cả sau khi thử dựng lại cache bị hỏng), agent chuyển sang `rg -i` trực tiếp trong `knowledge/`.
    `rg` không xếp hạng theo nghĩa và có thể khớp cả nội dung đã đánh dấu `invalid_at`.

-   :material-database-sync-outline:{ .lg } **Cache index (`.cache/bank.db`)**

    ---

    Mỗi lần search bình thường đều cập nhật index cho các note thay đổi trong file SQLite `.cache/bank.db` có thể dựng lại.
    Note có `invalid_at` trong frontmatter hoặc dòng fact có `invalid_at:` bị loại khỏi index dù file vẫn còn trong bank.

</div>

## Tìm ở đâu cho đúng câu hỏi?

| Bạn muốn biết | Nguồn agent dùng |
|---|---|
| Điều gì đúng về một dự án, hệ thống hoặc entity | `bank search` tìm trong `knowledge/` của bank. |
| Việc gì đã xảy ra hoặc đang tiếp tục | `bank recent`, log, transcript hoặc backlog, tùy câu hỏi. |
| Agent cần hành xử thế nào | Rules được nạp vào context và Skills theo tình huống. |
| Hệ thống ngoài repo hiện tại | `rg -m1 '^summary:' knowledge/*/overview.md` trong bank để tìm overview của hệ thống đó. |
| Rule của dự án khác | Spec Search ghi là tìm bằng `rg`, không dùng `bank search`. |

Search tìm knowledge của các scope trong bank, không giới hạn ở dự án hiện tại.
Khi bạn nêu tên một dự án, repo, bảng, DAG hoặc entity khác, protocol yêu cầu agent tìm tên đó trước, rồi đọc `knowledge/<project>/overview.md` nếu có; nếu không tìm thấy gì, agent báo lại và hỏi bạn.
Với câu hỏi về công việc trước đây, protocol bắt đầu bằng `bank recent`, rồi theo nguồn từ log đến transcript và knowledge khi cần.
Khi agent cần đọc nhiều hơn số kết quả mặc định từ search hoặc `rg`, protocol yêu cầu một subagent tổng hợp và nêu nguồn.

## Hybrid search hoạt động thế nào?

```mermaid
flowchart TD
    A["Bạn hỏi về dự án hoặc hệ thống"]:::user --> B["bank search cập nhật index knowledge/"]:::index
    B --> C["Khớp từ khóa<br/>FTS5 (BM25)"]:::fts
    B --> D["Gần nghĩa<br/>Ollama embedding (cosine)"]:::sem
    C --> E["Gộp xếp hạng RRF<br/>trả tối đa k note"]:::rank
    D --> E
    E --> F["Mở note và kiểm chứng source"]:::user

    classDef user fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef index fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef fts fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef sem fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
    classDef rank fill:#fff3e0,stroke:#ef6c00,color:#e65100
```

Mặc định `bank search` gộp thứ hạng từ FTS và semantic search rồi trả về tối đa 5 note (`search.default_k_count`).
Semantic search dùng embedding (biểu diễn số của nội dung) để so sánh câu hỏi với từng chunk của note; kết quả dưới ngưỡng `MIN_COS` bị loại.
Note có `invalid_at` trong frontmatter và các dòng fact có `invalid_at:` đều bị loại khỏi cả FTS lẫn vector index dù file và nội dung gốc vẫn còn trong bank.

### Đọc kết quả search

Mỗi kết quả có đường dẫn note, `via`, chỉ số khớp, summary và một dòng trích đoạn.
Đường dẫn giúp mở toàn bộ note và các `source` của fact để kiểm chứng; summary và trích đoạn chỉ giúp chọn note chứ có thể không đủ ngữ cảnh để trả lời.

| Trường | Ý nghĩa |
|---|---|
| `fts` | Note có trong danh sách khớp từ khóa. |
| `sem` | Note có trong danh sách khớp theo nghĩa. |
| `fts+sem` | Cả hai cách tìm đều đưa note vào danh sách ứng viên. |
| `bm25` hoặc `cos` | Chỉ số khớp từ khóa hoặc độ tương đồng theo nghĩa, không phải xác suất fact đúng. |

`# no matches` nghĩa là lần tìm đó không trả về note nào.
Kết quả rỗng không chứng minh thông tin không tồn tại, vì từ tìm kiếm, phạm vi và trạng thái index đều ảnh hưởng đến kết quả; hãy thử tên khác hoặc từ khóa tiếng Anh rồi kiểm tra nguồn phù hợp.

## Khi semantic search hoặc index gặp lỗi

```mermaid
flowchart TD
    A["bank search"]:::index --> B{"Embedding dùng được?"}:::decision
    B -->|"Có"| C["Hybrid: FTS + semantic"]:::fts
    B -->|"Lỗi, quá hạn,<br/>hoặc host không phải loopback"| D["fts-only<br/>vẫn trả kết quả"]:::warn
    D --> E["Dịch từ tìm sang tiếng Anh"]:::user
    A --> F{"Search lỗi hoặc thoát khác 0?"}:::decision
    F -->|"Có"| G["Fallback: rg -i trong knowledge/"]:::fallback

    classDef index fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef decision fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
    classDef fts fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef warn fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef fallback fill:#fce4ec,stroke:#c62828,color:#b71c1c
    classDef user fill:#f1f5f9,stroke:#475569,color:#0f172a
```

| Dấu hiệu | Search làm gì | Cách tiếp tục |
|---|---|---|
| `# mode: fts-only (...)` và cảnh báo embedding | Chuyển sang tìm từ khóa và vẫn có thể trả kết quả. | Dịch từ tìm kiếm sang tiếng Anh theo protocol. |
| `partial index` | Một số note chưa có embedding, nên kết quả semantic chưa đầy đủ. | Lần search sau thử tạo embedding còn thiếu; có thể chạy `bank search --index` để thử index lại. |
| Cảnh báo cache không ghi được | Dùng index trong bộ nhớ, không lưu lại cho lần sau. | Search vẫn hoạt động nhưng lần sau có thể chậm hơn. |
| Cache hỏng hoặc schema cũ | Xóa cache tìm kiếm (`bank.db`, `-wal`, `-shm`) và dựng lại một lần. | Nếu lần dựng lại cũng lỗi, dùng fallback `rg` dưới đây. |
| Search lỗi hoặc thoát với mã khác 0 | Báo lỗi thay vì trả kết quả search bình thường. | Tìm trực tiếp trong `knowledge/` bằng `rg -i`, rồi mở file tìm được. |

Với câu hỏi tiếng Việt trộn tiếng Anh, phần FTS chỉ dùng các từ tiếng Anh; câu hoàn toàn tiếng Việt cần semantic search.
Vì vậy khi chỉ còn FTS, hãy dịch từ tìm kiếm sang tiếng Anh.

Ollama tạo embedding trên máy local; nếu `OLLAMA_HOST` không phải địa chỉ loopback, search không gửi nội dung note đến host đó và chuyển sang `fts-only`.
Khi index đang bận, search có thể cảnh báo và dùng index hiện có, nên thay đổi mới có thể chưa xuất hiện trong lần đó.

Ví dụ fallback theo protocol, với `terms` là từ cần tìm:

```sh
rg -i 'terms' \
  "${MEMORY_BANK:-$HOME/bank}/knowledge"
```

!!! warning "Lưu ý khi dùng fallback `rg` hoặc thiếu bank"
    `rg` tìm trực tiếp trong file nên không có xếp hạng semantic và có thể tìm thấy nội dung đã đánh dấu `invalid_at`; hãy kiểm tra các dấu `invalid_at` trước khi dựa vào kết quả.
    Nếu bank không tồn tại, cần khôi phục hoặc chọn đúng bank trước khi tìm trong các file của bank.

## Ví dụ: tìm kiếm và đi theo chuỗi fallback

=== "1. Tìm mặc định (hybrid)"

    Chạy tìm kiếm kết hợp FTS5 và semantic embedding với mặc định tối đa 5 kết quả:

    ```sh
    node bin/bank.mjs search "guard fail open"
    ```

=== "2. Mở note và kiểm chứng `source`"

    Đọc đường dẫn note và `via` (`fts+sem`, `fts` hoặc `sem`) từ kết quả, rồi mở file Markdown để kiểm chứng dòng `source:` của từng fact thay vì chỉ đọc trích đoạn.

=== "3. Xử lý khi rơi về `fts-only`"

    Nếu output hiện `# mode: fts-only (...)` (ví dụ Ollama tắt hoặc `OLLAMA_HOST` không phải loopback) và truy vấn ban đầu bằng tiếng Việt, đổi sang từ khóa tiếng Anh:

    ```sh
    node bin/bank.mjs search "guard timeout" --fts-only
    ```

=== "4. Fallback sang `rg -i` khi lỗi"

    Nếu `bank search` thoát mã `2` (ví dụ lỗi SQLite không dựng lại được), tìm trực tiếp trong `knowledge/` và lọc bỏ các dòng có `invalid_at`:

    ```sh
    rg -i 'guard' \
      "${MEMORY_BANK:-$HOME/bank}/knowledge"
    ```

=== "5. Dựng lại index (`--index`)"

    Khi thấy `partial index` và Ollama đã chạy lại trên máy local, cập nhật toàn bộ embedding một lượt:

    ```sh
    node bin/bank.mjs search --index
    ```

## Lệnh và phạm vi

| Lệnh | Tác dụng |
|---|---|
| `bank search <terms>` | Tìm kết hợp từ khóa và nghĩa nếu embedding khả dụng. |
| `bank search <terms> --k N` | Đổi số kết quả tối đa; `N` phải là số nguyên từ 1. |
| `bank search <terms> --fts-only` | Chỉ tìm theo từ khóa. |
| `bank search <terms> --sem-only` | Chỉ tìm theo nghĩa khi embedding khả dụng; nếu embedding lỗi, search chuyển sang FTS. Hit dưới ngưỡng `MIN_COS` bị loại. |
| `bank search <terms> --json` | Trả `mode`, `status` và `results` dạng JSON. |
| `bank search --index` | Cập nhật index và thử tạo embedding cho toàn bộ note, rồi in một dòng tóm tắt. |

??? info "Hành vi biên: `--k` sai, thiếu từ khóa và đồng bộ index"
    Nếu `--k` không hợp lệ, search cảnh báo và dùng giá trị mặc định.
    Nếu không có từ tìm kiếm dùng được, search in hướng dẫn sử dụng và thoát với mã `0`, không phải kết quả rỗng.
    Search bình thường cập nhật index cho các note thay đổi trước khi tìm; index là cache có thể tạo lại trong `.cache/bank.db`, còn file Markdown trong bank vẫn là nguồn dữ liệu.

!!! tip "Khác biệt giữa protocol và implementation hiện tại"
    Protocol mô tả `bank search --index` là cách duyệt note của `global` và dự án hiện tại, nhưng implementation hiện chạy cập nhật index và in số note cùng số chunk đã embed.
    Danh sách INDEX không còn được nạp tự động vào context ở `SessionStart` (chỉ adapter agy còn giữ) và `bank context index` cũng không rút gọn danh sách khi dài; xem [Memory Bank](memory-bank.md) để hiểu các scope.

## Thuật ngữ

Knowledge note
:   File Markdown trong `bank:knowledge/<scope>/` lưu các fact kèm `source:` và `summary:` để agent tra cứu và kiểm chứng.

FTS (Full-text search)
:   Tìm kiếm khớp từ khóa bằng SQLite FTS5 và tính điểm `bm25`.

Semantic search
:   Tìm kiếm theo nghĩa bằng embedding từ Ollama và độ tương đồng cosine (`cos`).

RRF (Reciprocal Rank Fusion)
:   Thuật toán gộp thứ hạng từ danh sách FTS và danh sách semantic thành một bảng xếp hạng chung.

`invalid_at`
:   Dấu hiệu trong frontmatter hoặc cuối dòng fact cho biết nội dung không còn đúng và bị loại khỏi kết quả `bank search`.

## Nguồn

- Đặc tả Search: `docs/spec/memory/README.md` (mục Search).
- Protocol tra cứu knowledge: `prompts/protocol/protocol.md` (mục Knowledge) và `prompts/protocol/knowledge.md`.
- Implementation search và index: `bin/feature/search.mjs:15-287`.
