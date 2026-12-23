# Cài đặt và gỡ cài đặt

!!! abstract "Tóm tắt trong 10 giây"
    `node bin/bank.mjs setup` khởi tạo kho bank (nếu chưa có), tạo lệnh `bank`, link skill/command/agent/rule và cài plugin cho các CLI có mặt trên máy.
    Dùng `--dry` để xem trước toàn bộ thao tác mà không ghi vào đĩa; dùng `bank uninstall` để gỡ toàn bộ symlink và plugin của framework mà không đụng tới dữ liệu bank.
    Nguồn chính thức: `README.md` (mục Setup và Uninstall), `AGENTS.md`, `adapters/agy/README.md` và `docs/spec/memory/adapters.md`.

## Chạy `bank setup`

Yêu cầu **Node.js ≥ 22.5** và **git**. Clone repo framework rồi chạy một lần:

```sh
git clone https://github.com/thanthanhan93/luna-bank-framework
cd luna-bank-framework
node bin/bank.mjs setup          # thêm --dry để xem trước
```

Lệnh in trạng thái từng mục (`ok`, `created`, `updated`, `installed`, `relinked`, `removed`, `conflict`, `failed`) và thoát mã `1` nếu gặp xung đột file thường, lỗi ghim `pstack`, lỗi tải skill phụ thuộc hoặc `bank check` báo lỗi.

!!! tip "Không ghi đè file thường"
    Bước link không bao giờ ghi đè symlink có sẵn hay file thường. Nếu đường dẫn đích đang là file thường, setup giữ nguyên và báo `conflict`. Ngoại lệ duy nhất là `MEMORY.md` hay `memory/` của bot mà `bank uninstall` đã khôi phục và vẫn khớp từng byte với bản trong bank: setup link lại và báo `relinked`. Với skill phụ thuộc tải từ mạng (`9router-web-search`, `9router-web-fetch`), khi tải thành công mới thay bản cũ và báo `overwritten`; khi mất mạng sẽ giữ lại bản hợp lệ hiện có.

### `bank setup` làm gì

1. **Khởi tạo bank ở `~/bank`** (nếu chưa có): tạo `rules/global`, `knowledge/global`, `skills/global`, `guards/global`, `work` và `git init`. Nếu muốn dùng bank có sẵn của bạn, clone về `~/bank` trước khi chạy setup.
2. **Link con trỏ cấu hình**: tạo `~/.config/luna-bank/framework` trỏ về repo framework và `~/.config/luna-bank/bank` trỏ về bank; link `~/.local/bin/bank` tới `bin/bank.mjs` để gọi `bank <lệnh>` trực tiếp.
3. **Link skill và curate agent**: link mọi thư mục chứa `SKILL.md` dưới `prompts/skills/` và `prompts/commands/` vào `$CLAUDE_CONFIG_DIR/skills` (mặc định `~/.claude/skills`), đồng thời dọn link hỏng hoặc skill đã archive; link `prompts/commands/curate/agents/*.md` vào `~/.claude/agents/`.
4. **Link global rules**: link `~/.claude/rules/bank` tới `<bank>/rules/global`.
5. **Cài hoặc cập nhật plugin Claude Code**: chạy `claude plugin marketplace add` và `claude plugin install luna-bank@luna-bank` (hoặc `marketplace update` + `plugin update` nếu đã cài). Plugin này cấp các shared agent (`luna-bank:<tên>`) và hook từ `hooks/hooks.json`.
6. **Kiểm tra và ghim `pstack`**: kiểm tra playbook trong `prompts/pstack/*.md`, ghim đúng phiên bản trong `prompts/pstack/version` cho các CLI hiện có, link `~/.agents/playbooks/bank.md` và sinh `pstack-models.md` từ `prompts/pstack/models.md`, kèm sheet của từng profile Claude trong Orca và ref marketplace `pstack-claude` trong `settings.json` của profile đó.
7. **Cấu hình `opencode` và git hook**: nếu có `~/.config/opencode`, link plugin, shared agent, curate agent và command; link `hooks/git/{post-checkout,post-commit,post-merge}` vào thư mục git hooks dùng chung của checkout; cài skill phụ thuộc và chạy `bank check`.

??? info "Biến môi trường ghi đè đường dẫn"
    - `BANK_FRAMEWORK`: đường dẫn tới repo framework mà hook gọi (mặc định `~/.config/luna-bank/framework`).
    - `MEMORY_BANK`: đường dẫn tới kho bank (mặc định `~/.config/luna-bank/bank`, sau đó tới `~/bank`).
    - Ngưỡng, timeout và đường dẫn mặc định khác nằm trong `config/defaults.json` và đều có biến môi trường ghi đè tương ứng.

## Khi nào cần chạy lại `bank setup`

- **Sau khi merge thay đổi vào `prompts/agents/*.md`**: Claude Code đọc shared agent từ plugin cache (`luna-bank:<tên>`), không đọc trực tiếp từ git checkout sau khi merge, nên cần chạy lại `bank setup` để cập nhật plugin cache.
- **Khác với `prompts/skills/` và `prompts/commands/`**: hai thư mục này (cùng `prompts/commands/curate/agents/`) được symlink thẳng từ checkout chính vào `~/.claude/`, nên khi merge vào `main` là có hiệu lực ngay.

## CLI được hỗ trợ

Framework hỗ trợ ba CLI dùng chung một bank; `bank setup` chỉ cài phần tương ứng cho các CLI có mặt trên máy:

| Thành phần | Claude Code | opencode | agy |
|---|---|---|---|
| **Skills & Commands** | `~/.claude/skills/<tên>` (từ `prompts/skills/` và `prompts/commands/`) | Đọc chung `~/.claude/skills/` + `~/.config/opencode/commands/<tên>.md` | `~/.gemini/config/skills/<tên>` (từ `prompts/skills/` và `prompts/commands/`) |
| **Shared agents** | Plugin `luna-bank:<tên>` (`prompts/agents/*.md`) | Symlink vào `~/.config/opencode/agents/` | — |
| **Curate agents** | Symlink vào `~/.claude/agents/` (`prompts/commands/curate/agents/*.md`) | Symlink vào `~/.config/opencode/agents/` | — |
| **Global rules** | Symlink `~/.claude/rules/bank` → `<bank>/rules/global` | Đọc qua hook `context` | Đọc qua `SessionStart` (`rules --global` cho worker) |
| **Hooks & Adapter** | Plugin `luna-bank` (`hooks/hooks.json`) | Symlink `~/.config/opencode/plugins/memory-bank.js` → `adapters/opencode/bank.js` | Entry `luna-bank` trong `~/.gemini/config/hooks.json` |
| **pstack** | Plugin marketplace `pstack-claude` + `~/.claude/pstack-models.md` + symlink `~/.claude/rules/pstack-models.md` → `../pstack-models.md` | Plugin + `instructions` trong `opencode.json` | `agy plugin install` khi có `~/.gemini` + `~/.gemini/config/pstack-models.md` |

Khi nhiều profile Claude dùng chung một thư mục `rules`, link tương đối khiến mọi profile đọc sheet nằm cạnh thư mục rules thật (`~/.claude/pstack-models.md`).

Với mỗi profile Claude của Orca tại `~/Library/Application Support/orca/claude-profiles/<id>/home`, `bank setup` link `pstack-models.md` tới sheet chuẩn `~/.claude/pstack-models.md`, thay sheet thường do setup cũ tạo ra (có dòng `Generated by bank setup`) bằng link và báo `relinked`.
Khi sheet chuẩn chưa tồn tại và lần chạy này không ghi nó (ví dụ `CLAUDE_CONFIG_DIR` trỏ sang thư mục khác), setup để nguyên `pstack-models.md` của profile và báo `skipped`.
Sheet thường không có dòng `Generated by bank setup`, hoặc symlink trỏ nơi khác, được giữ nguyên và báo `conflict`; phần sửa tay trong sheet còn dòng đó sẽ mất, nên hãy sửa `prompts/pstack/models.md`.
Khi marketplace `pstack-claude` mà profile đang đăng ký đã ở đúng phiên bản được ghim, setup cũng ghi `v<phiên bản>` vào `extraKnownMarketplaces["pstack-claude"].source.ref` trong `settings.json` của profile đó, chỉ sửa đúng giá trị đó và giữ nguyên mọi byte còn lại; profile đang đăng ký phiên bản khác, file thiếu hoặc không có entry `pstack-claude` được bỏ qua, còn symlink, JSON lỗi hoặc cấu trúc entry khác dự kiến được giữ nguyên và báo `conflict`.

Bảng `Models` trong `prompts/pstack/models.md` có dòng `orca seats` với `antigravity` ở ô `claude` và `-` ở hai ô `opencode` và `agy`, nên sheet của Claude có dòng `orca seats: antigravity`.
Khi phiên Claude Code chạy trong Orca, hook `SessionStart` của pstack thấy dòng này và chỉ `arena` và `interrogate` tới tài liệu seats của Orca, nên một worker `antigravity` (agy) vào panel cùng các thành viên Claude; project có `.claude/pstack-models.md` riêng thì dùng sheet đó.
Chi phí: mỗi seat là một phiên agy đầy đủ, chạy trên tài khoản đăng nhập và gói (plan) riêng của agy; các thành viên panel Claude vẫn chạy như bình thường.
Để tắt: đặt ô `claude` của dòng `orca seats` thành `-` (hoặc xóa dòng đó) trong `prompts/pstack/models.md` rồi chạy lại `bank setup`; sheet sinh ra sẽ không còn dòng `orca seats:` và hook không in con trỏ Orca.
Với project có `.claude/pstack-models.md` riêng, hãy xóa dòng `orca seats:` trong chính file đó.

Chi tiết parity từng event và chỗ bất đối xứng giữa ba CLI xem tại [Hooks](hooks.md).

## Kiểm tra sau cài đặt và gỡ cài đặt

```sh
bank check                                  # kiểm tra cấu trúc bank và cỡ context (exit 0)
claude plugin list | grep luna-bank         # xác nhận plugin trên Claude Code
```

Để gỡ cài đặt, chạy `node bin/bank.mjs uninstall` (thêm `--dry` để xem trước). Lệnh gỡ toàn bộ symlink do setup tạo ra, gỡ entry `luna-bank` trong `~/.gemini/config/hooks.json` và gỡ plugin trên Claude Code; **không bao giờ** xóa kho bank, file trong repo framework hay symlink lạ.

??? info "Uninstall còn hoàn tác gì, và để lại gì"
    - **Global instructions**: gỡ `~/.claude/CLAUDE.md` và `~/.gemini/GEMINI.md` khi chúng link vào framework; file của bạn được giữ nguyên.
    - **Git hooks**: gỡ các link `post-checkout`, `post-commit`, `post-merge` do setup tạo; trong hook file của bạn chỉ bỏ khối `bank-hook-chain` mà setup đã nối thêm, hook khác giữ nguyên.
    - **pstack model sheets**: gỡ từng `pstack-models.md` (Claude, opencode, agy) khi nội dung trùng với bản setup sẽ ghi từ checkout hiện tại, kèm entry của nó trong `~/.config/opencode/opencode.json`, và gỡ symlink `rules/pstack-models.md` của Claude khi target lưu trong link đúng bằng `../pstack-models.md`; symlink `pstack-models.md` của profile Orca được gỡ khi target lưu trong link đúng bằng `~/.claude/pstack-models.md`; sheet khác bản đó (bạn đã sửa, hoặc checkout đã đổi) được giữ và in dòng `skip <path>`.
    - **Orca bots**: đổi link `MEMORY.md` và `memory/` của bot về bản sao thật của file trong bank, để bot giữ memory và bank giữ bản của nó.
    - **Để lại**: plugin pstack (Claude và agy), entry plugin pstack trong `opencode.json`, bản cài graphify, dependency skills và `SOUL.md` của bot. Đây là công cụ hoặc file dùng chung mà bạn có thể dùng không cần bank; setup đã ghi đè `SOUL.md` cũ không có bản lưu, nên xóa nó sẽ làm bot mất `SOUL.md`.
