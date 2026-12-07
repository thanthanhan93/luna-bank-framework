// Collects audit report data, curate cache metrics, and period-summarized measure views. Used by: tools/audit-dashboard.mjs, tools/audit-dashboard/render.mjs, tools/audit-dashboard/render-charts.mjs, tools/audit-dashboard/render-tabs.mjs, tools/audit-dashboard/verify.mjs, tools/audit-dashboard.test.mjs.
import { existsSync, openSync, closeSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BANK, ROOT } from '../../bin/infra/roots.mjs';
import { DAY_MS, cfg } from '../../bin/infra/config.mjs';
import { today, clock } from '../../bin/infra/time.mjs';
import { tryJson, parseJsonLines } from '../../bin/infra/util.mjs';

const RUN_DIR_RE = /^\d{8}-\d{6}-/;

const MEASURES_META = [
  { id: 'session-cost-usd-per-week', tab: 'overview', section: 'kpi', q: 'Chi phí session mỗi tuần là bao nhiêu?', qEn: 'How much do sessions cost per week?', unitLabel: 'USD / tuần', unitLabelEn: 'USD / week', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'USD', mode: 'sum-platforms' },
  { id: 'sessions-per-week', tab: 'overview', section: 'kpi', q: 'Mỗi tuần chạy bao nhiêu session?', qEn: 'How many sessions run per week?', unitLabel: 'session / tuần', unitLabelEn: 'sessions / week', good: 'steady', goodLabel: 'tốt = ổn định', goodLabelEn: 'good = steady', unit: 'session', mode: 'sum-platforms' },
  { id: 'session-cache-hit-share', tab: 'overview', section: 'kpi', q: 'Tỉ lệ prompt token hit cache?', qEn: 'Share of prompt tokens hitting cache?', unitLabel: '% cached', unitLabelEn: '% cached', good: 'up', goodLabel: 'tốt = tăng', goodLabelEn: 'good = up', unit: '%', scale: 100, mode: 'weighted-platforms' },
  { id: 'curate-success-share', tab: 'overview', section: 'kpi', q: 'Tỉ lệ run curate thành công?', qEn: 'Share of curate runs succeeding?', unitLabel: '% run', unitLabelEn: '% of runs', good: 'up', goodLabel: 'tốt = tăng', goodLabelEn: 'good = up', unit: '%', scale: 100, mode: 'single' },
  { id: 'guard-block-fires-per-session', tab: 'overview', section: 'kpi', q: 'Guard block kích hoạt bao nhiêu lần / session?', qEn: 'How many guard blocks fire per session?', unitLabel: 'lần / session', unitLabelEn: 'fires / session', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'lần/session', mode: 'sum-guard-platforms' },
  { id: 'knowledge-notes-created-per-week', tab: 'overview', section: 'kpi', q: 'Số knowledge note tạo mới mỗi tuần?', qEn: 'New knowledge notes created per week?', unitLabel: 'note / tuần', unitLabelEn: 'notes / week', good: 'up', goodLabel: 'tốt = tăng', goodLabelEn: 'good = up', unit: 'note', mode: 'sum-scopes' },
  { id: 'sessions-per-cli-role-week', tab: 'overview', section: 'breakdown', q: 'CLI và role nào chạy nhiều session nhất trong tuần?', qEn: 'Which CLIs and roles run the most sessions per week?', unitLabel: 'Trái: session / tuần theo CLI · Phải: tuần hiện tại theo CLI x role', unitLabelEn: 'Left: sessions / week by CLI · Right: current week by CLI x role', good: 'steady', goodLabel: 'tốt = tỉ lệ ổn định', goodLabelEn: 'good = steady share', unit: 'session', mode: 'sum-all' },
  { id: 'cost-by-model', tab: 'overview', section: 'breakdown', q: 'Chi phí session mỗi tuần chia theo model ra sao?', qEn: 'How does weekly session cost split by model?', unitLabel: 'Trục X: tuần · Trục Y: USD ($)', unitLabelEn: 'X-axis: weeks · Y-axis: USD ($)', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'USD', mode: 'sum-all' },
  { id: 'role-model-cost-week', tab: 'overview', section: 'breakdown', q: 'Chi phí tuần theo nhóm role và model ra sao?', qEn: 'How does weekly cost split by role group and model?', unitLabel: 'Bảng theo CLI (role x model, $/session, item, độ phủ) & xu hướng theo role', unitLabelEn: 'Per-CLI tables (role x model, $/session, item, coverage) & trend by role', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'USD', mode: 'role-model-cost' },
  { id: 'tokens-by-role-week', tab: 'overview', section: 'breakdown', q: 'Token mới (fresh tokens) mỗi tuần theo role và backlog item?', qEn: 'Weekly fresh tokens by role and backlog item?', unitLabel: 'Bảng CLI x role & bảng theo item (in + out + cacheWrite)', unitLabelEn: 'CLI x role & per-item tables (in + out + cacheWrite)', good: 'steady', goodLabel: 'chỉ để xem, không có ngưỡng', goodLabelEn: 'for reading only, no bar', unit: 'tokens', mode: 'tokens-by-role' },
  { id: 'cost-by-project', tab: 'overview', section: 'breakdown', q: 'Project nào tiêu tốn nhiều chi phí session nhất?', qEn: 'Which projects burn the most session cost?', unitLabel: 'Tổng chi phí theo project (USD)', unitLabelEn: 'Total cost by project (USD)', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'USD', mode: 'sum-all' },
  { id: 'cost-by-cli', tab: 'overview', section: 'breakdown', q: 'Chi phí session mỗi tuần chia theo CLI ra sao?', qEn: 'How does weekly session cost split by CLI?', unitLabel: 'Trục X: tuần · Trục Y: USD ($)', unitLabelEn: 'X-axis: weeks · Y-axis: USD ($)', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'USD', mode: 'sum-platforms' },

  { id: 'curate-failed-run-share', tab: 'curate', section: 1, q: 'Tỉ lệ run curate thất bại?', qEn: 'Share of curate runs failing?', unitLabel: '% run fail', unitLabelEn: '% failed runs', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: '%', scale: 100, mode: 'main-breakdown' },
  { id: 'curate-dropped-items-per-run', tab: 'curate', section: 1, q: 'Số mục bị bỏ (dropped) mỗi run?', qEn: 'Items dropped per run?', unitLabel: 'mục bị bỏ / run', unitLabelEn: 'items dropped / run', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'mục/run', mode: 'single' },
  { id: 'curate-omissions-per-run', tab: 'curate', section: 1, q: 'Số lỗi bỏ sót (omission) mỗi run?', qEn: 'Omissions per run?', unitLabel: 'omission / run', unitLabelEn: 'omissions / run', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'lỗi/run', mode: 'single' },
  { id: 'curate-fix-prs-per-month', tab: 'curate', section: 1, q: 'Mỗi tháng cần bao nhiêu fix PR cho curate?', qEn: 'How many fix PRs does curate need per month?', unitLabel: 'fix PR / tháng', unitLabelEn: 'fix PRs / month', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'PR', gh: true, mode: 'single' },
  { id: 'curate-duration-and-manual-share', tab: 'curate', section: 1, q: 'Mỗi run curate mất bao lâu và bao nhiêu % chạy tay?', qEn: 'How long does a curate run take and what share runs manually?', unitLabel: 'Trung vị thời lượng & % chạy tay (manual)', unitLabelEn: 'Median duration & manual share', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'ms', mode: 'duration-manual' },
  { id: 'curate-usd-burned', tab: 'curate', section: 2, q: 'Mỗi tuần đốt bao nhiêu USD cho curate?', qEn: 'How much USD does curate burn per week?', unitLabel: 'USD / tuần', unitLabelEn: 'USD / week', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'USD', mode: 'single' },
  { id: 'curate-role-cost-and-timeouts', tab: 'curate', section: 2, q: 'Role nào tốn tiền nhất mỗi lần gọi và hay bị timeout?', qEn: 'Which role costs the most per call and times out most often?', unitLabel: 'Chi phí trung bình ($/lần) & tỉ lệ timeout (%)', unitLabelEn: 'Avg cost ($/call) & timeout share (%)', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'USD', mode: 'role-cost-timeout' },
  { id: 'curate-usd-per-kept-item', tab: 'curate', section: 2, q: 'Chi phí curate cho mỗi mục được giữ lại?', qEn: 'Curate cost per kept item?', unitLabel: 'USD / mục giữ lại', unitLabelEn: 'USD / kept item', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'USD', mode: 'single' },
  { id: 'curate-written-invalidated-share', tab: 'curate', section: 4, q: 'Tỉ lệ note do curate viết bị hủy (invalidated)?', qEn: 'Share of curate-written notes later invalidated?', unitLabel: '% note curate bị gắn invalid_at / sửa sai (nhóm Survives)', unitLabelEn: '% of curate notes marked invalid_at / wrongly fixed (Survives group)', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: '%', scale: 100, mode: 'single' },
  { id: 'curate-accept-share', tab: 'curate', section: 4, q: 'Tỉ lệ bản nháp được chấp nhận?', qEn: 'Share of drafts accepted?', unitLabel: '% bản nháp (note + skill + rule) được giữ lại', unitLabelEn: '% of drafts (notes + skills + rules) kept', good: 'up', goodLabel: 'tốt = tăng', goodLabelEn: 'good = up', unit: '%', scale: 100, mode: 'weighted-layers' },
  { id: 'curate-accepted-items-per-run', tab: 'curate', section: 4, q: 'Số mục được chấp nhận mỗi run?', qEn: 'Items accepted per run?', unitLabel: 'mục / run', unitLabelEn: 'items / run', good: 'up', goodLabel: 'tốt = tăng', goodLabelEn: 'good = up', unit: 'mục/run', mode: 'accepted-items' },
  { id: 'curate-finding-share-by-kind', tab: 'curate', section: 4, q: 'Phân loại lỗi curate tự bắt được (findings)?', qEn: 'Breakdown of findings curate catches itself?', unitLabel: '% findings theo loại', unitLabelEn: '% findings by kind', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: '%', scale: 100, mode: 'max-row' },
  { id: 'curate-decline-reasons-by-layer', tab: 'curate', section: 4, q: 'Lý do rule, skill và note bị từ chối / bỏ qua?', qEn: 'Why are rules, skills and notes declined / skipped?', unitLabel: '% bị từ chối theo layer', unitLabelEn: '% declined by layer', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: '%', scale: 100, mode: 'decline-reasons' },

  { id: 'orchestrate-handoff-to-merge-hours-median', tab: 'orchestrate', section: 1, q: 'Các task orchestrate có đang merge nhanh hơn không?', qEn: 'Are orchestrate tasks merging faster?', unitLabel: 'Trục X: tuần · Trục Y: trung vị giờ (handoff -> merge)', unitLabelEn: 'X-axis: weeks · Y-axis: median hours (handoff -> merge)', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'giờ', orca: true, mode: 'single' },
  { id: 'backlog-throughput-and-merge-time', tab: 'orchestrate', section: 1, q: 'Mỗi tuần có bao nhiêu backlog item đi từ dispatch tới merge?', qEn: 'How many backlog items go from dispatch to merge each week?', unitLabel: 'Trục X: tuần · Trục Y: số item (done, dispatch, merge) & thời gian trung vị', unitLabelEn: 'X-axis: weeks · Y-axis: item counts (done, dispatch, merge) & median time', good: 'up', goodLabel: 'tốt = số lượng tăng, thời gian giảm', goodLabelEn: 'good = count up, time down', unit: 'item', mode: 'backlog-throughput' },
  { id: 'unit-minutes-by-role', tab: 'orchestrate', section: 1, q: 'Mỗi unit của từng role chạy bao nhiêu phút (dispatch tới unit:done)?', qEn: 'How many minutes does a unit of each role run (dispatch to unit:done)?', unitLabel: 'Bảng CLI x role: p50 và p95 phút', unitLabelEn: 'CLI x role table: p50 and p95 minutes', good: 'steady', goodLabel: 'chỉ để xem, không có ngưỡng', goodLabelEn: 'for reading only, no bar', unit: 'phút', mode: 'unit-minutes' },
  { id: 'silent-exits-by-role', tab: 'orchestrate', section: 1, q: 'Bao nhiêu dispatch không bao giờ có unit:done?', qEn: 'How many dispatches never reach unit:done?', unitLabel: 'Bảng CLI x role: số dispatch im lặng / tổng dispatch', unitLabelEn: 'CLI x role table: silent dispatches / all dispatches', good: 'steady', goodLabel: 'chỉ để xem, không có ngưỡng', goodLabelEn: 'for reading only, no bar', unit: 'dispatch', mode: 'silent-exits' },
  { id: 'orchestrate-usd-per-run', tab: 'orchestrate', section: 2, q: 'Chi phí trung vị mỗi run orchestrate?', qEn: 'Median cost per orchestrate run?', unitLabel: 'USD / run', unitLabelEn: 'USD / run', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'USD', orca: true, mode: 'latest-suffix' },
  { id: 'subagent-cost-share', tab: 'orchestrate', section: 2, q: 'Tỉ trọng chi phí dành cho subagent?', qEn: 'Cost share going to subagents?', unitLabel: '% chi phí session', unitLabelEn: '% of session cost', good: 'steady', goodLabel: 'tốt = cân bằng', goodLabelEn: 'good = balanced', unit: '%', scale: 100, mode: 'subagent-share' },
  { id: 'orchestrate-prompt-bytes', tab: 'orchestrate', section: 2, q: 'Bộ file prompt orchestrate nặng bao nhiêu bytes hiện tại?', qEn: 'How many bytes do orchestrate prompt files weigh now?', unitLabel: 'bytes (ảnh chụp repo)', unitLabelEn: 'bytes (repo snapshot)', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'bytes', mode: 'single' },
  { id: 'cost-per-merged-pr', tab: 'orchestrate', section: 2, q: 'Chi phí session trung bình cho mỗi PR đã merge?', qEn: 'Session cost per merged PR?', unitLabel: 'USD / PR merge', unitLabelEn: 'USD / merged PR', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'USD', mode: 'single' },
  { id: 'idle-time-and-cache-rewrite-by-role', tab: 'orchestrate', section: 2, q: 'Thời gian chờ (>=5 phút) và token cache rewrite theo role?', qEn: 'Idle time (>=5m turn gaps) and cache rewrite tokens by role?', unitLabel: 'Bảng theo role: phút chờ, token rewrite, số session', unitLabelEn: 'By role: idle minutes, rewrite tokens, sessions', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'phút', mode: 'idle-rewrite' },
  { id: 'compactions-by-role', tab: 'orchestrate', section: 2, q: 'Số lần compact mỗi session theo role?', qEn: 'Compactions per session by role?', unitLabel: 'lần / session theo role', unitLabelEn: 'compactions / session by role', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'lần/session', mode: 'max-row' },
  { id: 'orchestrate-owner-turns-per-run', tab: 'orchestrate', section: 3, q: 'Owner cần bao nhiêu lượt để điều hướng một run?', qEn: 'How many owner turns to steer one run?', unitLabel: 'lượt owner / run', unitLabelEn: 'owner turns / run', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'lượt/run', orca: true, mode: 'single' },
  { id: 'autonomy-turn-class-share', tab: 'orchestrate', section: 3, q: 'Agent có đang tự xử lý nhiều lượt hơn không?', qEn: 'Are agents handling more turns autonomously?', unitLabel: 'Trục X: tuần · Trục Y: % số lượt chạy', unitLabelEn: 'X-axis: weeks · Y-axis: % of turns', good: 'up', goodLabel: 'tốt = tự chủ tăng', goodLabelEn: 'good = more autonomy', unit: '%', scale: 100, orca: true, mode: 'max-row' },
  { id: 'unwanted-stop-or-workaround-share', tab: 'orchestrate', section: 3, q: 'Tỉ lệ run gặp dừng ngoài ý muốn hoặc workaround?', qEn: 'Share of runs hitting unwanted stops or workarounds?', unitLabel: 'Trục X: tuần · Trục Y: % run', unitLabelEn: 'X-axis: weeks · Y-axis: % of runs', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: '%', scale: 100, orca: true, mode: 'single' },
  { id: 'consistency-run-kind-share', tab: 'orchestrate', section: 3, q: 'Cơ cấu loại công việc (run kind) có ổn định qua các tuần?', qEn: 'Is the run-kind mix stable across weeks?', unitLabel: 'Trục X: tuần · Trục Y: % run theo loại', unitLabelEn: 'X-axis: weeks · Y-axis: % of runs by kind', good: 'steady', goodLabel: 'tốt = tỉ lệ ổn định', goodLabelEn: 'good = steady share', unit: '%', scale: 100, orca: true, mode: 'max-row' },
  { id: 'verified-body-complete', tab: 'orchestrate', section: 4, q: 'Tỉ lệ PR có phần mô tả xác minh (verified body) đầy đủ?', qEn: 'Share of PRs with a complete verified body?', unitLabel: 'Trục X: tuần · Trục Y: % PR đạt chuẩn', unitLabelEn: 'X-axis: weeks · Y-axis: % of PRs up to standard', good: 'up', goodLabel: 'tốt = tăng', goodLabelEn: 'good = up', unit: '%', scale: 100, orca: true, mode: 'single' },
  { id: 'hq-no-rework-share-proxy', tab: 'orchestrate', section: 4, q: 'Tỉ lệ PR merge xong không phải mở PR sửa lại (rework)?', qEn: 'Share of merged PRs needing no rework PR?', unitLabel: '% PR đã merge không phát sinh rework trong 14 ngày', unitLabelEn: '% of merged PRs with no rework within 14 days', good: 'up', goodLabel: 'tốt = tăng', goodLabelEn: 'good = up', unit: '%', scale: 100, gh: true, mode: 'single' },
  { id: 'fix-prs-per-merged-pr', tab: 'orchestrate', section: 4, q: 'Tỉ lệ fix PR trên mỗi PR đã merge?', qEn: 'Fix PRs per merged PR?', unitLabel: 'tỉ lệ / tháng', unitLabelEn: 'ratio / month', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'tỉ lệ', gh: true, mode: 'single' },
  { id: 'review-first-pass-and-rounds', tab: 'orchestrate', section: 4, q: 'Tỉ lệ review duyệt ngay lượt đầu và số vòng review mỗi item?', qEn: 'First-pass review approval share and review rounds per item?', unitLabel: '% duyệt lượt 1 & trung vị/p95 vòng review', unitLabelEn: '% first-pass approval & median/p95 rounds', good: 'up', goodLabel: 'tốt = tăng', goodLabelEn: 'good = up', unit: '%', scale: 100, mode: 'review-first-pass' },
  { id: 'role-map-misses-per-week', tab: 'orchestrate', section: 5, q: 'Role-map bị miss bao nhiêu lần và worker chờ bao lâu?', qEn: 'How often do role-map misses happen and how long do workers wait?', unitLabel: 'Trục X: tuần · Trục Y: số lần miss & trung vị thời gian chờ (ms)', unitLabelEn: 'X-axis: weeks · Y-axis: miss count & median wait (ms)', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'lần', mode: 'single' },
  { id: 'role-invariants', tab: 'orchestrate', section: 5, q: 'Các phiên lead, dispatcher và brainstormer vi phạm bao nhiêu invariant mỗi tuần?', qEn: 'How many role-invariant violations occur per week across lead, dispatcher and brainstormer sessions?', unitLabel: 'số lần vi phạm / tuần (kèm session checked & session ID)', unitLabelEn: 'violations / week (with checked sessions & session IDs)', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'vi phạm', mode: 'role-invariants' },
  { id: 'hook-latency-by-event', tab: 'orchestrate', section: 5, q: 'Độ trễ hook bank theo từng sự kiện (p50 / p95 ms)?', qEn: 'Bank hook latency by event (p50 / p95 ms)?', unitLabel: 'Bảng theo sự kiện: p50 ms, p95 ms, n', unitLabelEn: 'By event: p50 ms, p95 ms, n', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'ms', mode: 'hook-latency' },
  { id: 'adapter-fix-commit-rate', tab: 'orchestrate', section: 5, q: 'Tỉ lệ commit sửa lỗi trên adapters/ mỗi tuần?', qEn: 'Weekly fix-commit share on adapters/?', unitLabel: '% commit fix trên adapters/', unitLabelEn: '% fix commits on adapters/', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: '%', scale: 100, mode: 'single' },

  { id: 'knowledge-notes-invalidated-per-week', tab: 'bank-memory', section: 1, q: 'Knowledge có đang tăng nhanh hơn tốc độ cũ/hủy không?', qEn: 'Is knowledge growing faster than invalidation?', unitLabel: 'Trục X: tuần · Trục Y: số note', unitLabelEn: 'X-axis: weeks · Y-axis: note count', good: 'down', goodLabel: 'tốt = tạo mới > hủy', goodLabelEn: 'good = created > invalidated', unit: 'note', mode: 'sum-scopes' },
  { id: 'knowledge-notes-unread-90d', tab: 'bank-memory', section: 1, q: 'Bao nhiêu note đang hoạt động chưa từng được đọc trong 90 ngày?', qEn: 'How many active notes were never read in 90 days?', unitLabel: 'Số note & % tổng note đang hoạt động', unitLabelEn: 'Note count & % of active notes', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'note', mode: 'list-platforms' },
  { id: 'knowledge-read-count', tab: 'bank-memory', section: 1, q: 'Số lượt đọc knowledge note mỗi tuần?', qEn: 'Knowledge note reads per week?', unitLabel: 'Trục X: tuần · Trục Y: lượt đọc / tuần', unitLabelEn: 'X-axis: weeks · Y-axis: reads / week', good: 'up', goodLabel: 'tốt = tăng', goodLabelEn: 'good = up', unit: 'lượt', mode: 'sum-platforms' },
  { id: 'knowledge-summary-defects-share', tab: 'bank-memory', section: 1, q: 'Tỉ lệ note có lỗi summary (thiếu hoặc >80 ký tự)?', qEn: 'Share of notes with summary defects (missing or >80 chars)?', unitLabel: '% note đang hoạt động', unitLabelEn: '% of active notes', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: '%', scale: 100, mode: 'weighted-scopes' },
  { id: 'bank-search-calls-per-session', tab: 'bank-memory', section: 2, q: 'Agent gọi bank search bao nhiêu lần mỗi session?', qEn: 'How often do agents call bank search per session?', unitLabel: 'Trục X: tuần · Trục Y: lần gọi / session', unitLabelEn: 'X-axis: weeks · Y-axis: calls / session', good: 'up', goodLabel: 'tốt = tăng', goodLabelEn: 'good = up', unit: 'lần/session', mode: 'weighted-platforms' },
  { id: 'bank-search-zero-hit-share', tab: 'bank-memory', section: 2, q: 'Tỉ lệ lệnh bank search trả về 0 kết quả (zero-hit)?', qEn: 'Share of bank searches returning zero hits?', unitLabel: 'Trục X: tuần · Trục Y: % zero-hit', unitLabelEn: 'X-axis: weeks · Y-axis: % zero-hit', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: '%', scale: 100, mode: 'weighted-platforms' },
  { id: 'session-start-chars', tab: 'bank-memory', section: 3, q: 'Context đầu session có đang nằm dưới ngưỡng phình (12k)?', qEn: 'Is session-start context below the bloat threshold (12k)?', unitLabel: 'Trục X: tuần · Trục Y: ký tự inject đầu session', unitLabelEn: 'X-axis: weeks · Y-axis: session-start chars', good: 'down', goodLabel: 'tốt = giảm (< 12k)', goodLabelEn: 'good = down (< 12k)', unit: 'ký tự', mode: 'max-scope' },
  { id: 'session-start-composition', tab: 'bank-memory', section: 3, q: 'Thành phần context đầu session gồm những gì mỗi tuần?', qEn: 'What makes up session-start context each week?', unitLabel: 'Trục X: tuần · Trục Y: ký tự (rules, index, skills)', unitLabelEn: 'X-axis: weeks · Y-axis: chars (rules, index, skills)', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'ký tự', mode: 'start-composition' },
  { id: 'skill-miss-share', tab: 'bank-memory', section: 4, q: 'Tỉ lệ skill bị bỏ lỡ trigger và những skill nào chưa từng nạp?', qEn: 'Share of missed skill triggers and which skills never loaded?', unitLabel: '% bỏ lỡ', unitLabelEn: '% missed', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: '%', scale: 100, mode: 'skill-miss' },
  { id: 'rule-skill-stock', tab: 'bank-memory', section: 5, q: 'Tồn kho rule & learned skill theo scope mỗi tuần (số lượng & token)?', qEn: 'Weekly rule & learned-skill stock by scope (count & tokens)?', unitLabel: 'Trục X: tuần · Trục Y: tổng token (kèm số mục)', unitLabelEn: 'X-axis: weeks · Y-axis: total tokens (with counts)', good: 'down', goodLabel: 'tốt = gọn, không phình', goodLabelEn: 'good = lean, no bloat', unit: 'tokens', mode: 'rule-skill-stock' },
  { id: 'cleanup-actions-per-month', tab: 'bank-memory', section: 5, q: 'Mỗi tháng thực hiện những thao tác dọn dẹp nào?', qEn: 'Which cleanup actions run each month?', unitLabel: 'Số lượt dọn dẹp & token cắt giảm theo loại', unitLabelEn: 'Cleanup counts & tokens saved by kind', good: 'steady', goodLabel: 'tốt = dọn đều định kỳ', goodLabelEn: 'good = regular cleanup', unit: 'lượt', mode: 'cleanup-actions' },
  { id: 'cleanup-tokens-saved-per-batch', tab: 'bank-memory', section: 5, q: 'Mỗi đợt dọn dẹp tiết kiệm được bao nhiêu token?', qEn: 'How many tokens does each cleanup batch save?', unitLabel: 'Token cắt giảm mỗi đợt (batch) dọn dẹp', unitLabelEn: 'Tokens saved per cleanup batch', good: 'up', goodLabel: 'tốt = cắt giảm đều', goodLabelEn: 'good = steady reduction', unit: 'tokens', mode: 'cleanup-batches' },
  { id: 'rule-skill-stock-flow', tab: 'bank-memory', section: 5, q: 'Tăng trưởng vs dọn dẹp: token thêm mới và cắt giảm mỗi tháng?', qEn: 'Growth vs cleanup: tokens added and removed per month?', unitLabel: 'Trục X: tháng · Trục Y: nghìn token (k tok)', unitLabelEn: 'X-axis: months · Y-axis: thousand tokens (k tok)', good: 'steady', goodLabel: 'tốt = dọn theo kịp tốc độ thêm', goodLabelEn: 'good = cleanup keeps pace with additions', unit: 'tokens', mode: 'stock-flow' },
  { id: 'guard-inject-fires-per-session', tab: 'bank-memory', section: 6, q: 'Guard inject kích hoạt bao nhiêu lần mỗi session?', qEn: 'How many guard injects fire per session?', unitLabel: 'Trục X: tuần · Trục Y: lần / session', unitLabelEn: 'X-axis: weeks · Y-axis: fires / session', good: 'steady', goodLabel: 'tốt = ổn định', goodLabelEn: 'good = steady', unit: 'lần/session', mode: 'sum-guard-platforms' },
  { id: 'guard-pass-fail-and-top-5', tab: 'bank-memory', section: 6, q: 'Guard nào chạy nhiều nhất và tỉ lệ pass / fail ra sao?', qEn: 'Which guards run most and what are the pass / fail shares?', unitLabel: '% pass/fail & top 5 guard', unitLabelEn: '% pass/fail & top 5 guards', good: 'down', goodLabel: 'tốt = fail giảm', goodLabelEn: 'good = fewer fails', unit: '%', scale: 100, mode: 'guard-top5' },
  { id: 'corrects-lines-per-month', tab: 'bank-memory', section: 7, q: 'Mỗi tháng ghi nhận bao nhiêu dòng sửa sai (CORRECTS)?', qEn: 'How many CORRECTS lines are recorded per month?', unitLabel: 'Trục X: tháng · Trục Y: số dòng', unitLabelEn: 'X-axis: months · Y-axis: line count', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'dòng', mode: 'month-total' },
  { id: 'recorded-mistakes', tab: 'bank-memory', section: 7, q: 'Mỗi tháng ghi nhận bao nhiêu lỗi (recorded mistakes)?', qEn: 'How many mistakes are recorded per month?', unitLabel: 'lỗi / tháng', unitLabelEn: 'mistakes / month', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'lỗi', mode: 'month-total' },
  { id: 'tool-errors-per-session', tab: 'bank-memory', section: 7, q: 'Mỗi session phát sinh bao nhiêu lỗi tool và lỗi nào nhiều nhất?', qEn: 'How many tool errors per session and which are most common?', unitLabel: 'Trục X: tuần · Trục Y: lỗi / session · Phải: top 6 loại lỗi tool', unitLabelEn: 'X-axis: weeks · Y-axis: errors / session · Right: top 6 tool error kinds', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'lỗi/session', mode: 'single' },
];

const META_BY_ID = new Map(MEASURES_META.map(m => [m.id, m]));

export const plain = s => String(s ?? '').replace(/[\u2013\u2014]/g, '-');

export function isoWeek(d = new Date()) {
  const dt = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dow = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dow);
  const y = dt.getUTCFullYear();
  const w = Math.ceil(((/** @type {number} */ (/** @type {unknown} */ (dt)) - Date.UTC(y, 0, 1)) / DAY_MS + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

export function defaultOutputPath(bank = BANK, now = Date.now()) {
  return join(bank, 'work', 'luna-bank-framework', 'docs', 'audit-measures-dashboard', `${today(new Date(now))}-audit-measures-dashboard.html`);
}

function parseJson(s) {
  try { return JSON.parse(s); } catch { return null; }
}

function readJsonLines(file) {
  let raw = '';
  try { raw = readFileSync(file, 'utf8'); }
  catch (e) { if (e?.code !== 'ENOENT') console.error(`bank: ${file}: ${e.message}`); return []; }
  return parseJsonLines(raw, file).filter(obj => obj && typeof obj === 'object');
}

function classifyFinding(f) {
  const msg = String(f.message ?? '');
  if (/summary|80/.test(msg)) return 'summary > 80 chars';
  if (/quote|log line|evidence/.test(msg)) return 'quote / evidence';
  if (/frontmatter|format/.test(msg)) return 'frontmatter';
  if (/duplicate|already|overlap/.test(msg)) return 'duplicate';
  if (/path|missing|exists/.test(msg)) return 'file / path';
  return f.step || 'other';
}

const isGlobalTarget = (item) => item?.scope === 'global' || /^global\//.test(String(item?.target ?? '')) || /\/global\//.test(String(item?.target ?? ''));
const itemKindOf = (item) => (item?.kind === 'rule' || /^rules\//.test(String(item?.target ?? ''))) ? 'rule' : 'skill';

export function readCurateCache(bank, now = Date.now()) {
  const root = join(bank, '.cache', 'curate');
  const empty = {
    totalRuns: 0, okRuns: 0, failRuns: 0, manualRuns: 0, totalCost: 0, failedCost: 0, totalDurationMs: 0, durCount: 0,
    runs: [], daily: [], failClasses: new Map(), failSteps: new Map(), roleStats: new Map(), roleCalls: 0, totalRoleCost: 0,
    retryCalls: 0, retryCost: 0, retryByRole: new Map(), retryCostByRole: new Map(),
    claimsFact: 0, claimsLesson: 0, notesNew: 0, notesUpdated: 0, notesSkip: 0,
    draftsTotal: 0, draftsSkipped: 0, draftsSkill: 0, draftsRule: 0,
    appliedCount: 0, appliedSkill: 0, appliedRule: 0, declinedCount: 0, vetoedCount: 0,
    scopeCounts: { note: { project: 0, global: 0 }, skill: { project: 0, global: 0 }, rule: { project: 0, global: 0 } },
    declineReasons: new Map(), reviewMinSamples: [], findingsCount: 0, findingsSev: new Map(), findingsByKind: new Map(),
  };
  if (!existsSync(root)) return empty;

  const runs = readJsonLines(join(root, 'runs.jsonl'));
  const failClasses = new Map();
  const failSteps = new Map();
  const byDay = new Map();
  let okRuns = 0, failRuns = 0, manualRuns = 0, totalCost = 0, failedCost = 0, totalDurationMs = 0, durCount = 0;

  for (const r of runs) {
    const ok = r.state === 'ready' || r.state === 'ok';
    if (ok) okRuns++;
    else {
      failRuns++;
      const cls = r.class || 'unknown';
      failClasses.set(cls, (failClasses.get(cls) ?? 0) + 1);
      const st = r.step || 'unknown';
      failSteps.set(st, (failSteps.get(st) ?? 0) + 1);
      if (Number.isFinite(r.costUsd)) failedCost += r.costUsd;
    }
    if (r.manual) manualRuns++;
    if (Number.isFinite(r.costUsd)) totalCost += r.costUsd;
    if (Number.isFinite(r.durationMs)) { totalDurationMs += r.durationMs; durCount++; }

    const day = r.at ? today(new Date(r.at)) : (typeof r.run === 'string' && /^\d{8}/.test(r.run) ? `${r.run.slice(0, 4)}-${r.run.slice(4, 6)}-${r.run.slice(6, 8)}` : null);
    if (day) {
      if (!byDay.has(day)) byDay.set(day, { day, total: 0, ok: 0, fail: 0, cost: 0, failCost: 0 });
      const d = byDay.get(day);
      d.total++;
      if (ok) d.ok++; else d.fail++;
      if (Number.isFinite(r.costUsd)) { d.cost += r.costUsd; if (!ok) d.failCost += r.costUsd; }
    }
  }

  const todayKey = today(new Date(now));
  const daily = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).map(d => ({ ...d, isToday: d.day === todayKey }));

  const roleStats = new Map();
  const retryByRole = new Map();
  const retryCostByRole = new Map();
  let roleCalls = 0, totalRoleCost = 0, retryCalls = 0, retryCost = 0;
  let claimsFact = 0, claimsLesson = 0;
  let notesNew = 0, notesUpdated = 0, notesSkip = 0;
  let draftsTotal = 0, draftsSkipped = 0, draftsSkill = 0, draftsRule = 0;
  let appliedCount = 0, appliedSkill = 0, appliedRule = 0, declinedCount = 0, vetoedCount = 0;
  const scopeCounts = { note: { project: 0, global: 0 }, skill: { project: 0, global: 0 }, rule: { project: 0, global: 0 } };
  const declineReasons = new Map();
  const reviewMinSamples = [];
  const findingsSev = new Map();
  const findingsByKind = new Map();
  let findingsCount = 0;

  let entries = [];
  try { entries = readdirSync(root, { withFileTypes: true }); } catch {}

  for (const ent of entries) {
    if (!ent.isDirectory() || !RUN_DIR_RE.test(ent.name)) continue;
    const dir = join(root, ent.name);

    for (const rr of readJsonLines(join(dir, 'roles.jsonl'))) {
      if (typeof rr.role !== 'string' || !rr.role) continue;
      roleCalls++;
      const role = rr.role;
      const rs = roleStats.get(role) ?? { role, calls: 0, ok: 0, cost: 0 };
      rs.calls++;
      if (rr.ok) rs.ok++;
      if (Number.isFinite(rr.costUsd)) { rs.cost += rr.costUsd; totalRoleCost += rr.costUsd; }
      roleStats.set(role, rs);
      if ((rr.attempt ?? 1) > 1) {
        retryCalls++;
        const rc = Number.isFinite(rr.costUsd) ? rr.costUsd : 0;
        retryCost += rc;
        retryByRole.set(role, (retryByRole.get(role) ?? 0) + 1);
        retryCostByRole.set(role, (retryCostByRole.get(role) ?? 0) + rc);
      }
    }

    const cf = tryJson(join(dir, 'validate', 'claims-fact.json')) ?? tryJson(join(dir, 'claims-fact.json'));
    if (Array.isArray(cf)) claimsFact += cf.length;
    const cl = tryJson(join(dir, 'validate', 'claims-lesson.json')) ?? tryJson(join(dir, 'claims-lesson.json'));
    if (Array.isArray(cl)) claimsLesson += cl.length;

    const man = tryJson(join(dir, 'write', 'manifest.json')) ?? tryJson(join(dir, 'writer', 'manifest.json'));
    if (Array.isArray(man)) {
      for (const m of man) {
        if (m.status === 'new') {
          notesNew++;
          scopeCounts.note[isGlobalTarget(m) ? 'global' : 'project']++;
        } else if (m.status === 'updated') {
          notesUpdated++;
          scopeCounts.note[isGlobalTarget(m) ? 'global' : 'project']++;
        } else if (m.status === 'skip') notesSkip++;
      }
    }

    const dr = tryJson(join(dir, 'draft', 'drafts.json')) ?? tryJson(join(dir, 'drafts.json'));
    if (Array.isArray(dr)) {
      draftsTotal += dr.length;
      for (const d of dr) {
        if (d.skip) draftsSkipped++;
        if (itemKindOf(d) === 'rule') draftsRule++;
        else draftsSkill++;
      }
    }

    const ap = tryJson(join(dir, 'apply', 'apply.json')) ?? tryJson(join(dir, 'apply.json'));
    if (Array.isArray(ap)) {
      for (const item of ap) {
        if (item.outcome === 'applied') {
          appliedCount++;
          const k = itemKindOf(item);
          if (k === 'rule') appliedRule++; else appliedSkill++;
          scopeCounts[k][isGlobalTarget(item) ? 'global' : 'project']++;
        } else if (item.outcome === 'declined') {
          declinedCount++;
          const rsn = item.reason || 'other';
          declineReasons.set(rsn, (declineReasons.get(rsn) ?? 0) + 1);
        } else if (item.outcome === 'vetoed') vetoedCount++;
      }
    } else if (ap && typeof ap === 'object') {
      const app = Array.isArray(ap.applied) ? ap.applied : [];
      const dec = Array.isArray(ap.declined) ? ap.declined : [];
      const vet = Array.isArray(ap.vetoed) ? ap.vetoed : [];
      appliedCount += app.length;
      declinedCount += dec.length;
      vetoedCount += vet.length;
      for (const item of app) {
        const k = itemKindOf(item);
        if (k === 'rule') appliedRule++; else appliedSkill++;
        scopeCounts[k][isGlobalTarget(item) ? 'global' : 'project']++;
      }
      for (const item of [...app, ...dec, ...vet]) {
        if (Number.isFinite(item.shownAt) && Number.isFinite(item.appliedAt) && item.appliedAt >= item.shownAt) {
          const min = (item.appliedAt - item.shownAt) / 60000;
          if (min <= 120) reviewMinSamples.push(min);
        }
      }
      for (const d of dec) {
        const rsn = d.reason || 'other';
        declineReasons.set(rsn, (declineReasons.get(rsn) ?? 0) + 1);
      }
    }

    for (const f of readJsonLines(join(dir, 'findings.jsonl'))) {
      findingsCount++;
      const sev = f.severity || 'unknown';
      findingsSev.set(sev, (findingsSev.get(sev) ?? 0) + 1);
      const kind = classifyFinding(f);
      findingsByKind.set(kind, (findingsByKind.get(kind) ?? 0) + 1);
    }
  }

  return {
    totalRuns: runs.length, okRuns, failRuns, manualRuns, totalCost, failedCost, totalDurationMs, durCount,
    runs, daily, failClasses, failSteps, roleStats, roleCalls, totalRoleCost, retryCalls, retryCost, retryByRole, retryCostByRole,
    claimsFact, claimsLesson, notesNew, notesUpdated, notesSkip, draftsTotal, draftsSkipped, draftsSkill, draftsRule,
    appliedCount, appliedSkill, appliedRule, declinedCount, vetoedCount, scopeCounts, declineReasons, reviewMinSamples,
    findingsCount, findingsSev, findingsByKind,
  };
}

const REPORT_TIMEOUT_MS = () => cfg('audit.report_timeout_ms');

function spawnBank(args, { bank = BANK, timeoutMs = REPORT_TIMEOUT_MS() } = {}) {
  const outFile = join(tmpdir(), `bank-audit-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  const fd = openSync(outFile, 'w');
  let res;
  try {
    res = spawnSync(process.execPath, [join(ROOT, 'bin', 'bank.mjs'), ...args], {
      cwd: ROOT,
      env: { ...process.env, MEMORY_BANK: bank },
      stdio: ['ignore', fd, 'pipe'],
      encoding: 'utf8',
      timeout: timeoutMs,
    });
  } finally {
    closeSync(fd);
  }
  let stdout = '';
  try { stdout = readFileSync(outFile, 'utf8'); } catch {}
  try { unlinkSync(outFile); } catch {}
  return { ...res, stdout };
}

export function fetchAuditReport({ bank = BANK, offline = false } = {}) {
  const args = ['audit', 'report', '--all', '--json'];
  if (offline) args.push('--offline');
  const res = spawnBank(args, { bank });
  if (res.status !== 0) throw new Error(`bank audit report failed (${res.status}): ${res.stderr}`);
  const parsed = parseJson(res.stdout);
  if (!parsed) throw new Error(`bank audit report emitted invalid JSON: ${res.stdout.slice(0, 200)}`);
  return parsed;
}

const baseIdOf = id => {
  if (META_BY_ID.has(id)) return id;
  for (const m of MEASURES_META) if (id.startsWith(`${m.id}.`)) return m.id;
  return id.split('.')[0];
};

function rowPeriodKey(r, baseId) {
  const p = String(r.period ?? 'all');
  if (/^\d{4}-W\d{2}$/.test(p)) return { period: p, windowType: 'week' };
  if (/^\d{4}-\d{2}$/.test(p)) return { period: p, windowType: 'month' };
  if (p === 'days-0-0') {
    const suffix = r.id.startsWith(`${baseId}.`) ? r.id.slice(baseId.length + 1) : '';
    const m = suffix.match(/^(\d{4}-\d{2})(?:\.|$)/);
    if (m) return { period: m[1], windowType: 'month' };
  }
  if (p.startsWith('days-')) return { period: p, windowType: 'days' };
  if (p.startsWith('last-')) return { period: p, windowType: 'last' };
  return { period: p, windowType: 'all' };
}

function pickCanonicalRow(baseId, rows, period) {
  const exact = rows.find(r => r.id === baseId) ?? rows.find(r => r.id === `${baseId}.${period}`);
  if (exact) return exact;
  return [...rows].sort((a, b) => {
    const an = a.value === null ? -1 : 1, bn = b.value === null ? -1 : 1;
    if (an !== bn) return bn - an;
    if ((b.n ?? 0) !== (a.n ?? 0)) return (b.n ?? 0) - (a.n ?? 0);
    return a.id < b.id ? -1 : 1;
  })[0];
}

export function formatVal(v, meta) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '-';
  const scaled = meta?.scale ? v * meta.scale : v;
  if (meta?.unit === '%') return scaled.toFixed(1);
  if (meta?.unit === 'USD') return scaled >= 100 ? Math.round(scaled).toLocaleString('en-US') : scaled.toFixed(2);
  if (meta?.unit === 'chars' || meta?.unit === 'bytes' || meta?.unit === 'tokens') {
    return scaled >= 10000 ? `${(scaled / 1000).toFixed(1)}k` : Math.round(scaled).toLocaleString('en-US');
  }
  if (meta?.unit === 'ms') {
    const sec = Math.round(scaled / 1000);
    if (sec >= 60) return `${Math.floor(sec / 60)}m ${sec % 60}s`;
    return `${sec}s`;
  }
  if (Number.isInteger(scaled)) return scaled.toLocaleString('en-US');
  return Math.abs(scaled) >= 10 ? scaled.toFixed(1) : scaled.toFixed(2);
}

export const fmtUnitVal = (v, meta) => {
  const s = formatVal(v, meta);
  if (s === '-') return '-';
  if (meta.unit === '%') return `${s}%`;
  if (meta.unit === 'USD') return `$${s}`;
  if (meta.unit === 'giờ') return `${s}h`;
  return s;
};

function summarizePeriodValue(meta, rows, period) {
  const mode = meta?.mode ?? 'single';
  const valid = rows.filter(r => r.value !== null && Number.isFinite(r.value));
  const totalN = rows.reduce((s, r) => s + (r.n ?? 0), 0);

  if (mode === 'latest-suffix') {
    const r = [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true })).at(-1);
    return { value: r?.value ?? null, n: r?.n ?? 0 };
  }
  if (mode === 'single') {
    const r = rows.find(x => x.id === meta.id) ?? rows[0];
    return { value: r?.value ?? null, n: r?.n ?? 0 };
  }
  if (mode === 'main-breakdown') {
    const main = rows.find(r => r.id === meta.id) ?? rows[0];
    return { value: main?.value ?? null, n: main?.n ?? 0 };
  }
  if (mode === 'month-total') {
    const main = rows.find(r => r.id === `${meta.id}.${period}`) ?? rows[0];
    return { value: main?.value ?? null, n: main?.n ?? 0 };
  }
  if (mode === 'cleanup-actions') {
    const countRows = rows.filter(r => r.id.endsWith('-count') && Number.isFinite(r.value));
    if (!countRows.length) return { value: null, n: 0 };
    const total = countRows.reduce((s, r) => s + r.value, 0);
    return { value: total, n: total };
  }
  if (mode === 'cleanup-batches') {
    const saved = rows.find(r => r.id === `${meta.id}.tokens-saved`);
    const batches = rows.find(r => r.id === `${meta.id}.batches`);
    return { value: saved?.value ?? null, n: batches?.value ?? saved?.n ?? 0 };
  }
  if (mode === 'sum-platforms' || mode === 'sum-scopes' || mode === 'sum-all') {
    if (!valid.length) return { value: null, n: totalN };
    const sum = valid.reduce((s, r) => s + r.value, 0);
    const canon = pickCanonicalRow(meta.id, rows, period);
    const n = mode === 'sum-all' ? Math.max(...rows.map(r => r.n ?? 0), totalN) : totalN;
    return { value: sum, n: meta.id === 'cost-by-project' ? totalN : (canon?.n && mode === 'sum-all' ? totalN : n) };
  }
  if (mode === 'weighted-platforms' || mode === 'weighted-scopes' || mode === 'weighted-layers') {
    const w = valid.filter(r => r.n > 0);
    const wSum = w.reduce((s, r) => s + r.n, 0);
    const value = wSum ? w.reduce((s, r) => s + r.value * r.n, 0) / wSum : (valid.length ? valid[0].value : null);
    return { value, n: totalN };
  }
  if (mode === 'max-scope') {
    if (!valid.length) return { value: null, n: rows.length };
    const top = [...valid].sort((a, b) => b.value - a.value)[0];
    return { value: top.value, n: rows.length };
  }
  if (mode === 'list-platforms') {
    const r = pickCanonicalRow(meta.id, rows, period);
    return { value: r?.value ?? null, n: r?.n ?? 0 };
  }
  if (mode === 'sum-guard-platforms') {
    if (!valid.length) return { value: null, n: 0 };
    const byPf = new Map();
    for (const r of valid) {
      const pf = r.id.slice(meta.id.length + 1).split('.').pop();
      const cur = byPf.get(pf) ?? { sum: 0, n: r.n };
      cur.sum += r.value;
      byPf.set(pf, cur);
    }
    const vals = [...byPf.values()];
    return { value: Math.max(...vals.map(v => v.sum)), n: vals.reduce((s, v) => s + v.n, 0) };
  }
  if (mode === 'duration-manual') {
    const dur = rows.find(r => r.id === `${meta.id}.duration-median`);
    const man = rows.find(r => r.id === `${meta.id}.manual-share`);
    const r = dur?.value !== null && dur?.value !== undefined ? dur : man;
    return { value: r?.value ?? null, n: Math.max(dur?.n ?? 0, man?.n ?? 0) };
  }
  if (mode === 'role-cost-timeout') {
    const costs = valid.filter(r => r.id.includes('.avg-cost.'));
    if (!costs.length) return { value: null, n: 0 };
    const top = [...costs].sort((a, b) => b.value - a.value)[0];
    return { value: top.value, n: costs.reduce((s, r) => s + (r.n ?? 0), 0) };
  }
  if (mode === 'accepted-items') {
    const meds = valid.filter(r => r.id.includes('.median.'));
    if (!meds.length) return { value: null, n: 0 };
    return { value: meds.reduce((s, r) => s + r.value, 0), n: meds[0]?.n ?? 0 };
  }
  if (mode === 'decline-reasons') {
    const shares = valid.filter(r => r.id.includes('.declined-share.'));
    if (!shares.length) return { value: null, n: 0 };
    const w = shares.filter(r => r.n > 0);
    const wSum = w.reduce((s, r) => s + r.n, 0);
    const val = wSum ? w.reduce((s, r) => s + r.value * r.n, 0) / wSum : shares[0].value;
    return { value: val, n: wSum || shares.length };
  }
  if (mode === 'unit-minutes') {
    const p50 = valid.filter(r => r.id.endsWith('.p50'));
    const top = [...p50].sort((a, b) => (b.n ?? 0) - (a.n ?? 0))[0];
    return { value: top?.value ?? null, n: p50.reduce((s, r) => s + (r.n ?? 0), 0) };
  }
  if (mode === 'silent-exits') {
    if (!valid.length) return { value: null, n: 0 };
    return { value: valid.reduce((s, r) => s + r.value, 0), n: rows.reduce((s, r) => s + (r.n ?? 0), 0) };
  }
  if (mode === 'backlog-throughput') {
    const m = valid.find(r => r.id.endsWith('.merge'));
    const d = valid.find(r => r.id.endsWith('.dispatch'));
    const b = valid.find(r => r.id.endsWith('.backlog-done'));
    const r = m ?? d ?? b;
    return { value: r?.value ?? null, n: r?.n ?? 0 };
  }
  if (mode === 'subagent-share') {
    const r = rows.find(x => x.id === meta.id) ?? rows[0];
    return { value: r?.value ?? null, n: r?.n ?? 0 };
  }
  if (mode === 'role-model-cost') {
    const costRows = valid.filter(r => !r.id.startsWith(`${meta.id}.coverage.`) && !r.id.startsWith(`${meta.id}.item.`));
    if (!costRows.length) return { value: null, n: 0 };
    const cov = rows.find(r => r.id === `${meta.id}.coverage.role`);
    const covPerCli = rows.filter(r => r.id.startsWith(`${meta.id}.coverage.role.`));
    const rootN = cov?.n ?? (covPerCli.length ? covPerCli.reduce((s, r) => s + (r.n ?? 0), 0) : costRows.reduce((s, r) => s + (r.n ?? 0), 0));
    return { value: costRows.reduce((s, r) => s + r.value, 0), n: rootN };
  }
  if (mode === 'tokens-by-role') {
    const roleRows = valid.filter(r => !r.id.startsWith(`${meta.id}.item.`));
    if (!roleRows.length) return { value: null, n: 0 };
    return { value: roleRows.reduce((s, r) => s + r.value, 0), n: roleRows.reduce((s, r) => s + (r.n ?? 0), 0) };
  }
  if (mode === 'start-composition') {
    const totals = new Map();
    for (const r of valid) {
      const rest = r.id.slice(meta.id.length + 1);
      const parts = rest.split('.');
      const scope = parts.slice(0, -1).join('.');
      totals.set(scope, (totals.get(scope) ?? 0) + r.value);
    }
    const vals = [...totals.values()];
    return { value: vals.length ? Math.max(...vals) : null, n: totals.size };
  }
  if (mode === 'skill-miss') {
    const main = rows.find(r => r.id === meta.id);
    const never = rows.find(r => r.id === `${meta.id}.never-loaded-share`);
    const r = main?.value !== null && main?.value !== undefined ? main : never;
    return { value: r?.value ?? null, n: r?.n ?? 0 };
  }
  if (mode === 'guard-top5') {
    const fail = rows.find(r => r.id === `${meta.id}.fail-share`);
    const pass = rows.find(r => r.id === `${meta.id}.pass-share`);
    const r = fail?.value !== null && fail?.value !== undefined ? fail : pass;
    const tops = rows.filter(x => x.id.includes('.top.'));
    const topN = tops.reduce((s, x) => s + (x.value ?? 0), 0);
    return { value: r?.value ?? null, n: r?.n || topN };
  }
  if (mode === 'rule-skill-stock') {
    const tokKeys = ['rule-tokens', 'skill-desc-tokens', 'skill-body-tokens'];
    const cntKeys = ['rule-count', 'skill-count'];
    const get = sfx => rows.find(r => r.id === `${meta.id}.total.${sfx}`)?.value;
    const hasTot = tokKeys.some(k => get(k) !== undefined);
    const tokSum = tokKeys.reduce((s, k) => s + (get(k) ?? 0), 0);
    const cntSum = cntKeys.reduce((s, k) => s + (get(k) ?? 0), 0);
    return { value: hasTot ? tokSum : null, n: cntSum };
  }
  if (mode === 'stock-flow') {
    const added = rows.find(r => r.id === `${meta.id}.total.added`);
    const removed = rows.find(r => r.id === `${meta.id}.total.removed`);
    const r = added?.value !== null && added?.value !== undefined ? added : removed;
    return { value: r?.value ?? null, n: Math.max(added?.n ?? 0, removed?.n ?? 0) };
  }
  if (mode === 'max-row') {
    if (!valid.length) return { value: null, n: totalN };
    const top = [...valid].sort((a, b) => b.value - a.value)[0];
    return { value: top.value, n: top.n ?? totalN };
  }
  if (mode === 'role-invariants') {
    const checked = valid.filter(r => r.id.startsWith(`${meta.id}.checked.`));
    const violations = valid.filter(r => !r.id.startsWith(`${meta.id}.checked.`));
    if (!checked.length && !violations.length) return { value: null, n: 0 };
    const violSum = violations.reduce((s, r) => s + r.value, 0);
    const checkedSum = checked.reduce((s, r) => s + r.value, 0);
    return { value: violSum, n: checked.length ? checkedSum : totalN };
  }
  if (mode === 'review-first-pass') {
    const r = rows.find(x => x.id === `${meta.id}.first-pass-approval`);
    return { value: r?.value ?? null, n: r?.n ?? 0 };
  }
  if (mode === 'idle-rewrite') {
    const idleRows = valid.filter(r => r.id.endsWith('.idle-minutes'));
    if (!idleRows.length) return { value: null, n: 0 };
    return { value: idleRows.reduce((s, r) => s + r.value, 0), n: idleRows.reduce((s, r) => s + (r.n ?? 0), 0) };
  }
  if (mode === 'hook-latency') {
    const p95Rows = valid.filter(r => r.id.endsWith('.p95'));
    if (!p95Rows.length) return { value: null, n: 0 };
    const top = [...p95Rows].sort((a, b) => b.value - a.value)[0];
    return { value: top.value, n: p95Rows.reduce((s, r) => s + (r.n ?? 0), 0) };
  }
  const r = rows[0];
  return { value: r?.value ?? null, n: r?.n ?? 0 };
}

export function buildMeasureViews(reportData, now) {
  const nowDate = new Date(now);
  const curMonth = today(nowDate).slice(0, 7);
  const curWeek = isoWeek(nowDate);
  const runAt = `${today(nowDate)} ${clock(nowDate)}`;
  const skippedSet = new Set(reportData.skipped ?? []);

  const byBase = new Map();
  for (const r of reportData.results ?? []) {
    const base = baseIdOf(r.id);
    if (!byBase.has(base)) byBase.set(base, []);
    byBase.get(base).push(r);
  }

  return MEASURES_META.map(meta => {
    const baseId = meta.id;
    const rawRows = byBase.get(baseId) ?? [];
    const isSkipped = skippedSet.has(baseId) && rawRows.length === 0;
    const isEmpty = !isSkipped && rawRows.length === 0;
    if (isSkipped || isEmpty) {
      return {
        id: baseId, meta, skipped: isSkipped, empty: isEmpty, windowType: 'none', latestPeriod: '-',
        canonical: null, latestRows: [], periodMap: new Map(), periods: [], allSeries: [], endedPeriods: [], endedSeries: [],
        isRunning: false, isCurrent: false, isPartial: false, missing: [], marks: ['null', ...(meta.gh ? ['gh'] : [])],
        display: { value: null, n: 0 }, runAt, validPeriodCount: 0,
      };
    }

    const periodMap = new Map();
    let windowType = 'all';
    for (const r of rawRows) {
      const pk = rowPeriodKey(r, baseId);
      windowType = pk.windowType;
      if (!periodMap.has(pk.period)) periodMap.set(pk.period, []);
      periodMap.get(pk.period).push(r);
    }

    const periods = [...periodMap.keys()].sort();
    const allSeries = periods.map(p => ({ period: p, ...summarizePeriodValue(meta, periodMap.get(p), p) }));
    const validSeries = allSeries.filter(s => s.value !== null && Number.isFinite(s.value));
    const latestValid = validSeries.at(-1);
    const latestPeriod = latestValid ? latestValid.period : periods[periods.length - 1];
    const latestRows = periodMap.get(latestPeriod);
    const isRolling = latestPeriod.startsWith('last-');
    const isRunning = latestPeriod === curWeek || latestPeriod === curMonth || isRolling;
    const isCurrent = latestRows.some(r => r.current);

    const endedPeriods = periods.filter(p => p !== curWeek && p !== curMonth && p !== 'all' && !p.startsWith('days-') && !p.startsWith('last-'));
    const endedSeries = endedPeriods.map(p => ({ period: p, ...summarizePeriodValue(meta, periodMap.get(p), p) }));

    const display = summarizePeriodValue(meta, latestRows, latestPeriod);
    const canonical = pickCanonicalRow(baseId, latestRows, latestPeriod);
    const missing = [...new Set(latestRows.flatMap(r => r.missing ?? []))];
    const marks = [];
    if (isRunning) marks.push('period not ended');
    if (isCurrent) marks.push('today');
    if (display.value === null) marks.push('null');
    for (const m of missing) marks.push(`missing:${m}`);
    if (meta.gh) marks.push('gh');

    return {
      id: baseId, meta, skipped: false, empty: false, windowType, latestPeriod, isRunning, isCurrent,
      isPartial: isRunning || isCurrent, canonical, latestRows, periodMap, periods, allSeries,
      endedPeriods, endedSeries, missing, marks, display, runAt, validPeriodCount: validSeries.length,
    };
  });
}
