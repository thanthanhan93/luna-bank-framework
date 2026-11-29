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

Các quan hệ dưới đây được đọc trực tiếp từ 22 file trong `skills/poteto-mode/playbooks/` và `skills/poteto-mode/SKILL.md` (grep chỉ dùng để tìm ứng viên).
Mọi playbook sửa code hoặc tạo tài liệu đều chịu thêm ràng buộc **Non-negotiables** (`/deslop` trước commit, `no-comments` trước review, `unslop` + `technical-writing` cho văn bản) và mặc định **Subagents** (`pstack:poteto-agent` cho subagent gọi trực tiếp trong bước playbook).

### Nhóm Code & Thiết kế

```mermaid
flowchart LR
    Feature["feature"] --> Architect["architect"]
    Feature --> Arena["arena"]
    Feature --> Interrogate["interrogate"]
    Feature --> OpenPR["opening-a-pr"]
    Proto["prototype"] --> Architect
    Proto --> PExhaust["principle-exhaust-the-design-space"]
    Proto -.-> Feature
    Visual["visual-parity"] --> OpenPR
```

```mermaid
flowchart LR
    BugFix["bug-fix"] --> HowWhy["how / why"]
    BugFix --> TDD["tdd"]
    BugFix --> Architect2["architect"]
    BugFix --> Interrogate2["interrogate"]
    BugFix --> OpenPR2["opening-a-pr"]
    Refactor["refactoring"] --> Architect2
    Refactor --> FigureOut["figure-it-out"]
    Refactor --> OpenPR2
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
    Foren["runtime/trace-forensics"] --> GuardCtx["principle-guard-the-context-window"]
    Foren -.->|"Sau khi rõ nguyên nhân"| PerfBug["bug-fix / perf-issue"]
```

```mermaid
flowchart LR
    Perf["perf-issue"] --> Bench["benchmark-checklist"]
    Perf --> Hill["hillclimb"]
    Perf --> OpenPR3["opening-a-pr"]
    Hill --> AutoRun["autonomous-run"]
    Hill --> Lever["principle-build-the-lever"]
    Hill --> OpenPR3
```

- **`investigation`**: dùng `unslop` cho câu trả lời và `why` khi câu hỏi là về lý do thiết kế; nếu phát hiện cần sửa code thì bàn giao sang `bug-fix` hoặc `feature` (không gọi `how`, `architect` hay `babysit`).
- **`perf-issue`**: dựa vào `architect`, `benchmark-checklist`, `principle-sequence-verifiable-units`, chuyển sang `hillclimb` khi cần tối ưu lặp nhiều vòng, rồi chạy `opening-a-pr`.
- **`hillclimb`**: phối hợp `autonomous-run`, `benchmark-checklist`, `show-me-your-work`, các principle (`principle-build-the-lever`, `principle-guard-the-context-window`, `principle-laziness-protocol`, `principle-prove-it-works`, `principle-separate-before-serializing-shared-state`, `principle-sequence-verifiable-units`), rồi chạy `opening-a-pr`.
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
    AutoFull --> OpenPR2
    AutoFull --> Babysit["babysit"]
    AutoFull --> Shipping["shipping"]
    AutoFull --> Deslop2["deslop"]
    AutoFull --> Ketchup["ketchup"]
```

```mermaid
flowchart LR
    AutoFull2["autopilot-full"] --> ShowWork["show-me-your-work"]
    AutoFull2 --> Swarm["swarm"]
    AutoFull2 --> NoComm["no-comments"]
    NoComm --> Sicko["comment-sicko agent"]
    Pickup["session-pickup"] --> GuardCtx3["principle-guard-the-context-window"]
```

- **`autonomous-run`**: dùng `show-me-your-work` và `principle-sequence-verifiable-units`.
- **`autopilot-full`**: kết hợp `opening-a-pr`, `babysit`, `shipping`, `deslop`, `no-comments` (kéo `comment-sicko`), `ketchup`, `show-me-your-work`, `swarm`.
- **`autopilot-stack`**: điều phối hàng đợi PR xếp chồng qua `autopilot-full` và `opening-a-pr`.
- **`multi-phase-plan`**: chia pha kiểm chứng được qua `principle-sequence-verifiable-units` và `prototype`.
- **`pause-safely`**: ghi checkpoint bàn giao qua `resume-storage.md` / `resume.mjs` (không gọi `show-me-your-work`); trong repo này, `prompts/pstack/bank.md` thay `resume.mjs` bằng mục `Handoff:` của session log.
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

Playbook không có lệnh slash; bên trong `/poteto-mode`, mô tả công việc hoặc dùng cụm từ kích hoạt chính thức từ `skills/poteto-help/SKILL.md` sẽ chọn một trong 22 playbook dưới đây.

| Playbook | Khi nào dùng | Bạn gõ hoặc yêu cầu |
|---|---|---|
| `investigation` | Giải thích có trích dẫn hoặc khuyến nghị (chỉ đọc) | Mô tả công việc, ví dụ `"why is X shaped this way"` hoặc nhờ điều tra (câu hỏi `"how does X work"` thường gọi thẳng `/how`) |
| `bug-fix` | Sửa bug chưa rõ nguyên nhân hoặc hồi quy | Mô tả công việc, ví dụ lỗi và cách tái hiện (`"fix this bug: ..."` / `"repro: ..."`) |
| `perf-issue` | Xử lý một điểm nghẽn hiệu năng đơn lẻ | Mô tả công việc, ví dụ điểm nghẽn và thước đo hiện tại |
| `hillclimb` | Tối ưu lặp nhiều vòng một chỉ số đo được | Mô tả công việc, ví dụ `"hillclimb <metric> toward <target>"` (mỗi lần một thay đổi, một phép đo) |
| `runtime-forensics` | Chẩn đoán tiến trình đang chạy (CPU, heap, CDP trace) | Mô tả công việc, ví dụ `"profile this live process"` hoặc `"capture a heap/CPU trace"` |
| `trace-forensics` | Chẩn đoán từ file trace hoặc capture có sẵn | Mô tả công việc, ví dụ `"analyze this cpuprofile / trace / spindump"` |
| `feature` | Xây hành vi mới qua nhiều file hoặc ranh giới | Mô tả công việc, ví dụ mục tiêu và tiêu chí hoàn thành kiểm chứng được |
| `refactoring` | Tái cấu trúc code mà không đổi hành vi | Mô tả công việc, ví dụ `"refactor <module> keeping behavior unchanged"` |
| `prototype` | Chốt ngã rẽ thiết kế bằng code nháp bỏ đi trước | Mô tả công việc, ví dụ `"prototype 2-3 approaches for <problem>"` |
| `visual-parity` | Đạt tương đương từng pixel UI qua so ảnh | Mô tả công việc, ví dụ `"match <target UI> with visual parity"` |
| `authoring-a-skill` | Tạo mới hoặc sửa một quy trình `SKILL.md` | `"/poteto-mode write a skill for <workflow>"` (chính thức) |
| `eval` | Chạy thử nghiệm mù đa model cho một skill | `"run the eval playbook"` (chính thức) |
| `babysit` | Đưa PR đang mở tới mức sẵn sàng merge (không tự merge) | `"babysit this pr"` hoặc `"check on pr 123"` (chính thức) |
| `shipping` | Kiểm chứng và land một stack PR đã xanh | `"land the stack"` (chính thức) |
| `autonomous-run` | Chạy một task tới khi đạt điều kiện dừng kiểm tra được | Mô tả công việc, ví dụ `"run until <predicate> is true"` (các cụm override tự hành chung như `"don't stop"` cũng áp dụng xuyên suốt các playbook) |
| `autopilot-full` | Xử lý hết hàng đợi các item sẵn sàng qua từng owner | `"full autopilot on this queue"` (chính thức) |
| `autopilot-stack` | Chạy hàng đợi PR xếp chồng nhưng dừng trước khi merge | `"stack them, don't ship"` (chính thức) |
| `session-pickup` | Nối lại công việc từ handoff hoặc nhánh trước đó | `"take over this branch"` (chính thức) |
| `pause-safely` | Dừng sạch ở ranh giới an toàn và ghi handoff | `"pause safely"` (chính thức) |
| `multi-phase-plan` | Lập kế hoạch đa PR kiểm chứng được, không viết code | Mô tả công việc, ví dụ `"write a multi-phase plan for <goal>"` |
| `worktree-cleanup` | Kiểm tra và dọn worktree, simulator không còn dùng | Mô tả công việc, ví dụ `"clean up old worktrees"` |
| `opening-a-pr` | Hoàn thiện, deslop và mở PR (bước cuối các playbook) | Tự chạy ở bước cuối của các playbook sửa code/skill |

Với các việc chuyên biệt không cần cả playbook, gọi thẳng skill: `/architect` (phác thảo type/ranh giới), `/tdd` (viết test trước), `/arena` (đấu song song nhiều phương án), `/interrogate` (phản biện đa model), `/thermos` hoặc `/no-comments` (kiểm tra trước merge), `/technical-writing` + `/unslop` (viết docs/PR), và `/reflect` hoặc `/recall` (rút bài học, dựng lại ngữ cảnh).

## 5. pstack trong repo này (Bank + Orca + Lead)

Repo này ghi đè hành vi mặc định của pstack bằng hai file mở rộng trong `prompts/pstack/` để khớp memory bank và điều phối qua Orca.
Xem [Orchestration](orchestration.md) để biết cơ chế Orca, bảng preset, cờ CLI, đổi account và vòng đời worker.

### Hai lớp mở rộng: `bank.md` và `orca.md`

- **`prompts/pstack/bank.md`** mở rộng 8 playbook (`feature`, `bug-fix`, `refactoring`, `opening-a-pr`, `shipping`, `pause-safely`, `session-pickup`, `autopilot-full`):
  - Chuyển worktree sang `.worktrees/<branch>` off `origin/<default-branch>` thay vì `isolation: "worktree"`.
  - Bỏ rebase nhánh đã push; thay bằng commit thoải mái rồi merge `origin/<default-branch>` trước khi mở PR.
  - Bắt buộc cập nhật trạng thái backlog (`prompts/protocol/kanban.md`), ghi session log (`prompts/protocol/log.md`), thêm bảng `## Asked vs delivered` vào PR body, và hỏi duyệt từng PR trước khi merge (xóa worktree sau khi merge).
  - Lưu handoff trong session log (`Handoff:`) thay vì cơ chế resume checkpoint riêng của pstack; trên hàng đợi autopilot, mọi lựa chọn đảo ngược được tự chốt kèm comment `DEFAULT:`.
- **`prompts/pstack/orca.md`** mở rộng 6 playbook (`feature`, `bug-fix`, `refactoring`, `perf-issue`, `investigation`, `autopilot-full`):
  - Giữ bước subagent trong phiên khi CLI đích trùng CLI của phiên, và chỉ đổi sang `orca orchestration worker-start` khi `prompts/protocol/dispatch.md` (`Target CLI` và `Route`) định tuyến vai trò sang CLI khác.
  - Định tuyến bước truy vết code của `investigation` bằng vai trò `researcher` (`prompts/agents/researcher.md`, model `judgment and prose`).
  - Áp dụng cờ model/effort theo từng CLI, tự đổi account khi `agy` chạm quota, và kiểm tra qua `worker.startOptions.launch.effective` theo `prompts/pstack/orca.md` và `prompts/pstack/models.md` (chi tiết tại [Orchestration](orchestration.md)).
  - Với `autopilot-full`, mỗi item ready được giao cho một Orca `/lead` riêng trong `.worktrees/<id>` thay vì subagent nền (vì `no-nested-subagent`).

### Định tuyến có điều kiện và preset (`prompts/protocol/dispatch.md`)

`Target CLI` trong `prompts/protocol/dispatch.md` chọn theo thứ tự ba bước: (1) CLI hoặc model bạn chỉ định luôn thắng ở mọi phiên; (2) nếu không, trong phiên đa CLI (`/dispatcher`, item lead, hoặc khi bạn yêu cầu nhiều CLI), chọn cột tương ứng trong preset (nếu ô là `agy` nhưng task ghi vào bank thì chuyển sang `opencode`); (3) các trường hợp còn lại, hoặc vai trò không có cột trong `Presets`, dùng CLI của phiên hiện tại.
Theo `Route`, CLI đích trùng CLI của phiên chạy bằng subagent trong phiên (giữ nguyên bước gốc), còn CLI khác chạy qua Orca worker.
Xem [Orchestration](orchestration.md) cho bảng preset (`cheap` mặc định, `cross-family`, `claude-only`) và `prompts/pstack/models.md` cho tên model cụ thể.

### `poteto-mode` vs `/lead`: ai chạy việc gì?

| Bước playbook | `poteto-mode` chạy một mình | Dưới `/lead` (preset `cheap`) |
|---|---|---|
| Viết code (`feature`, `refactoring` vs `bug-fix`, `perf-issue`) | Subagent trong phiên theo dòng tương ứng của CLI hiện tại | Worker Orca `implementer` trên `agy` (model theo hàng `feature, refactoring`, `bug-fix`, hoặc `perf-issue` của `prompts/pstack/models.md`); trùng CLI giữ trong phiên |
| Review | Subagent độc lập trong phiên | Worker Orca `reviewer` trên `agy` (model theo hàng `reviewer` của `prompts/pstack/models.md`) đọc `prompts/agents/reviewer.md` và khoảng SHA |
| Fail review 2 lần → escalation | Quy tắc riêng của repo; `poteto-mode` độc lập chỉ dùng `strongest judgment` khi bạn chỉ định cho task hoặc 2 lượt `xhigh` cùng brief trên model gốc đã trượt kiểm tra | Chạy lại worker Orca `implementer` trên `agy` theo hàng `escalation` của `prompts/pstack/models.md` |
| `no-comments`, `/thermos` | Subagent trong phiên | Luôn chạy tại chỗ trong phiên Claude (`prompts/pstack/orca.md`) |
| `investigation` (truy vết code) | Subagent trong phiên trên CLI hiện tại | `researcher` (`prompts/agents/researcher.md`, `judgment and prose` → worker Orca `agy` ở preset `cheap`) |
| `arena` | Subagent của skill `arena` trong phiên | Chạy trên CLI của phiên (`claude`) qua subagent `arena` (không có cột trong `Presets` của `dispatch.md`) |
| Follow-up cơ học (merge nhánh mặc định, chạy lại check) | Xử lý trong phiên hoặc qua subagent | Worker Orca `agy` mới (hàng `feature, refactoring`); không dùng `orca orchestration send` trên dispatch Claude |
| `opening-a-pr` / `shipping` | Commit, rebase (hoặc merge theo `bank.md`), mở PR, land khi được duyệt | Lead merge `origin/<default-branch>` (không rebase), mở PR, ghi log, gửi `worker_done`; không tự merge |

`autopilot-full` mở một Orca `/lead` cho mỗi item `ready`, ở bất kỳ phiên nào.

Theo `prompts/commands/lead/SKILL.md`, `/lead` tự giữ: lập kế hoạch và chia unit cho item, viết brief và đọc diff/báo cáo, thao tác git worktree/merge (merge `origin/<default-branch>`, merge worktree con và `git worktree remove`), chỉ sửa backlog item và session log (không sửa code của task), và báo cáo PR sẵn sàng merge.

### Vai trò của repo vs agent của pstack (`prompts/agents/`)

| Vai trò repo (`prompts/agents/`) | Loại | Agent / bước pstack tương ứng |
|---|---|---|
| `implementer` | Vai trò lõi | Bước delegate viết code trong `feature`, `bug-fix`, `refactoring`, `perf-issue` và lần chạy `escalation` |
| `reviewer` | Vai trò lõi | Review độc lập diff/artifact trước `worker_done` hoặc PR (`APPROVE` / `CHANGES` / `REJECT`) |
| `researcher` | Vai trò lõi | Bước truy vết code của `investigation` ("Trace the code the question is about.") |
| `thinker` | Vai trò lõi | Vai trò đã đăng ký và có cột trong `Presets`; hiện chưa có bước pstack nào định tuyến tới |
| `dumbee` | Vai trò lõi | Trả lời một tra cứu đơn giản (file, grep, liệt kê hoặc output ngắn được chỉ định) trực tiếp từ nguồn |
| `poteto-agent` | Spec mỏng | Trỏ sang `pstack:poteto-agent` (`agents/poteto-agent.md`) cho delegate viết code/hỗ trợ trong `/poteto-mode` |
| `comment-sicko` | Spec mỏng | Trỏ sang `pstack:comment-sicko` (`agents/comment-sicko.md`) cho `no-comments` |
| `thermo-nuclear-reviewer` | Spec mỏng | Trỏ sang `pstack:thermo-nuclear-review-subagent` và `pstack:thermo-nuclear-code-quality-review-subagent` cho `/thermos` |

### Khi nào dùng `/dispatcher` vs `autopilot-full` vs `/lead`

Xem [Orchestration](orchestration.md) để biết định nghĩa đầy đủ của Brainstormer (`prompts/commands/brainstormer/SKILL.md`), Dispatcher (`prompts/commands/dispatcher/SKILL.md`) và Lead (`prompts/commands/lead/SKILL.md`).

- **`/dispatcher`**: phiên điều phối dài hạn cho dự án, nhận item từ bạn hoặc `/brainstormer`, mở một Orca `/lead` cho mỗi item, chuyển lane kanban (`--by dispatcher`) và gom các PR sẵn sàng merge chờ bạn duyệt; dùng khi chạy hàng đợi dự án hoặc nhận bàn giao từ `/brainstormer`.
- **`"full autopilot on this queue"` (`autopilot-full`)**: playbook của `/poteto-mode` tự lấy các item `ready` từ `bank backlog list`, mở một Orca `/lead` cho từng item tại `.worktrees/<id>` và tự chốt lựa chọn đảo ngược bằng comment `DEFAULT:`; dùng khi muốn xả hàng đợi tự động mà không cần mở phiên `/dispatcher` riêng.
- **`/lead <id>` trực tiếp**: chạy một backlog item từ đầu đến cuối trong `.worktrees/<id>` và báo cáo thẳng cho bạn không qua dispatcher; dùng cho một item khó cần bạn theo dõi trực tiếp.

Các cụm ghi đè autopilot trên `/lead` hoạt động thông qua `poteto-mode`, vì `/lead` (`prompts/commands/lead/SKILL.md`) gọi `poteto-mode` và kế thừa các session override của `skills/poteto-mode/SKILL.md`:

```text
/lead <item-id> — run until done, be fully autonomous
```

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
