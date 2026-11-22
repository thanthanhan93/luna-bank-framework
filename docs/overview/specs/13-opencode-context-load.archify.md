# opencode nạp context từ bank vào main và subagent như thế nào? {#opencode-context-load}

Main session nhận đủ sáu phần của bank **một lần mỗi phiên**. Child session chỉ nhận rules (kể cả global) và skill project, cộng một guard ở request đầu.[](source:bank-js)

- Hook `context` của adapter dựng text một lần, cache trong `sys`, rồi đẩy lại vào system prompt ở mọi request.[](source:bank-js)
- Child là phiên có `parentID`, hoặc tiến trình có dấu Orca dispatch. Nó chỉ chạy `context subagent --cli opencode`.[](source:bank-js)
- Skill global không đi qua inject của bank. `skills-sync` tạo symlink trong `~/.claude/skills`, và harness liệt kê chúng.[](source:skills-sync)

@answer scope="opencode · chỉ context từ bank (rules, skills, knowledge, work) · bỏ qua AGENTS.md và mặc định của harness"
@meta locale=en
@source bank-js title="adapters/opencode/bank.js" path=adapters/opencode/bank.js lines=128:166
@source context-mjs title="bin/feature/context.mjs: subagent policy" path=bin/feature/context.mjs lines=204:221
@source switch-mjs title="bin/entity/context-switch.mjs" path=bin/entity/context-switch.mjs lines=8:8
@source skills-sync title="bin/feature/skills-sync.mjs" path=bin/feature/skills-sync.mjs lines=72:78
@source adapters-md title="docs/spec/memory/adapters.md" path=docs/spec/memory/adapters.md lines=82:82
@source bank-js-turn title="adapters/opencode/bank.js: context-check cuối lượt" path=adapters/opencode/bank.js lines=262:280

## Phần nào của bank vào main, phần nào vào child? {#matrix}

| Phần của bank | Main session | Child session |
| --- | --- | --- |
| Glossary, protocol | Có {good:context glossary, protocol} | Không |
| Rules project + global | Có {good:context rules --global} | Có {good:trong context subagent} |
| Works: claimed item, backlog, logs | Có | Không |
| INDEX knowledge | Có, dòng đếm và lệnh `bank search` | Không |
| Skill project (learned) | Có {good:context skills} | Có {good:nối sau rules} |
| Skill global (learned) | Qua danh sách skill của harness | Có, cùng danh sách với main {good:đã probe} |
| Guard `subagent-start` | Không | Có, chỉ ở request đầu của child |

Glossary, protocol, works và INDEX không bao giờ vào child: `SUBAGENT_SWITCHABLE` chỉ chứa `rules` và `skills`.[](source:switch-mjs)

## Hai đường nạp tách nhau như thế nào? {#paths}

@architecture id=opencode-paths title="Đường nạp context của bank trong opencode"
| bankcli | bank context ... | backend | source:bank-js |
| ctxhook | Hook context của adapter | backend | source:bank-js |
| sync | skills-sync | backend | source:skills-sync |
| harness | Danh sách skill của harness | external |
| main | Main session | frontend |
| child | Child session | frontend |
| bankcli > ctxhook | text các phần |
| ctxhook > main | 6 phần |
| ctxhook > child | rules + skill project | emphasis |
| sync > harness | symlink skill global | dashed |
| harness > main | danh sách skill | dashed |
| harness > child | skill global, cùng danh sách | dashed |

@steps id=opencode-path-steps
| hook | Hook context của adapter | Chạy ở request đầu của mỗi phiên. Hỏi phiên có `parentID` không, rồi chọn bộ lệnh. | opencode-paths | ctxhook |
| main | Main session | Gọi sáu lệnh `context` song song, cộng `skills-sync`. Output của `skills-sync` bị bỏ. | opencode-paths | main |
| child | Child session | Gọi một lệnh `context subagent --cli opencode`. Bỏ qua `skills-sync`. | opencode-paths | child |
| skills | Danh sách skill của harness | Skill global đến từ symlink trong `~/.claude/skills`, không từ inject. | opencode-paths | harness |

## Khi nào text được nạp lại? {#moments}

| Thời điểm | Điều xảy ra | Áp dụng cho |
| --- | --- | --- |
| Request đầu của phiên | Dựng text và cache trong `sys` | Main và child |
| Mỗi request sau đó | Đẩy lại text đã cache, không đọc lại bank | Main và child |
| Sau compaction | Xóa cache `sys`, request kế dựng lại | Main và child |
| Request đầu của child | Inject guard `subagent-start`, đánh dấu trước khi gọi | Chỉ child |
| Mỗi prompt | Guard `prompt-submit` có thể nối text vào prompt | Main và child |
| Sau mỗi tool thành công | Guard `after-tool` thêm text vào kết quả tool | Main và child |
| Cuối mỗi lượt | `context-check` có thể thêm cảnh báo token hoặc nudge, đẩy vào system prompt ở lượt kế | Chỉ main |
| `context off\|on` | Có hiệu lực ở phiên hoặc child kế tiếp | Theo nhóm main hoặc subagent |

Guard `subagent-start` không lặp lại sau compaction, vì `subStarted` không bị xóa.[](source:bank-js) Cảnh báo của `context-check` chỉ sống một lượt: lượt sau thay hoặc xóa nó.[](source:bank-js-turn)

@callout id=probe level=note title="Đã probe: child nhận danh sách skill của harness, không qua inject của bank"
| Ba probe `opencode run` gọi tool `subagent` trong checkout bank. Child có `parentID`. Cả ba mẫu báo thấy 89 skill gồm skill global, khối skill project và "# Bank rules". Main khớp child ở mọi cột.
| Probe cách ly dùng `HOME` tạm, ở thư mục ngoài project bank. Opencode đọc `$HOME/.claude/skills` và theo symlink của từng mục. Một symlink `settle-decision` làm số skill tăng từ 8 lên 9, như một bản copy thật. Trỏ `HOME/.claude` về `~/.claude` thật cho 78 skill, gồm `settle-decision` và `redesign`.
| Inject của bank không thể là nguồn. `context skills` chỉ in skill project, và thư mục probe không phải project bank.
| Với `HOME/bank` có mặt, `skills-sync` tạo 18 symlink trong HOME tạm. Chạy hai run liên tiếp trong cùng một HOME tạm. Run 1 thấy 8 skill và không thấy skill global. Run 2 thấy 26 skill, gồm cả ba skill global được hỏi. Vậy lần chạy đầu trong một HOME mới không thấy link vừa tạo; từ lần sau thì thấy.[](source:skills-sync)

@callout id=unverified level=open-question title="Còn mở"
| Mọi kết quả là model tự báo, mỗi điều kiện chạy 2 lần. Source scanner (binary opencode 2.2.6) theo symlink bằng `stat`, quét lại khi file đổi, nhưng probe cho thấy lần chạy đầu vẫn không thấy link do `skills-sync` vừa tạo. Cơ chế chính xác (watcher chậm hơn lần quét đầu) chưa được tách ra. Kết quả "symlink không được nhận" trước đó là trường hợp lần chạy đầu này, không phải lỗi probe.

```bash title="Kiểm lại phần đã chạy được"
bank context status
bank context subagent --cli opencode | grep -n '^# '
```

- [ ] Chạy lại với HOME tạm đã có sẵn link từ trước, để tách "link tạo quá muộn" khỏi "watcher chưa kịp rescan".
