# pstack: playbook, skill, principle và agent

**pstack** là plugin quy trình làm việc (pinned ở phiên bản `0.9.155` trong `prompts/pstack/version`) giúp agent làm việc có kiểm chứng từ lúc nhận yêu cầu đến khi mở PR.
Trang này giải thích pstack gồm những gì, cách kích hoạt, quan hệ giữa các thành phần, cách dùng theo tình huống và cách repo này nối pstack với Orca.
Các định nghĩa gốc nằm ở thư mục plugin `~/.claude/plugins/cache/pstack-claude/pstack/0.9.155/` và các file mở rộng trong `prompts/pstack/`.

## 1. pstack là gì và ba loại thành phần

pstack chia quy trình thành ba loại thành phần chính (kiểm đếm thực tế trên bản `0.9.155`: **22** playbook, **68** skill gồm **44** skill chủ động và **24** principle, cùng **4** agent).

```mermaid
flowchart TD
    Hook["SessionStart hook"] --> Mode["poteto-mode"]
    Mode --> Playbook["22 Playbook<br/>chuỗi bước theo loại việc"]
    Playbook --> Active["44 Skill chủ động<br/>model hoặc /tên gọi"]
    Playbook --> Principle["24 Principle<br/>luật bị động, đọc khi áp dụng"]
    Active --> Agent["4 Agent chuyên biệt"]
    Mode --> Agent
```

- **Playbook** (`skills/poteto-mode/playbooks/*.md`, 22 file) là danh sách bước cụ thể cho một loại công việc như sửa bug, thêm feature, điều tra hay dọn worktree. Playbook không có lệnh slash riêng; `/poteto-mode` tự khớp yêu cầu vào playbook rồi chép các bước vào todolist.
- **Skill chủ động** (`skills/*/SKILL.md`, 44 skill có `user-invocable` mặc định `true`) là kỹ năng độc lập mà model tự gọi khi khớp mô tả hoặc bạn gọi trực tiếp bằng `/<tên-skill>`.
- **Principle** (`skills/principle-*/SKILL.md`, 24 skill có `user-invocable: false`) là quy tắc một-nguyên-lý. Trên Claude Code chúng ẩn khỏi menu slash; `poteto-mode` hoặc playbook tự đọc file `SKILL.md` của principle khi điều kiện áp dụng khớp và trích dẫn lại trong câu trả lời.
- **Agent** (`agents/*.md`, 4 định nghĩa subagent) là worker chuyên biệt chạy qua công cụ `Agent` hoặc subagent trong phiên: `poteto-agent` (làm code/helper cho `poteto-mode`), `comment-sicko` (được `no-comments` gọi để xóa comment thừa), `thermo-nuclear-review-subagent` và `thermo-nuclear-code-quality-review-subagent` (được `thermos` gọi song song).

## 2. Kích hoạt thế nào

Khi mở phiên, `hooks/hooks.json` chạy `hooks/session-start.sh` cho các sự kiện `startup|resume|clear|compact`.
Nếu chưa tắt hook (`session hook: off` trong `pstack-models.md` hoặc `PSTACK_SESSION_HOOK=off`), script nạp nội dung từ `hooks/session-start-context.md` (hoặc bản tương ứng theo runtime) vào đầu phiên.

```mermaid
flowchart TD
    Start["Mở phiên: SessionStart hook"] --> Check{"Sửa >=2 file, thiết kế,<br/>bug chưa rõ, hay perf?"}
    Check -->|"Có"| Mode["Kích hoạt poteto-mode"]
    Check -->|"Việc nhỏ 1 file"| Direct["Làm thẳng và tự kiểm chứng"]
    Check -->|"Ý định đã rõ"| Skill["Vào thẳng skill:<br/>/tdd, /architect, /arena..."]
    Mode --> Match["Khớp 1 trong 22 playbook"]
    Match --> Steps["Chép bước vào todo + gọi skill/principle"]
```

### Ba đường kích hoạt chính

1. **Tự động qua `poteto-mode`**: theo `hooks/session-start-context.md`, agent bắt buộc gọi `poteto-mode` khi việc chạm hơn một file, đổi signature được chỗ khác gọi, cần quyết định kiến trúc/thiết kế, là bug chưa rõ nguyên nhân hoặc bài toán hiệu năng. Từ đó `skills/poteto-mode/SKILL.md` khớp nhiệm vụ vào một playbook và áp dụng các luật **Non-negotiables** (ví dụ: trước commit chạy `/deslop`, trước review chạy `no-comments`, viết văn bản/trả lời chạy `unslop` và `technical-writing`).
2. **Gọi thẳng skill hoặc playbook**: khi ý định đã rõ, `hooks/session-start-context.md` cho phép vào thẳng `/tdd`, `/architect`, `/how`, `/why`, `/arena`, `/interrogate`, hoặc bạn tự gõ `/<tên-skill>`. Để gọi thẳng một playbook bên trong `/poteto-mode`, `skills/poteto-help/SKILL.md` ghi nhận các cụm từ như `"babysit this pr"`, `"land the stack"`, `"take over this branch"`, `"pause safely"`, `"full autopilot on this queue"`, `"stack them, don't ship"`, `"run the eval playbook"`.
3. **Override tự hành trong phiên**: `skills/poteto-mode/SKILL.md` (`Autonomy`) quy định các cụm `"Don't stop"`, `"going to bed"`, `"run until done"`, `"be fully autonomous"` giữ agent chạy tiếp qua các bước có thể đảo ngược mà không dừng hỏi, chỉ dừng ở thao tác không thể đảo ngược (force-push nhánh chung, deploy, xóa dữ liệu, gửi tin ra ngoài).

Nếu quên lệnh hoặc muốn hỏi cách cấu hình, dùng `/poteto-help` (`skills/poteto-help/SKILL.md`).
`/poteto-help` chỉ trả lời cách dùng và gợi ý prompt mẫu, không tự ý khởi chạy tác vụ tốn token.

## 3. Bản đồ quan hệ playbook — skill — principle — agent

Các quan hệ dưới đây được đọc trực tiếp từ 22 file trong `skills/poteto-mode/playbooks/` và mục `Non-negotiables` của `skills/poteto-mode/SKILL.md` (grep chỉ dùng để tìm ứng viên).
Mọi playbook sửa code hoặc tạo tài liệu đều chịu thêm ràng buộc nền của `poteto-mode` (`/deslop` trước commit, `no-comments` trước review, `unslop` + `technical-writing` cho văn bản, `poteto-agent` cho subagent).

### Nhóm Code & Thiết kế

```mermaid
flowchart LR
    Feature["feature"] --> Architect["architect"]
    Feature --> Arena["arena"]
    Feature --> Interrogate["interrogate"]
    Feature --> PModel["principle-model-the-domain"]
    BugFix["bug-fix"] --> TDD["tdd"]
    BugFix --> Why["why"]
    Refactor["refactoring"] --> PMin["principle-minimize-reader-load"]
    Refactor --> OpenPR["opening-a-pr"]
    Visual["visual-parity"] --> OpenPR
    Proto["prototype"] --> PExhaust["principle-exhaust-the-design-space"]
```

- **`feature`**: gọi `architect`, `arena` (khi có nhiều hướng hợp lệ), `interrogate` (khi thiết kế gây tranh cãi), các principle `principle-model-the-domain`, `principle-separate-before-serializing-shared-state`, `principle-sequence-verifiable-units`, rồi chạy `opening-a-pr` ở bước cuối.
- **`bug-fix`**: dùng `how`/`why` truy vết và xem lịch sử hồi quy, chạy `tdd` khi có test cục bộ rẻ, dùng `architect` hoặc `interrogate` sau khi có bằng chứng cơ chế lỗi, giữ `principle-sequence-verifiable-units`, rồi chạy `opening-a-pr`.
- **`refactoring`**: dùng `architect`, `figure-it-out`, kích hoạt nhóm principle tinh gọn (`principle-foundational-thinking`, `principle-laziness-protocol`, `principle-minimize-reader-load`, `principle-migrate-callers-then-delete-legacy-apis`, `principle-subtract-before-you-add`, `principle-redesign-from-first-principles`, `principle-model-the-domain`, `principle-prove-it-works`, `principle-sequence-verifiable-units`), rồi chạy `opening-a-pr`.
- **`prototype`**: dùng `architect`, `principle-exhaust-the-design-space`, sau đó nối tiếp sang `feature` nếu giữ hướng đã chọn.
- **`visual-parity`**: áp dụng `principle-separate-before-serializing-shared-state` khi nhiều nhánh hoặc tác vụ chạm UI cùng lúc, rồi chạy `opening-a-pr`.

### Nhóm Điều tra & Hiệu năng

```mermaid
flowchart LR
    Inv["investigation"] --> Why2["why (khi hỏi lý do)"]
    Inv --> Unslop["unslop"]
    Inv -.->|"Nếu cần sửa code"| BugFeat["bug-fix / feature"]
    Perf["perf-issue"] --> Bench["benchmark-checklist"]
    Perf --> Hill["hillclimb"]
    Perf --> OpenPR3["opening-a-pr"]
    Hill --> Lever["principle-build-the-lever"]
    Hill --> OpenPR3
    Foren["runtime/trace-forensics"] --> GuardCtx["principle-guard-the-context-window"]
    Foren -.->|"Sau khi rõ nguyên nhân"| PerfBug["bug-fix / perf-issue"]
```

- **`investigation`**: dùng `unslop` cho câu trả lời và `why` khi câu hỏi là về lý do thiết kế; nếu phát hiện cần sửa code thì bàn giao sang `bug-fix` hoặc `feature` (không gọi `how`, `architect` hay `babysit`).
- **`perf-issue`**: dựa vào `architect`, `benchmark-checklist`, `principle-sequence-verifiable-units`, chuyển sang `hillclimb` khi cần tối ưu lặp nhiều vòng, rồi chạy `opening-a-pr`.
- **`hillclimb`**: phối hợp `autonomous-run`, `perf-issue`, `benchmark-checklist`, `show-me-your-work`, các principle (`principle-build-the-lever`, `principle-guard-the-context-window`, `principle-laziness-protocol`, `principle-prove-it-works`, `principle-separate-before-serializing-shared-state`, `principle-sequence-verifiable-units`), rồi chạy `opening-a-pr`.
- **`runtime-forensics`** và **`trace-forensics`**: đều áp dụng `principle-guard-the-context-window` (đẩy log lớn cho subagent đọc) và đều bàn giao sang `bug-fix` hoặc `perf-issue` khi đã rõ nguyên nhân.

### Nhóm PR & Bàn giao nhánh

```mermaid
flowchart LR
    OpenPR["opening-a-pr"] --> Deslop["deslop"]
    Ship["shipping"] -->|"Xử lý BLOCKER từ watcher"| BabysitPB["babysit playbook"]
    Clean["worktree-cleanup"] --> Lever2["principle-build-the-lever"]
    Clean --> GuardCtx2["principle-guard-the-context-window"]
```

- **`opening-a-pr`**: chạy `deslop` trước khi commit; không tự gọi `why` hay `babysit`.
- **`babysit` (playbook)**: thay thế trực tiếp skill `babysit` đi kèm plugin (`babysit.md:3`, `poteto-mode/SKILL.md:30`), không định tuyến sang skill đó.
- **`shipping`**: ở bước 5 (`shipping.md:15`), chuyển các lý do `BLOCKER` từ watcher sang `playbooks/babysit.md` để xử lý.
- **`worktree-cleanup`**: dùng `principle-build-the-lever`, `principle-encode-lessons-in-structure`, `principle-guard-the-context-window`, `principle-prove-it-works` để kiểm tra transcript trước khi xóa worktree.

### Nhóm Chạy dài & Đa pha

```mermaid
flowchart LR
    AutoStack["autopilot-stack"] --> AutoFull["autopilot-full"]
    AutoStack --> OpenPR2["opening-a-pr"]
    AutoFull --> ShowWork["show-me-your-work"]
    AutoFull --> NoComm["no-comments"]
    NoComm --> Sicko["comment-sicko agent"]
    AutoFull --> Swarm["swarm"]
    Pickup["session-pickup"] --> GuardCtx3["principle-guard-the-context-window"]
```

- **`autonomous-run`**: dùng `show-me-your-work` và `principle-sequence-verifiable-units`.
- **`autopilot-full`**: kết hợp `opening-a-pr`, `babysit`, `shipping`, `deslop`, `no-comments` (kéo `comment-sicko`), `ketchup`, `show-me-your-work`, `swarm`.
- **`autopilot-stack`**: điều phối hàng đợi PR xếp chồng qua `autopilot-full` và `opening-a-pr`.
- **`multi-phase-plan`**: chia pha kiểm chứng được qua `principle-sequence-verifiable-units` và `prototype`.
- **`pause-safely`**: ghi checkpoint bàn giao qua `resume-storage.md` / `resume.mjs` (không gọi `show-me-your-work`).
- **`session-pickup`**: đọc lại bối cảnh với `principle-guard-the-context-window` và `principle-prove-it-works`.

### Nhóm Meta, Đánh giá & Agent ngoài playbook

```mermaid
flowchart LR
    Eval["eval"] --> Arena2["arena"]
    Auth["authoring-a-skill"] --> Encode["principle-encode-lessons-in-structure"]
    Auth --> OpenPR4["opening-a-pr"]
    Thermos["thermos"] --> TNR["thermo-nuclear-review-subagent"]
    Thermos --> TNCQ["thermo-nuclear-code-quality-review-subagent"]
```

- **`authoring-a-skill`**: bám `principle-encode-lessons-in-structure` và kết thúc bằng `opening-a-pr`.
- **`eval`**: chạy thử nghiệm mù qua `arena` (chấm chéo đa model với nhãn ẩn danh).
- **`thermos`**: skill review độc lập gọi song song hai agent `thermo-nuclear-review-subagent` và `thermo-nuclear-code-quality-review-subagent`.

## 4. Dùng gì theo tình huống

| Tình huống | Bạn gõ hoặc yêu cầu | Playbook / Skill chạy |
|---|---|---|
| Hiểu code hoặc lý do thiết kế | `"how does X work"`, `"why is X shaped this way"`, hoặc `/teach` | `how`, `why`, `teach`; điều tra sâu chạy `investigation` |
| Sửa bug | Mô tả lỗi + cách tái hiện (hoặc `/tdd` nếu muốn test-first) | `poteto-mode` -> `bug-fix` (`tdd`, `why`, `architect`, `opening-a-pr`) |
| Tối ưu hiệu năng | Mô tả điểm nghẽn + thước đo hiện tại | `poteto-mode` -> `perf-issue` -> `hillclimb` + `benchmark-checklist` |
| Xây feature mới | Mục tiêu + tiêu chí xong, hoặc `/architect` trước khi code | `poteto-mode` -> `feature` (kéo `architect`, `arena`, `interrogate`) |
| So sánh nhiều phương án | `/arena <bài toán>` hoặc `/interrogate <thiết kế>` | `arena` (chấm chéo nhiều mẫu), `interrogate` (phản biện đa model) |
| Chạy qua đêm / autopilot | `"full autopilot on this queue"` hoặc `"run until done"` | `autopilot-full`, `autopilot-stack`, `autonomous-run` + `show-me-your-work` |
| Review PR / dọn trước khi merge | `/thermos`, `/no-comments`, `"babysit this pr"`, `"land the stack"` | `thermos`, `no-comments`, `babysit`, `shipping`, `make-pr-easy-to-review` |
| Viết docs, RFC, mô tả PR | `/technical-writing` hoặc `/unslop` | `technical-writing` + `unslop` |
| Sau phiên làm việc | `/reflect`, `/recall`, `"pause safely"`, `"take over this branch"` | `reflect`, `recall`, `pause-safely`, `session-pickup` |

## 5. pstack trong repo này (Bank + Orca + Lead)

Repo này ghi đè hành vi mặc định của pstack bằng hai file mở rộng trong `prompts/pstack/` để khớp memory bank và điều phối qua Orca.
Cách Orca vận hành chi tiết (công cụ, hàng đợi, vòng đời worker) xem tại [Orchestration](orchestration.md).

### Hai lớp mở rộng: `bank.md` và `orca.md`

- **`prompts/pstack/bank.md`** mở rộng 8 playbook (`feature`, `bug-fix`, `refactoring`, `opening-a-pr`, `shipping`, `pause-safely`, `session-pickup`, `autopilot-full`):
  - Chuyển worktree sang `.worktrees/<branch>` off `origin/<default-branch>` thay vì `isolation: "worktree"`.
  - Bỏ rebase nhánh đã push; thay bằng commit thoải mái rồi merge `origin/<default-branch>` trước khi mở PR.
  - Bắt buộc cập nhật trạng thái backlog (`prompts/protocol/kanban.md`), ghi session log (`prompts/protocol/log.md`), thêm bảng `## Asked vs delivered` vào PR body, và hỏi duyệt từng PR trước khi merge (xóa worktree sau khi merge).
  - Lưu handoff trong session log (`Handoff:`) thay vì cơ chế resume checkpoint riêng của pstack; trên hàng đợi autopilot, mọi lựa chọn đảo ngược được tự chốt kèm comment `DEFAULT:`.
- **`prompts/pstack/orca.md`** mở rộng 5 playbook (`feature`, `bug-fix`, `refactoring`, `perf-issue`, `autopilot-full`):
  - Thay bước gọi subagent viết code bằng `orca orchestration worker-start` khi `prompts/protocol/dispatch.md` định tuyến vai trò sang CLI khác.
  - Quản lý cờ model/effort theo từng CLI từ `prompts/pstack/models.md` (`claude` dùng `--model ... --effort`, `opencode` dùng `provider/model` không `--effort`, `agy` ghép `<base-name>-<level>`), tự đổi account khi `agy` chạm quota, và ghi nhận worker qua `worker.startOptions.launch.effective`.
  - Với `autopilot-full`, mỗi item ready được giao cho một Orca `/lead` riêng trong `.worktrees/<id>` thay vì subagent nền (vì `no-nested-subagent`).

### Preset → CLI theo vai trò (`prompts/protocol/dispatch.md`)

| Preset | `lead` | `implementer` | `reviewer` | `thinker` | `researcher` |
|---|---|---|---|---|---|
| `cheap` (mặc định) | `claude` | `agy` | `agy` | `agy` | `agy` |
| `cross-family` | `claude` | `opencode` | `agy` | `claude` | `agy` |
| `claude-only` | `claude` | `claude` | `claude` | `claude` | `claude` |

Các tác vụ `agy` cần ghi trực tiếp vào bank được chuyển sang `opencode`.
Model cụ thể cho từng hàng (như `feature, refactoring`, `bug-fix`, `perf-issue`, `reviewer`, `escalation`, `claude lead`) nằm trong `prompts/pstack/models.md`.

### `poteto-mode` vs `/lead`: ai chạy việc gì?

| Nhóm việc / Playbook | Chạy ở đâu | CLI & Ghi chú |
|---|---|---|
| `implementer` (trong `feature`, `bug-fix`, `refactoring`, `perf-issue`) | Worker Orca (do `/lead` hoặc phiên điều phối gọi) | Theo cột `implementer` của preset; fail review 2 lần chuyển sang hàng `escalation` trong `prompts/pstack/models.md` |
| `reviewer` (độc lập với người viết diff) | Worker Orca | Theo cột `reviewer` của preset, đọc `prompts/agents/reviewer.md` |
| `no-comments`, `/thermos` | Chạy tại chỗ trong phiên Claude | Theo `prompts/pstack/orca.md`: "`no-comments` and `/thermos` stay in-session" |
| `arena` | Chạy tại chỗ trong phiên Claude | Bám subagent/cơ chế của skill `arena` (chưa kiểm chứng route riêng qua Orca trong `orca.md`) |
| `investigation` | Chạy tại chỗ trong phiên Claude | Giữ trong phiên cho đến khi item `investigation-cross-cli` được merge |

### Dispatcher vs Lead vs Brainstormer

- **`/brainstormer`** (`prompts/commands/brainstormer/SKILL.md`): làm việc ở checkout chính để hỏi rõ mục tiêu có đích kiểm chứng đúng/sai, tạo backlog item, rồi gửi `--type handoff` sang dispatcher khi bạn xác nhận. Không tạo worktree, không sửa file repo, không chạy worker.
- **`/dispatcher`** (`prompts/commands/dispatcher/SKILL.md`): đầu mối nhận item từ bạn hoặc brainstormer, chọn preset (`cheap` mặc định), tạo một `/lead` qua Orca cho mỗi item, giữ quyền chuyển lane kanban (`--by dispatcher`) và tổng hợp báo cáo PR để bạn duyệt merge từng cái.
- **`/lead`** (`prompts/commands/lead/SKILL.md`): chạy một backlog item từ đầu đến PR (không merge). Lead gọi `poteto-mode` cùng `bank.md` và `orca.md`, tự điều phối `implementer`/`reviewer` qua Orca, chỉ tự sửa backlog item, session log và thao tác git merge worktree con / `origin/<default-branch>`.

Để truyền chế độ tự hành cho `/lead`, gõ thẳng cụm override vào prompt dispatch hoặc tham số gọi `/lead` (ví dụ: `"/lead <item-id> — run until done, be fully autonomous"`), vì `lead` kích hoạt `poteto-mode` và kế thừa các session override của `skills/poteto-mode/SKILL.md`.

## 6. Danh mục toàn bộ 68 skill

### Review & Kiểm chứng (12)

- **`blast-radius`** (`skills/blast-radius/SKILL.md`): dùng khi cần tìm điểm dễ vỡ ngoài diff và chạy code thật chứng minh thay đổi an toàn.
- **`create-formal-verification-skill`** (`skills/create-formal-verification-skill/SKILL.md`): dùng khi cần sinh skill kiểm chứng hình thức (TLA+, model check) cho race condition hoặc invariant khó test.
- **`create-verification-skill`** (`skills/create-verification-skill/SKILL.md`): dùng khi dự án chưa có skill/driver tự động điều khiển app như người dùng thật.
- **`deslop`** (`skills/deslop/SKILL.md`): dùng trước khi commit để xóa code thừa, comment sáo rỗng và slop do AI sinh ra.
- **`interrogate`** (`skills/interrogate/SKILL.md`): dùng khi muốn nhiều model phản biện thiết kế hoặc diff và chứng minh lỗi bằng chạy thật.
- **`maintain-formal-verification-skill`** (`skills/maintain-formal-verification-skill/SKILL.md`): dùng khi code đã đổi để đồng bộ lại model kiểm chứng hình thức và phân biệt lỗi code với lệch model.
- **`maintain-verification-skill`** (`skills/maintain-verification-skill/SKILL.md`): dùng định kỳ để rà và cập nhật verification skill khớp với app hiện tại.
- **`no-comments`** (`skills/no-comments/SKILL.md`): dùng trước review để gọi agent `comment-sicko` dọn comment thừa và code vá tạm.
- **`tdd`** (`skills/tdd/SKILL.md`): dùng khi yêu cầu viết test trước (red-green-refactor) hoặc bug có test cục bộ rẻ.
- **`thermo-nuclear-code-quality-review`** (`skills/thermo-nuclear-code-quality-review/SKILL.md`): dùng khi cần kiểm tra gắt về độ phình file, cấu trúc và độ phức tạp bảo trì.
- **`thermo-nuclear-review`** (`skills/thermo-nuclear-review/SKILL.md`): dùng khi cần kiểm tra sâu bug, breaking change, bảo mật và rò feature-flag trên diff nhánh.
- **`thermos`** (`skills/thermos/SKILL.md`): dùng khi muốn chạy song song cả hai audit thermo-nuclear (bug/security và code quality) rồi tổng hợp.

### Thiết kế & Kiến trúc (9)

- **`architect`** (`skills/architect/SKILL.md`): dùng khi thiết kế type, signature và ranh giới module trước khi viết logic qua ranh giới hàm.
- **`arena`** (`skills/arena/SKILL.md`): dùng khi muốn N worker làm song song cùng một đề bài rồi ghép phần tốt nhất qua chấm chéo.
- **`benchmark-checklist`** (`skills/benchmark-checklist/SKILL.md`): dùng trước khi tin hoặc báo cáo số đo hiệu năng (kiểm tra limiter, độ lặp, nhiễu).
- **`how`** (`skills/how/SKILL.md`): dùng khi cần giải thích code đang chạy thế nào hoặc code mới nên đặt ở tầng nào.
- **`statechart`** (`skills/statechart/SKILL.md`): dùng khi cần kiểm tra mô hình trạng thái TLA+ và vẽ Mermaid statechart chỉ ra đường dẫn tới lỗi.
- **`swarm`** (`skills/swarm/SKILL.md`): dùng khi cần chia việc thành nhiều lát song song hoặc chạy đua nhiều worker và gom một báo cáo.
- **`teach`** (`skills/teach/SKILL.md`): dùng khi muốn giải thích trọn vẹn một hệ thống con bằng cách kết hợp `how` và `why`.
- **`typescript-best-practices`** (`skills/typescript-best-practices/SKILL.md`): dùng khi đọc hoặc sửa file `.ts` / `.tsx`.
- **`why`** (`skills/why/SKILL.md`): dùng khi cần truy nguồn gốc thiết kế, lý do chọn ngưỡng hoặc lịch sử hồi quy.

### Chạy dài & Ngữ cảnh (6)

- **`figure-it-out`** (`skills/figure-it-out/SKILL.md`): dùng cho migration lớn hoặc việc nhiều phần không khớp playbook hẹp nào.
- **`ketchup`** (`skills/ketchup/SKILL.md`): dùng khi cần tóm tắt nhanh những gì đã đổi trong phiên hiện tại và các mục đang chờ bạn chốt.
- **`ketchup-video`** (`skills/ketchup-video/SKILL.md`): dùng khi muốn bản tóm tắt kiểu `ketchup` kèm video slide ngắn có phụ đề.
- **`poteto-mode`** (`skills/poteto-mode/SKILL.md`): dùng để kích hoạt chế độ điều phối chính của pstack (khớp playbook, quản lý subagent, nguyên lý).
- **`recall`** (`skills/recall/SKILL.md`): dùng khi cần dựng lại bối cảnh từ các phiên chat và ghi chép gần đây về một chủ đề.
- **`show-me-your-work`** (`skills/show-me-your-work/SKILL.md`): dùng khi chạy dài hoặc tự động qua đêm để ghi nhật ký quyết định dạng TSV cho người đọc kiểm tra lại.

### Viết lách & Làm rõ (6)

- **`bro`** (`skills/bro/SKILL.md`): dùng khi cần diễn giải lại câu trả lời vừa rồi bằng ngôn ngữ đời thường, bỏ biệt ngữ.
- **`in-your-own-words`** (`skills/in-your-own-words/SKILL.md`): dùng trước khi bắt đầu để agent nhắc lại mục tiêu và bài toán theo cách nó hiểu.
- **`reframe`** (`skills/reframe/SKILL.md`): dùng khi muốn tìm thuật ngữ chuyên môn từ các lĩnh vực liên quan để viết lại mô tả bài toán.
- **`sharpen`** (`skills/sharpen/SKILL.md`): dùng khi muốn đào sâu chất lượng prompt trước khi gửi thực thi (không tự làm task).
- **`technical-writing`** (`skills/technical-writing/SKILL.md`): dùng khi viết hoặc review tài liệu kỹ thuật, RFC, README, mô tả PR hay commit message.
- **`unslop`** (`skills/unslop/SKILL.md`): dùng để cắt bỏ giọng văn máy móc và các mẫu câu AI thừa khỏi mọi đoạn văn.

### Git & PR (6)

- **`babysit`** (`skills/babysit/SKILL.md`): dùng sau khi mở PR để theo dõi CI, xử lý comment đơn giản và đưa PR tới lúc merge được.
- **`fix-ci`** (`skills/fix-ci/SKILL.md`): dùng khi PR có check CI đỏ cần đọc log và sửa tập trung.
- **`fix-merge-conflicts`** (`skills/fix-merge-conflicts/SKILL.md`): dùng khi cần xử lý merge conflict không tương tác rồi chạy lại build và test.
- **`get-pr-comments`** (`skills/get-pr-comments/SKILL.md`): dùng khi cần gom và tóm tắt toàn bộ review comment trên PR hiện tại.
- **`make-pr-easy-to-review`** (`skills/make-pr-easy-to-review/SKILL.md`): dùng khi cần dọn lịch sử commit ồn, viết lại mô tả PR và chú thích hướng dẫn reviewer.
- **`what-did-i-get-done`** (`skills/what-did-i-get-done/SKILL.md`): dùng khi cần tổng hợp các commit đã làm trong một khoảng thời gian.

### Học hỏi & Cấu hình (5)

- **`automate-me`** (`skills/automate-me/SKILL.md`): dùng khi muốn đóng gói thói quen làm việc cá nhân thành một skill `-mode` riêng.
- **`correct`** (`skills/correct/SKILL.md`): dùng mỗi khi agent lặp lại lỗi cũ để khóa lỗi đó bằng kiến trúc, type, lint hoặc test.
- **`poteto-help`** (`skills/poteto-help/SKILL.md`): dùng khi cần hướng dẫn cài đặt, chọn skill/playbook hoặc sửa phiên pstack bị lệch.
- **`reflect`** (`skills/reflect/SKILL.md`): dùng cuối phiên để rút bài học từ transcript thành chỉnh sửa cụ thể cho skill hiện có.
- **`setup-pstack`** (`skills/setup-pstack/SKILL.md`): dùng khi cần cấu hình model mặc định theo vai trò, effort hoặc bật/tắt `SessionStart` hook.

### Principles — 24 quy tắc bị động (`skills/principle-*/SKILL.md`)

Nhóm này có `user-invocable: false`; bạn không cần gõ slash mà nhắc tên nguyên lý hoặc để `poteto-mode` tự đọc khi gặp điều kiện khớp:

- **`principle-attack-the-premise`**: dùng khi từ 2 bản vá trở lên cùng tiền đề đều trượt một cổng kiểm tra; viết tiền đề ra và test thẳng nó.
- **`principle-boundary-discipline`**: dùng khi viết validation/error handling; dồn kiểm tra ở biên hệ thống, giữ logic lõi thuần khiết.
- **`principle-build-the-lever`**: dùng cho việc không tầm thường; làm công cụ/script tự động hóa thay vì sửa tay.
- **`principle-encode-lessons-in-structure`**: dùng khi phải nhắc lại cùng một luật lần thứ hai; biến nó thành lint, check hoặc script.
- **`principle-exhaust-the-design-space`**: dùng khi thiết kế UI hoặc kiến trúc chưa có tiền lệ; dựng 2-3 prototype so sánh trước khi chốt.
- **`principle-experience-first`**: dùng khi cân nhắc giữa trải nghiệm người dùng và sự tiện lợi cài đặt; ưu tiên sản phẩm tinh gọn.
- **`principle-explain-the-number`**: dùng trước khi tin hoặc báo cáo số đo; tìm nút thắt cổ chai và loại trừ đo nhầm.
- **`principle-fix-root-causes`**: dùng khi debug; lần ngược về chỗ sai đầu tiên thay vì thêm guard che triệu chứng.
- **`principle-foundational-thinking`**: dùng trước khi viết logic; chốt cấu trúc dữ liệu và thứ tự nền móng trước.
- **`principle-guard-the-context-window`**: dùng khi context sắp đầy (output lớn, file dài); đẩy việc đọc thô sang subagent.
- **`principle-laziness-protocol`**: dùng khi refactor hoặc tính thêm tầng trừu tượng; ưu tiên xóa bớt và thay đổi nhỏ nhất.
- **`principle-make-operations-idempotent`**: dùng khi viết lệnh hoặc vòng lặp có thể crash/retry; bảo đảm chạy lại vẫn hội tụ về cùng trạng thái cuối.
- **`principle-migrate-callers-then-delete-legacy-apis`**: dùng khi đổi API nội bộ; chuyển hết caller và xóa API cũ trong cùng đợt.
- **`principle-minimize-reader-load`**: dùng khi code khó lần theo; bỏ wrapper một caller và thu hẹp phạm vi biến đổi.
- **`principle-model-the-domain`**: dùng khi code rẽ nhánh nhiều hoặc lặp giả định cấu trúc; mô hình hóa bằng state machine, bảng hoặc type.
- **`principle-never-block-on-the-human`**: dùng khi định hỏi xác nhận cho việc đảo ngược được; làm trước rồi báo kết quả.
- **`principle-outcome-oriented-execution`**: dùng trong rewrite có ranh giới pha rõ; đi thẳng tới kiến trúc đích thay vì giữ lớp tương thích tạm.
- **`principle-prove-it-works`**: dùng trước khi báo xong; kiểm chứng trên artifact thật chứ không chỉ dựa vào "compile xanh".
- **`principle-redesign-from-first-principles`**: dùng khi ghép yêu cầu mới vào thiết kế cũ; thiết kế lại như thể yêu cầu đó có từ ngày đầu.
- **`principle-separate-before-serializing-shared-state`**: dùng khi nhiều worker có thể ghi chung file/branch/key; tách sở hữu trước khi khóa tuần tự.
- **`principle-sequence-verifiable-units`**: dùng cho việc nhiều bước hoặc stack PR; chia thành từng đơn vị kiểm chứng được nối tiếp nhau.
- **`principle-subtract-before-you-add`**: dùng trước khi thêm mới hoặc refactor; dọn code chết và validator thừa trước.
- **`principle-test-behavior-not-implementation`**: dùng khi viết hoặc giữ test; assert hành vi quan sát được thay vì chi tiết nội bộ.
- **`principle-type-system-discipline`**: dùng khi thiết kế type/signature; làm trạng thái bất hợp lệ không thể biểu diễn được.
