# Kho memory được ghi và truy xuất theo logic nào? {#memory-stores}

Memory là **một kho gốc bằng markdown trong Git cộng hai chỉ mục dẫn xuất** (vector và SQLite), và mỗi message đọc cả ba theo một chuỗi cố định trước khi gọi model.

- Chỉ repo markdown là nguồn gốc. ChromaDB và SQLite graph là chỉ mục dẫn xuất, được đồng bộ lại mỗi giờ để không lệch.[](source:ma)
- Đọc là đường chặn: nạp file theo scope, lấy top-K theo ngữ nghĩa, thêm bản tóm tắt ngắn (bulletin) rồi mới gọi model.[](source:ml)
- Ghi là đường bất đồng bộ (autolearn) cộng một đường do model tự gọi tool.[](source:pl)
- Docs nguồn không nêu K, công thức điểm, TTL hay cách khôi phục chỉ mục, nên các tham số đó phải tự quyết.

@answer scope="Mức cơ chế từ docs. Trường của bản ghi trong ChromaDB và SQLite là suy luận, docs không nêu"
@meta locale=en
@source ma title="Memory and autolearn" path=docs/virtual-colleague/memory-autolearn.md lines=7:123
@source ml title="Message lifecycle" path=docs/virtual-colleague/message-lifecycle.md lines=71:80
@source mod title="Modules" path=docs/virtual-colleague/modules.md lines=123:138
@source pl title="Plugins" path=docs/virtual-colleague/plugins.md lines=62:66
@source sch title="Scheduler" path=docs/virtual-colleague/scheduler.md lines=53:55

## Mỗi kho giữ gì và ai ghi, ai đọc? {#store-table}

| Kho | Công nghệ | Bản ghi | Ai ghi | Ai đọc | Gốc hay dẫn xuất |
| --- | --- | --- | --- | --- | --- |
| Repo memory | Git, một `MEMORY.md` mỗi scope | Markdown, trường từng bản ghi: docs im lặng | Autolearn, tool `memory_write`, con người qua PR | Bước đọc persistent, các tool `memory_*` | **Gốc** |
| Vector store | ChromaDB cục bộ mỗi bot, model embedding ONNX có sẵn | Embedding cộng fact (trường là suy luận: nội dung, scope, type, tags, trọng số, thời gian) | `memory_store` và autolearn | Truy vấn ngữ nghĩa. Củng cố và cắt tỉa cũng ở đây | Dẫn xuất |
| Graph, FTS, bulletin | SQLite: cạnh `RELATED_TO`, chỉ mục FTS5, bản tóm tắt cache | Cạnh, văn bản được lập chỉ mục, bulletin | `memory_graph`, `memory_bulletin` | Tìm kiếm lai, tiêm bulletin | Dẫn xuất |
| Trạng thái thread | SQLite `state_store` | thread sang session, câu hỏi chờ, thread bị loại | Bot | Bot khi khởi động lại | Vận hành, không phải memory |
| Lịch | `schedules/jobs.json` và `heartbeats.json` trong cùng repo memory | JSON job | API nội bộ của scheduler | Vòng tick của scheduler | Git |

Nguồn: `memory-autolearn.md:24-33`, `modules.md:123-138`, `scheduler.md:53-55`.[](source:mod)

## Các kho liên hệ với nhau ra sao? {#store-links}

@architecture id=store-diagram title="Kho gốc, chỉ mục và đường đi của dữ liệu"
| people | Con người | external |
| learn | Autolearn | backend |
| tools | Tool memory của model | backend |
| read | Bước truy xuất | backend |
| truth | Repo markdown | database |
| vec | Vector store | database |
| gr | SQLite graph và FTS | database |
| people > truth | sửa qua PR |
| learn > truth | ghi fact | emphasis |
| learn > vec | thêm, củng cố | emphasis |
| learn > gr | cạnh quan hệ |
| tools > truth | đọc, ghi |
| truth > vec | đồng bộ mỗi giờ | dashed |
| read > truth | file theo scope |
| read > vec | top-K |
| read > gr | FTS, bulletin |

@callout id=sync-direction level=open-question title="Hướng đồng bộ"
| Docs nói hai kho được đồng bộ lại mỗi giờ "để không bao giờ lệch", và sơ đồ nguồn vẽ mũi tên hai chiều. Docs không nói đồng bộ là dựng lại từ markdown hay so sánh hai phía, và không nêu cách xử lý khi hai phía mâu thuẫn. Sơ đồ trên vẽ chiều từ kho gốc sang chỉ mục vì đó là chiều hợp với vai trò "gốc", nhưng đây là suy luận. |

## Truy xuất chạy qua những bước nào? {#retrieval}

@workflow id=retrieval-flow title="Chuỗi truy xuất trước mỗi lần gọi model"
| msg | Message qua gate | external |
| team | Tra team | backend |
| files | Đọc file theo scope | database |
| sem | Top-K ngữ nghĩa | database |
| bul | Bulletin | database |
| wrap | Gói tag và context | backend |
| model | Gọi model | external |
| msg > team | |
| team > files | |
| files > sem | |
| sem > bul | |
| bul > wrap | |
| wrap > model | emphasis |

| Bước | Cơ chế | Docs im lặng |
| --- | --- | --- |
| Tra team | Map email sang team qua service catalogue, có circuit breaker | Cache và TTL |
| Đọc file theo scope | Nạp nguyên văn `MEMORY.md` của Global, Team, Channel, User, bọc trong tag scope | Tên tag |
| Top-K ngữ nghĩa | Lấy fact gần nhất theo độ tương đồng vector, điểm = tương đồng, có mờ dần theo thời gian và cộng điểm độ mới, nên fact mới và đã củng cố lên trước | Model embedding cụ thể, thước đo, K, công thức |
| Bulletin | Bản tóm tắt tối đa 150 từ về fact hàng đầu của mỗi scope, cache theo TTL và vô hiệu khi số fact đổi | Ai tổng hợp, TTL, ngưỡng thay đổi, khóa cache |
| Gói | Văn bản người dùng bọc trong `<session-context>` và `<message>`, kèm channel, user, thread, attribution | Thứ tự giữa fact ngữ nghĩa và bulletin, định dạng bọc |

Nguồn: `message-lifecycle.md:71-80`, `memory-autolearn.md:56-63`.[](source:ml)

## Tìm kiếm lai kết hợp những tín hiệu nào? {#hybrid}

| Tín hiệu | Cơ chế | Vai trò điển hình (kiến thức chung, không phải từ docs) |
| --- | --- | --- |
| Vector | ChromaDB, độ tương đồng embedding | Bắt ý nghĩa dù khác từ ngữ |
| FTS5 | Chỉ mục từ khóa trong SQLite | Bắt tên riêng, mã, thuật ngữ chính xác |
| Đồ thị | Mở rộng theo cạnh fact liên quan | Kéo thêm fact liên quan mà truy vấn không nhắc tới |

Docs nêu ba tín hiệu nhưng không nêu cách trộn (ví dụ hợp nhất theo thứ hạng hay theo trọng số), số bước nhảy trên đồ thị, và đường làm giàu prompt mỗi message dùng tìm kiếm lai hay chỉ vector. Một chỗ nói làm giàu dùng độ tương đồng vector, chỗ khác mô tả tìm kiếm lai chung chung.

Nguồn: `memory-autolearn.md:59, 104-108`.[](source:ma)

## Scope nào chứa gì và cô lập ra sao? {#scopes}

| Scope | Ý nghĩa | File | Được tiêm bulletin? |
| --- | --- | --- | --- |
| Global | Toàn tổ chức, mọi người dùng | `MEMORY.md` toàn cục | Có |
| Team | Phân giải qua service catalogue | `MEMORY.md` của team | Có |
| Channel | Một kênh | `MEMORY.md` của kênh | Docs không nói (suy ra là không) |
| User | Ví dụ sở thích cá nhân | `MEMORY.md` của người dùng | Docs không nói (suy ra là không) |

Docs không nêu quy tắc ưu tiên, ghi đè hay cô lập giữa các scope. Đây là điểm phải tự thiết kế.

Nguồn: `memory-autolearn.md:37-44, 61-63`.[](source:ma)

## Mỗi message đọc và ghi những gì? {#rw-matrix}

| Thời điểm | Đọc | Ghi | Chặn câu trả lời? |
| --- | --- | --- | --- |
| Trước khi gọi model | Repo (file theo scope), vector store, bulletin cache, SQLite graph và FTS | Không | **Có** |
| Trong lúc model chạy | Tool `memory_read`, `memory_search`, `memory_list` theo ý model | Tool `memory_write` theo ý model | Nằm trong lượt của model |
| Sau khi session rảnh | Không | Autolearn: repo, vector store, cạnh graph | **Không** |
| Khi có thumbs | Không | Fact preference | Không |
| Mỗi giờ | Cả hai phía | Đồng bộ repo và vector store | Không |
| Khi tắt êm | Không | Flush hàng đợi học | Không |

Nguồn: `memory-autolearn.md:56-123`, `message-lifecycle.md:128-132`, `plugins.md:62-66`.[](source:ma)

@callout id=store-gaps level=open-question title="Docs không nêu"
| Cấu trúc bản ghi của từng kho, khóa cache của bulletin, và cách khôi phục khi một chỉ mục hỏng. |
| Thứ tự ghi giữa repo và vector store, và xử lý khi chỉ một bên ghi thành công. |
| Giữ nhất quán giữa bước nạp memory của bot và các tool `memory_*` của model, vì đây là hai đường đọc tách biệt. |
| Cơ chế commit vào repo (gom lô hay PR). Plugin chỉ nhắc tới một cache SHA trong RAM. |

## Khi tự thiết kế hệ memory, bạn phải chốt những gì? {#design-checks}

- [ ] Chọn một kho gốc có thể sửa bằng tay và có lịch sử (ở đây là markdown trong Git), và coi mọi chỉ mục khác là dẫn xuất dựng lại được.
- [ ] Viết rõ quy trình dựng lại chỉ mục từ kho gốc, và chu kỳ đồng bộ. Docs nguồn bỏ trống phần này.
- [ ] Chọn danh sách scope và quy tắc ưu tiên, cô lập giữa chúng trước khi viết code truy xuất.
- [ ] Chọn cách xếp hạng: thước đo tương đồng, K, mờ dần theo thời gian, cộng điểm độ mới, và cách trộn các tín hiệu nếu dùng tìm kiếm lai.
- [ ] Đặt ngân sách token cố định cho phần memory trong prompt (bulletin có trần 150 từ ở đây), và chọn thứ tự các lớp.
- [ ] Quyết định bản tóm tắt do ai tạo, cache theo khóa nào, và khi nào vô hiệu.
- [ ] Quyết định ghi vào nhiều kho theo thứ tự nào và điều gì xảy ra khi một bước lỗi giữa chừng.
- [ ] Tách trạng thái vận hành (thread, câu hỏi chờ) khỏi memory dài hạn.
