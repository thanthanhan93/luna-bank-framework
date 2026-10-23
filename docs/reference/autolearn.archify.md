# Autolearn biến một cuộc hội thoại thành memory bằng cơ chế nào? {#autolearn}

Autolearn là một **đường ghi bất đồng bộ sau khi đã trả lời**: gom transcript, nhờ một session tạm trích fact dạng JSON, rồi gộp vào kho bằng cách củng cố fact trùng và để fact không dùng mờ dần.

- Nó chỉ chạy khi session rảnh, không bao giờ làm chậm câu trả lời.[](source:ml)
- Đơn vị học là fact `{content, scope, type, tags}`, không phải cả đoạn hội thoại.[](source:ma)
- Fact lặp lại được củng cố bằng EMA thay vì nhân bản. Fact không dùng giảm trọng số theo hàm mũ và bị xóa khi dưới ngưỡng.[](source:ma)
- Docs nguồn **không cho** hằng số nào (alpha, lambda, ngưỡng, chu kỳ), nên phần tham số phải tự quyết.

@answer scope="Mức cơ chế từ docs. Công thức ở panel vòng đời là dạng chuẩn để học, không phải giá trị của hệ thống nguồn"
@meta locale=en
@source ma title="Memory and autolearn" path=docs/virtual-colleague/memory-autolearn.md lines=67:123
@source ml title="Message lifecycle" path=docs/virtual-colleague/message-lifecycle.md lines=122:132
@source mod title="Modules" path=docs/virtual-colleague/modules.md lines=129:138
@source pl title="Plugins" path=docs/virtual-colleague/plugins.md lines=44:66

## Autolearn được kích hoạt khi nào và có những chốt chặn nào? {#trigger}

| Mục | Cơ chế | Nguồn |
| --- | --- | --- |
| Cờ bật | `AUTOLEARN_ENABLED`, mặc định **tắt** | `memory-autolearn.md:120` |
| Khi tắt | Vẫn đọc `MEMORY.md` nếu có repo memory, không trích xuất, không lưu fact mới | `memory-autolearn.md:121-123` |
| Gom | Transcript được thu trong lúc hội thoại | `memory-autolearn.md:76, 112` |
| Kích hoạt | Session chuyển `idle`, transcript vào hàng đợi sau khi câu trả lời đã chốt | `message-lifecycle.md:128-131` |
| Xử lý | Một vòng quét định kỳ rút hàng đợi, thêm một hook khi session bị đuổi khỏi bộ nhớ | `memory-autolearn.md:113` |
| Chặn câu trả lời? | **Không**. Việc đọc memory trước khi gọi model thì có chặn | `message-lifecycle.md:131` |
| Phiên trích xuất | Chạy trong một session riêng, thẻ trạng thái của UI bị tắt cho loại session này | `plugins.md:48` |

## Đường ghi chạy từng bước ra sao? {#write-path}

@sequence id=autolearn-write title="Đường ghi của autolearn"
| actor user | Người dùng | external |
| actor conv | Session hội thoại | backend |
| actor orch | Autolearn | backend |
| actor ext | Session trích xuất | backend |
| actor vec | Vector store | database |
| actor mem | Repo markdown | database |
| actor gr | SQLite graph | database |
| phase | Gom |
| conv | orch | transcript gom dần |
| conv | orch | session.idle: xếp hàng | dashed |
| phase | Trích xuất (bất đồng bộ) |
| orch | ext | prompt trích xuất + transcript | emphasis |
| ext | orch | mảng JSON fact | return |
| phase | Gộp |
| orch | vec | fact này đã có chưa |
| orch | vec | củng cố EMA hoặc thêm mới | emphasis |
| orch | mem | ghi markdown |
| orch | gr | tìm cạnh quan hệ |
| phase | Phản hồi và tắt |
| user | orch | thumbs up hoặc down |
| orch | mem | ghi fact preference |
| orch | mem | flush hàng đợi khi tắt êm | dashed |

@callout id=order-caveat level=note title="Thứ tự ghi là minh họa"
| Docs nói fact được ghi vào markdown và ChromaDB, nhưng không nêu thứ tự giữa hai kho và không nêu tính nguyên tử. Thứ tự trong sơ đồ chỉ để đọc cho dễ. |

| Bước | Docs nói gì | Docs im lặng |
| --- | --- | --- |
| Gom | Transcript thu trong lúc hội thoại. Có "transcript types" trong module kiểu dữ liệu | Trường, giới hạn kích thước, cách cắt |
| Xếp hàng và quét | Orchestrator xếp hàng, vòng quét nền rút hàng đợi, hook đuổi session cũng kích hoạt | Chu kỳ quét, ngưỡng "rảnh", giới hạn hàng đợi, retry và backoff |
| Trích xuất | Session tạm chạy prompt trích xuất, trả mảng JSON, mỗi fact có scope, type, tags | Nội dung prompt, model dùng, giá trị cho phép của `type`, kiểm tra hợp lệ của `scope` |
| Khử trùng lặp | "Fact được khử trùng lặp và củng cố" | Cách đo "cùng một fact" và ngưỡng |
| Củng cố | Fact lặp làm mạnh memory cũ bằng EMA, không tạo bản sao | Công thức, alpha, trọng số ban đầu |
| Ghi | Markdown ở Git cộng ChromaDB. Cạnh, FTS và bulletin ở SQLite | Thứ tự, tính nguyên tử, xử lý khi một kho lỗi |
| Phản hồi | Reaction thumbs thành fact preference | Fact đó thuộc scope và type nào |
| Tắt êm | Flush hàng đợi để lần deploy không làm mất điều vừa học | Thời hạn, và điều gì xảy ra khi crash không êm |

Nguồn: `memory-autolearn.md:67-123`, `message-lifecycle.md:128-132`, `modules.md:129-138`.[](source:ma)

## Một fact sống và chết như thế nào? {#fact-lifecycle}

@workflow id=fact-states title="Vòng đời một fact"
| lane birth | Sinh ra |
| lane live | Sống |
| lane end | Kết thúc |
| transcript | Transcript trong hàng đợi | external | birth |
| extract | Trích fact | backend | birth |
| same | Đã có fact này? | backend | birth |
| reinforce | Củng cố trọng số | backend | live |
| insert | Thêm fact mới | backend | live |
| recall | Được truy xuất | backend | live |
| decay | Mờ dần theo thời gian | backend | live |
| prune | Dưới ngưỡng? | backend | end |
| drop | Xóa khỏi kho | backend | end |
| transcript > extract | |
| extract > same | |
| same > reinforce | có |
| same > insert | không |
| reinforce > recall | |
| insert > recall | |
| recall > decay | |
| decay > prune | |
| prune > drop | có | emphasis |

| Cơ chế | Điều docs nói | Dạng chuẩn để học (không phải hằng số của nguồn) |
| --- | --- | --- |
| Củng cố | Fact lặp làm mạnh memory cũ bằng EMA | `w_mới = (1 - a) * w_cũ + a * tín_hiệu`, với `a` nằm trong khoảng 0 đến 1 |
| Mờ dần | "Fact không dùng mất độ liên quan theo thời gian (lambda mũ)" | `w * exp(-lambda * dt)`. Docs nói việc này áp lúc truy vấn để tính điểm. Không rõ trọng số lưu có giảm theo không |
| Ưu tiên khi xếp hạng | Fact mới và đã củng cố xếp cao hơn (recency boost) | Cộng thêm điểm theo độ mới, công thức không nêu |
| Cắt tỉa | Fact dưới ngưỡng trọng số bị xóa. `vector_store` đảm nhận | Chạy khi nào: không nêu |
| Cạnh quan hệ | Tự phát hiện, kiểu `RELATED_TO` | Thuật toán và lịch: không nêu |

Nguồn: `memory-autolearn.md:84-102`.[](source:ma)

## Một fact trông ra sao và thuộc phạm vi nào? {#fact-shape}

@facts id=fact-fields
| `content` | Nội dung fact |
| `scope` | Một trong bốn: Global, Team, Channel, User |
| `type` | Có trong schema, **docs không liệt kê giá trị**. Chỉ nhắc "preference" cho fact sinh từ feedback |
| `tags` | Danh sách nhãn, từ vựng không nêu |

Bốn scope gắn với bốn file `MEMORY.md`. Quy tắc ưu tiên hay cô lập giữa các scope: docs im lặng. Bulletin chỉ được tiêm cho scope global và team.

Ngoài đường tự động còn một đường ghi do model chủ động: bốn tool `memory_read`, `memory_write`, `memory_search`, `memory_list` chạy thẳng trên repo markdown. Docs không nói đường này có phụ thuộc `AUTOLEARN_ENABLED` hay không, và cũng không nói hai đường đọc (bot nạp memory, model gọi tool) giữ nhất quán thế nào.

Nguồn: `memory-autolearn.md:37-44, 79`, `plugins.md:62-66`.[](source:pl)

## Điều gì đã rõ và điều gì còn bỏ trống? {#known-unknown}

| Nhóm | Đã nêu | Bỏ trống |
| --- | --- | --- |
| Mặc định | Cờ tắt. Bulletin tối đa 150 từ. Đồng bộ lại mỗi giờ. Bốn scope | Gần như mọi hằng số khác |
| Trích xuất | Dạng đầu ra JSON | Prompt, model, nhiệt độ, kiểm tra hợp lệ |
| Chất lượng | Củng cố, mờ dần, cắt tỉa tồn tại | Công thức, ngưỡng, độ tương đồng khi khử trùng lặp |
| Độ bền | Flush khi tắt êm | Crash không êm: hàng đợi chưa xử lý mất hay còn |
| An toàn | Cờ bật, thẻ UI tắt cho session học | Loại session học ra khỏi chính việc học, quyền riêng tư theo scope, giới hạn tốc độ |

## Khi tự xây cơ chế học, bạn phải quyết định những gì? {#decisions}

- [ ] Chọn đơn vị học: fact có cấu trúc (nội dung, phạm vi, loại, nhãn) thay vì lưu nguyên transcript.
- [ ] Chọn thời điểm kích hoạt sau khi đã trả lời (rảnh, bị đuổi, tắt êm) và một bộ quét nền, để việc học không làm chậm người dùng.
- [ ] Quy định "hai fact là một": thước đo tương đồng và ngưỡng. Đây là quyết định chất lượng quan trọng nhất và docs nguồn không cho đáp án.
- [ ] Chọn hằng số cho củng cố, mờ dần và cắt tỉa, kèm cách đo xem chúng có làm trôi chất lượng không.
- [ ] Chọn thứ tự ghi giữa kho gốc và kho chỉ mục, và cách dựng lại chỉ mục nếu lệch.
- [ ] Quyết định điều xảy ra với hàng đợi khi crash, và có flush khi tắt êm hay không.
- [ ] Loại chính session học khỏi việc học, nếu không hệ thống sẽ học từ prompt trích xuất của nó.
- [ ] Quyết định phản hồi của người dùng thành fact loại nào, phạm vi nào.
