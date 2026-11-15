# Claude Code nạp context từ bank vào main và subagent như thế nào? {#claude-context-load}

Main session nhận context từ các hook **SessionStart**. Subagent chỉ nhận rules và skill project từ một hook **SubagentStart**, cộng guard của nó.[](source:hooks-json)

- Glossary, protocol và INDEX chạy ở `startup|clear|compact`. Rules, works, skills và `skills-sync` chạy ở `startup|resume|clear|compact|fork`.[](source:hooks-json)
- Hook SubagentStart không có matcher: mọi loại subagent nhận cùng một inject.[](source:hooks-json)
- Rules global và skill global không đi qua hook. Harness nạp chúng từ symlink `~/.claude/rules/bank` và `~/.claude/skills`, cho cả main lẫn subagent.[](source:setup-mjs)[](source:skills-sync)

@answer scope="Claude Code · chỉ context từ bank (rules, skills, knowledge, work) · bỏ qua CLAUDE.md và mặc định của harness"
@meta locale=en
@source hooks-json title="hooks/hooks.json" path=hooks/hooks.json lines=3:113
@source context-mjs title="bin/feature/context.mjs: subagent policy" path=bin/feature/context.mjs lines=204:221
@source switch-mjs title="bin/entity/context-switch.mjs" path=bin/entity/context-switch.mjs lines=8:8
@source setup-mjs title="bin/feature/setup.mjs: link rules" path=bin/feature/setup.mjs lines=148:148
@source skills-sync title="bin/feature/skills-sync.mjs: global and project pass" path=bin/feature/skills-sync.mjs lines=56:79
@source adapters-md title="docs/spec/memory/adapters.md" path=docs/spec/memory/adapters.md lines=82:83

## Phần nào của bank vào main, phần nào vào subagent? {#matrix}

| Phần của bank | Main session | Subagent |
| --- | --- | --- |
| Glossary, protocol | Có {good:SessionStart} | Không |
| INDEX knowledge | Có; quá 120 dòng thì global thu về một dòng | Không |
| Rules project | Có {good:context rules} | Có {good:SubagentStart} |
| Rules global | Qua symlink `~/.claude/rules/bank` | Có, cùng symlink {good:đã probe} |
| Works: claimed item, backlog | Có {good:context works} | Không |
| Skill project (learned) | Có, tối đa 40 dòng; `skills-sync` còn link vào `.claude/skills` của checkout | Có, bị bỏ nếu quá cap |
| Skill global và framework | `skills-sync --hook` rồi harness liệt kê | Có, qua `~/.claude/skills`, chỉ hiện tên {good:đã probe} |
| Guard `subagent-start` | Không | Có |

Glossary, protocol, INDEX, works và skills bị cắt ở `OUT_MAX` (10000 ký tự) kèm dấu `[truncated to output cap]`. Rules không bị cắt giữa chừng: rule vượt cap được liệt kê theo path. Khi rules cộng skills của subagent vượt cap, skills bị bỏ, kèm một cảnh báo stderr.[](source:context-mjs)

## Hai đường nạp tách nhau như thế nào? {#paths}

@architecture id=claude-paths title="Đường nạp context của bank trong Claude Code"
| sstart | Hook SessionStart | backend | source:hooks-json |
| substart | Hook SubagentStart | backend | source:hooks-json |
| symlink | Symlink rules/bank | backend | source:setup-mjs |
| harness | Danh sách skill của harness | external |
| main | Main session | frontend |
| sub | Subagent | frontend |
| sstart > main | glossary, protocol, INDEX, rules, works, skills | emphasis |
| substart > sub | rules + skill project | emphasis |
| symlink > main | rules global | dashed |
| symlink > sub | rules global | dashed |
| harness > main | skill global | dashed |
| harness > sub | skill global | dashed |

@steps id=claude-path-steps
| sstart | Hook SessionStart | Ba nhóm: glossary, protocol, INDEX; rules, works, skills; rồi `skills-sync --hook` và các job nền. `skills-sync` trả `reloadSkills` khi checkout có link skill project. | claude-paths | sstart |
| substart | Hook SubagentStart | Chạy `context subagent --cli claude`, trả JSON `additionalContext`. | claude-paths | substart |
| symlink | Symlink rules/bank | `bank setup` trỏ `~/.claude/rules/bank` tới `rules/global`. Hook không in rules global; harness nạp chúng cho cả subagent. | claude-paths | symlink |

## Khi nào text được nạp lại? {#moments}

| Thời điểm | Điều xảy ra | Áp dụng cho |
| --- | --- | --- |
| `startup`, `clear`, `compact` | Nạp glossary, protocol, INDEX | Main |
| `startup`, `resume`, `clear`, `compact`, `fork` | Nạp rules, works, skills, chạy `skills-sync` | Main |
| Subagent khởi động | Một inject JSON, cùng nội dung cho mọi loại subagent | Subagent |
| UserPromptSubmit, Stop, PreCompact | Chỉ chạy `context-check` và guard, không nạp lại context | Main |
| `context off\|on` | Có hiệu lực ở SessionStart kế hoặc lần subagent kế | Theo nhóm |

Các agent `luna-bank:implementer`, `researcher`, `reviewer`, `thinker` không tự gọi `bank context`. Chúng nhận cùng inject SubagentStart như subagent khác. Chỉ các agent curate nhúng output của `bank context agent <role>` vào task prompt của chúng.

@callout id=probe level=note title="Đã probe: nguồn của rules global và skill global tới subagent"
| Năm điều kiện, mỗi điều kiện 2 lần chạy haiku. Điều kiện C chỉ có symlink `rules/bank` trong HOME tạm, không có CLAUDE.md: cả main và subagent thấy rule global `list-n-distinct`. Điều kiện D, HOME rỗng: không ai thấy. Rule đó không có trong `~/.claude/CLAUDE.md`, nên đường nạp là symlink.
| Điều kiện E chỉ có symlink `skills/settle-decision`: cả hai thấy skill đó, chỉ ở dạng tên. Điều kiện C không có skill này và không ai thấy nó.
| Hook SubagentStart chạy trong checkout bank cho `general-purpose` lẫn `luna-bank:researcher`. Bằng chứng máy là `additionalContext` 5716 ký tự trong stream-json, chứa "# Bank rules" và "# SKILLS: project skills". Chạy từ `/tmp`, hook trả `{}`. Khối hook không chứa dòng thân bài của file nào trong 28 file `rules/global` (so 3 dòng đầu mỗi file), nên hai đường không trùng nhau.

@callout id=unverified level=open-question title="Còn mở"
| Mẫu nhỏ: 2 lần mỗi điều kiện, và model tự báo là bằng chứng yếu. Cách ly dùng `HOME` tạm, vì `CLAUDE_CONFIG_DIR` không cô lập được. Hook trong checkout bank chỉ chạy với HOME thật, chưa chạy với HOME tạm.

```bash title="Kiểm lại phần đã chạy được"
bank context status
bank context subagent --cli claude | wc -c
```

- [ ] Chạy lại điều kiện A với HOME tạm, để xác nhận hook không phụ thuộc vào cấu hình của người dùng.
