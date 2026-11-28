# Search và retrieval

Retrieval là cách agent lấy thông tin từ bank khi cần trả lời hoặc làm việc.
`bank search` tìm các knowledge note, tức những file chứa fact và con trỏ tới nguồn thông tin.
Kết quả giúp agent chọn note để đọc và kiểm chứng nguồn, không thay thế việc đọc note.

## Nhìn nhanh

```mermaid
flowchart TD
    A["Bạn hỏi một điều về dự án hoặc hệ thống"] --> B["Agent tìm trong knowledge/"]
    B --> C["Khớp từ khóa<br/>FTS"]
    B --> D["Gần nghĩa<br/>semantic"]
    C --> E["Xếp hạng các note"]
    D --> E
    E --> F["Mở note và kiểm tra nguồn"]
```

Mặc định search kết hợp tìm theo từ khóa, gọi là full-text search hoặc FTS, với tìm theo nghĩa, gọi là semantic search.
Semantic search dùng embedding, một biểu diễn số của nội dung, để so sánh câu hỏi với note.
Search gộp thứ hạng từ hai cách tìm và trả về tối đa 5 note theo mặc định.
Khi agent cần đọc nhiều hơn số kết quả mặc định từ search hoặc `rg`, protocol yêu cầu một subagent tổng hợp và nêu nguồn.

## Tìm ở đâu cho đúng câu hỏi?

| Bạn muốn biết | Nguồn agent dùng |
|---|---|
| Điều gì đúng về một dự án, hệ thống hoặc entity | `bank search` tìm trong `knowledge/` của bank. |
| Việc gì đã xảy ra hoặc đang tiếp tục | `bank recent`, log, transcript hoặc backlog, tùy câu hỏi. |
| Agent cần hành xử thế nào | Rules được nạp vào context và Skills theo tình huống. |
| Hệ thống ngoài repo hiện tại | `rg -m1 '^summary:' knowledge/*/overview.md` trong bank để tìm overview của hệ thống đó. |
| Rule của dự án khác | Spec Search ghi là tìm bằng `rg`, không dùng `bank search`. |

Search tìm knowledge của các scope trong bank, không giới hạn ở dự án hiện tại.
Khi bạn nêu tên một dự án, repo, bảng, DAG hoặc entity khác, protocol yêu cầu agent tìm tên đó trước, rồi đọc `knowledge/<project>/overview.md` nếu có.
Nếu không tìm thấy gì, agent báo lại và hỏi bạn.
Với câu hỏi về công việc trước đây, protocol bắt đầu bằng `bank recent`, rồi theo nguồn từ log đến transcript và knowledge khi cần.

## Đọc kết quả search

Mỗi kết quả có đường dẫn note, `via`, chỉ số khớp, summary và một dòng trích đoạn.
Đường dẫn giúp mở toàn bộ note và các `source` của fact để kiểm chứng.
Summary và trích đoạn giúp chọn note, nhưng có thể không chứa đủ ngữ cảnh để trả lời.

| Trường | Ý nghĩa |
|---|---|
| `fts` | Note có trong danh sách khớp từ khóa. |
| `sem` | Note có trong danh sách khớp theo nghĩa. |
| `fts+sem` | Cả hai cách tìm đều đưa note vào danh sách ứng viên. |
| `bm25` hoặc `cos` | Chỉ số khớp từ khóa hoặc độ tương đồng theo nghĩa, không phải xác suất fact đúng. |

`# no matches` nghĩa là lần tìm đó không trả về note nào.
Kết quả rỗng không chứng minh thông tin không tồn tại, vì từ tìm kiếm, phạm vi và trạng thái index đều ảnh hưởng đến kết quả.
Thử tên khác hoặc từ khóa tiếng Anh, rồi kiểm tra nguồn phù hợp với câu hỏi.

Note có `invalid_at` trong frontmatter bị loại khỏi search.
Một dòng fact có `invalid_at:` cũng bị loại, dù file và nội dung gốc vẫn còn trong bank.
Nếu dùng `rg` để đọc file trực tiếp, kiểm tra các dấu `invalid_at` trước khi dựa vào kết quả.

## Khi semantic search hoặc index gặp lỗi

```mermaid
flowchart TD
    A["bank search"] --> B{"Embedding dùng được?"}
    B -->|"Có"| C["Hybrid: FTS + semantic"]
    B -->|"Lỗi, quá hạn,<br/>hoặc host không phải loopback"| D["fts-only<br/>vẫn trả kết quả"]
    D --> E["Dịch từ tìm sang tiếng Anh"]
    A --> F{"Search lỗi hoặc thoát khác 0?"}
    F -->|"Có"| G["Fallback: rg -i trong knowledge/"]
```

| Dấu hiệu | Search làm gì | Cách tiếp tục |
|---|---|---|
| `# mode: fts-only (...)` và cảnh báo embedding | Chuyển sang tìm từ khóa và vẫn có thể trả kết quả. | Dịch từ tìm kiếm sang tiếng Anh theo protocol. |
| `partial index` | Một số note chưa có embedding, nên kết quả semantic chưa đầy đủ. | Lần search sau thử tạo embedding còn thiếu; có thể chạy `bank search --index` để thử index lại. |
| Cảnh báo cache không ghi được | Dùng index trong bộ nhớ, không lưu lại cho lần sau. | Search vẫn hoạt động nhưng lần sau có thể chậm hơn. |
| Cache hỏng hoặc schema cũ | Xóa cache tìm kiếm có thể tạo lại và dựng lại một lần. | Nếu lần dựng lại cũng lỗi, dùng fallback `rg` dưới đây. |
| Search lỗi hoặc thoát với mã khác 0 | Báo lỗi thay vì trả kết quả search bình thường. | Tìm trực tiếp trong `knowledge/` bằng `rg -i`, rồi mở file tìm được. |

Với câu hỏi tiếng Việt trộn tiếng Anh, phần FTS chỉ dùng các từ tiếng Anh; câu hoàn toàn tiếng Việt cần semantic search.
Vì vậy khi chỉ còn FTS, hãy dịch từ tìm kiếm sang tiếng Anh.

Ollama tạo embedding trên máy local.
Nếu `OLLAMA_HOST` không phải địa chỉ loopback, search không gửi nội dung note đến host đó và chuyển sang FTS.
Khi index đang bận, search có thể cảnh báo và dùng index hiện có, nên thay đổi mới có thể chưa xuất hiện trong lần đó.

Ví dụ fallback theo protocol, với `terms` là từ cần tìm:

```sh
rg -i 'terms' \
  "${MEMORY_BANK:-$HOME/bank}/knowledge"
```

`rg` tìm trực tiếp trong file, nên không có xếp hạng semantic và có thể tìm thấy nội dung đã đánh dấu không còn hợp lệ.
Nếu bank không tồn tại, cần khôi phục hoặc chọn đúng bank trước khi tìm trong các file của bank.

## Lệnh và phạm vi

| Lệnh | Tác dụng |
|---|---|
| `bank search <terms>` | Tìm kết hợp từ khóa và nghĩa nếu embedding khả dụng. |
| `bank search <terms> --k N` | Đổi số kết quả tối đa; `N` phải là số nguyên từ 1. |
| `bank search <terms> --fts-only` | Chỉ tìm theo từ khóa. |
| `bank search <terms> --sem-only` | Chỉ tìm theo nghĩa khi embedding khả dụng; nếu embedding lỗi, search chuyển sang FTS. Hit dưới ngưỡng `MIN_COS` bị loại. |
| `bank search <terms> --json` | Trả `mode`, `status` và `results` dạng JSON. |
| `bank search --index` | Cập nhật index và thử tạo embedding cho toàn bộ note, rồi in một dòng tóm tắt. |

Nếu `--k` không hợp lệ, search cảnh báo và dùng giá trị mặc định.
Nếu không có từ tìm kiếm dùng được, search in hướng dẫn sử dụng và thoát với mã 0, không phải kết quả rỗng.
Search bình thường cập nhật index cho các note thay đổi trước khi tìm.
Index là cache có thể tạo lại trong `.cache/bank.db`; file Markdown trong bank vẫn là nguồn dữ liệu.

Protocol mô tả `bank search --index` là cách duyệt note của `global` và dự án hiện tại, nhưng implementation hiện chạy cập nhật index và in số note cùng số chunk đã embed.
Danh sách INDEX không còn được nạp tự động vào context ở `SessionStart` (chỉ adapter agy còn giữ) và `bank context index` cũng không rút gọn danh sách khi dài; xem [Memory Bank](memory-bank.md) để hiểu các scope.

Chi tiết có thẩm quyền nằm ở `docs/spec/memory/README.md` mục Search, `prompts/protocol/protocol.md` mục Knowledge và `prompts/protocol/knowledge.md`.
