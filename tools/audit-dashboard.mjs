#!/usr/bin/env node
import { existsSync, mkdirSync, openSync, closeSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BANK, ROOT } from '../bin/infra/roots.mjs';
import { DAY_MS, cfg } from '../bin/infra/config.mjs';
import { today, clock } from '../bin/infra/time.mjs';
import { tryJson } from '../bin/infra/util.mjs';

const RUN_DIR_RE = /^\d{8}-\d{6}-/;
const TREND_MIN_PERIODS = 3;
const CONTEXT_WARN_CHARS = () => cfg('context.total_warn_chars');
const PALETTE = ['var(--c1)', 'var(--c4)', 'var(--c2)', 'var(--c3)', 'var(--c1b)', 'var(--c1c)'];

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
  { id: 'cost-by-project', tab: 'overview', section: 'breakdown', q: 'Project nào tiêu tốn nhiều chi phí session nhất?', qEn: 'Which projects burn the most session cost?', unitLabel: 'Tổng chi phí theo project (USD)', unitLabelEn: 'Total cost by project (USD)', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'USD', mode: 'sum-all' },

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
  { id: 'orchestrate-usd-per-run', tab: 'orchestrate', section: 2, q: 'Chi phí trung vị mỗi run orchestrate?', qEn: 'Median cost per orchestrate run?', unitLabel: 'USD / run', unitLabelEn: 'USD / run', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'USD', orca: true, mode: 'latest-suffix' },
  { id: 'subagent-cost-share', tab: 'orchestrate', section: 2, q: 'Tỉ trọng chi phí dành cho subagent?', qEn: 'Cost share going to subagents?', unitLabel: '% chi phí session', unitLabelEn: '% of session cost', good: 'steady', goodLabel: 'tốt = cân bằng', goodLabelEn: 'good = balanced', unit: '%', scale: 100, mode: 'subagent-share' },
  { id: 'orchestrate-prompt-bytes', tab: 'orchestrate', section: 2, q: 'Bộ file prompt orchestrate nặng bao nhiêu bytes hiện tại?', qEn: 'How many bytes do orchestrate prompt files weigh now?', unitLabel: 'bytes (ảnh chụp repo)', unitLabelEn: 'bytes (repo snapshot)', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'bytes', mode: 'single' },
  { id: 'orchestrate-owner-turns-per-run', tab: 'orchestrate', section: 3, q: 'Owner cần bao nhiêu lượt để điều hướng một run?', qEn: 'How many owner turns to steer one run?', unitLabel: 'lượt owner / run', unitLabelEn: 'owner turns / run', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'lượt/run', orca: true, mode: 'single' },
  { id: 'autonomy-turn-class-share', tab: 'orchestrate', section: 3, q: 'Agent có đang tự xử lý nhiều lượt hơn không?', qEn: 'Are agents handling more turns autonomously?', unitLabel: 'Trục X: tuần · Trục Y: % số lượt chạy', unitLabelEn: 'X-axis: weeks · Y-axis: % of turns', good: 'up', goodLabel: 'tốt = tự chủ tăng', goodLabelEn: 'good = more autonomy', unit: '%', scale: 100, orca: true, mode: 'max-row' },
  { id: 'unwanted-stop-or-workaround-share', tab: 'orchestrate', section: 3, q: 'Tỉ lệ run gặp dừng ngoài ý muốn hoặc workaround?', qEn: 'Share of runs hitting unwanted stops or workarounds?', unitLabel: 'Trục X: tuần · Trục Y: % run', unitLabelEn: 'X-axis: weeks · Y-axis: % of runs', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: '%', scale: 100, orca: true, mode: 'single' },
  { id: 'consistency-run-kind-share', tab: 'orchestrate', section: 3, q: 'Cơ cấu loại công việc (run kind) có ổn định qua các tuần?', qEn: 'Is the run-kind mix stable across weeks?', unitLabel: 'Trục X: tuần · Trục Y: % run theo loại', unitLabelEn: 'X-axis: weeks · Y-axis: % of runs by kind', good: 'steady', goodLabel: 'tốt = tỉ lệ ổn định', goodLabelEn: 'good = steady share', unit: '%', scale: 100, orca: true, mode: 'max-row' },
  { id: 'verified-body-complete', tab: 'orchestrate', section: 4, q: 'Tỉ lệ PR có phần mô tả xác minh (verified body) đầy đủ?', qEn: 'Share of PRs with a complete verified body?', unitLabel: 'Trục X: tuần · Trục Y: % PR đạt chuẩn', unitLabelEn: 'X-axis: weeks · Y-axis: % of PRs up to standard', good: 'up', goodLabel: 'tốt = tăng', goodLabelEn: 'good = up', unit: '%', scale: 100, orca: true, mode: 'single' },
  { id: 'hq-no-rework-share-proxy', tab: 'orchestrate', section: 4, q: 'Tỉ lệ PR merge xong không phải mở PR sửa lại (rework)?', qEn: 'Share of merged PRs needing no rework PR?', unitLabel: '% PR đã merge không phát sinh rework trong 14 ngày', unitLabelEn: '% of merged PRs with no rework within 14 days', good: 'up', goodLabel: 'tốt = tăng', goodLabelEn: 'good = up', unit: '%', scale: 100, gh: true, mode: 'single' },
  { id: 'fix-prs-per-merged-pr', tab: 'orchestrate', section: 4, q: 'Tỉ lệ fix PR trên mỗi PR đã merge?', qEn: 'Fix PRs per merged PR?', unitLabel: 'tỉ lệ / tháng', unitLabelEn: 'ratio / month', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'tỉ lệ', gh: true, mode: 'single' },
  { id: 'role-map-misses-per-week', tab: 'orchestrate', section: 5, q: 'Role-map bị miss bao nhiêu lần và worker chờ bao lâu?', qEn: 'How often do role-map misses happen and how long do workers wait?', unitLabel: 'Trục X: tuần · Trục Y: số lần miss & trung vị thời gian chờ (ms)', unitLabelEn: 'X-axis: weeks · Y-axis: miss count & median wait (ms)', good: 'down', goodLabel: 'tốt = giảm', goodLabelEn: 'good = down', unit: 'lần', mode: 'single' },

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

const plain = s => String(s ?? '').replace(/[\u2013\u2014]/g, '-');
const esc = s => plain(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Dual-language fragment: both spans are rendered server-side; CSS keyed on html[lang] shows one client-side.
const t = (vi, en) => `<span class="i18n-vi">${esc(vi)}</span><span class="i18n-en">${esc(en)}</span>`;

export function isoWeek(d = new Date()) {
  const dt = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dow = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dow);
  const y = dt.getUTCFullYear();
  const w = Math.ceil(((dt - Date.UTC(y, 0, 1)) / DAY_MS + 1) / 7);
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
  try { raw = readFileSync(file, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of raw.split('\n')) {
    const s = line.trim();
    if (!s) continue;
    const obj = parseJson(s);
    if (obj && typeof obj === 'object') out.push(obj);
  }
  return out;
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

function formatVal(v, meta) {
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
  const r = rows[0];
  return { value: r?.value ?? null, n: r?.n ?? 0 };
}

function buildMeasureViews(reportData, now) {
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

function measureAttrs(m, extraClass = '') {
  const rawSeries = m.latestRows.map(r => ({ id: r.id, period: r.period, value: r.value, n: r.n }));
  return [
    `class="${extraClass}"`,
    `data-measure-id="${esc(m.id)}"`,
    `data-window-type="${esc(m.windowType)}"`,
    `data-period="${esc(m.latestPeriod)}"`,
    `data-raw-id="${esc(m.canonical?.id ?? m.id)}"`,
    `data-raw-period="${esc(m.canonical?.period ?? '-')}"`,
    `data-raw-value="${m.canonical ? (m.canonical.value === null ? 'null' : String(m.canonical.value)) : 'null'}"`,
    `data-raw-n="${m.canonical ? String(m.canonical.n) : '0'}"`,
    `data-latest-series="${esc(JSON.stringify(rawSeries))}"`,
    `data-ended-periods="${esc((m.endedPeriods ?? []).join(','))}"`,
    `data-partial="${m.isPartial ? 'true' : 'false'}"`,
    `data-marks="${esc(m.marks.join(','))}"`,
    `data-run-at="${esc(m.runAt)}"`,
    `data-skipped="${m.skipped ? 'true' : 'false'}"`,
    `data-empty="${m.empty ? 'true' : 'false'}"`,
  ].join(' ');
}

const shortPeriod = (p, isRunning = false) => {
  if (/^\d{4}-W(\d{2})$/.test(p)) return `W${p.slice(-2)}${isRunning ? '*' : ''}`;
  if (/^\d{4}-(\d{2})$/.test(p)) return `Thg ${p.slice(5, 7)}${isRunning ? '*' : ''}`;
  return p;
};

function windowText(m, { range = false } = {}) {
  const p = m.latestPeriod;
  const pts = m.allSeries.filter(s => s.value !== null && Number.isFinite(s.value));
  if (range && pts.length >= TREND_MIN_PERIODS) {
    const shown = pts.slice(-8);
    const first = shown[0].period, last = shown[shown.length - 1].period;
    if (m.windowType === 'week') return t(`Tuần ${shortPeriod(first, false)}-${shortPeriod(last, m.isRunning)}`, `Weeks ${shortPeriod(first, false)}-${shortPeriod(last, m.isRunning)}`);
    if (m.windowType === 'month') return t(`Tháng ${first.slice(5, 7)}-${last.slice(5, 7)}${m.isRunning ? '*' : ''}`, `Months ${first.slice(5, 7)}-${last.slice(5, 7)}${m.isRunning ? '*' : ''}`);
  }
  if (m.windowType === 'week' && /^\d{4}-W\d{2}$/.test(p)) return t(`Tuần ${shortPeriod(p, m.isRunning)}`, `Week ${shortPeriod(p, m.isRunning)}`);
  if (m.windowType === 'month' && /^\d{4}-\d{2}$/.test(p)) return t(`Tháng ${p.slice(5, 7)}/${p.slice(0, 4)}${m.isRunning ? '*' : ''}`, `Month ${p.slice(5, 7)}/${p.slice(0, 4)}${m.isRunning ? '*' : ''}`);
  if (p === 'last-30') return t('30 ngày gần nhất', 'Last 30 days');
  if (/^last-(\d+)$/.test(p)) return t(`${p.slice(5)} gần nhất`, `Last ${p.slice(5)}`);
  if (/^days-(\d+)-(\d+)$/.test(p)) {
    const [, d1, d2] = p.match(/^days-(\d+)-(\d+)$/);
    if (d1 === '0' && d2 === '0') return t('Hôm nay', 'Today');
    return t(`${d1}-${d2} ngày trước`, `${d1}-${d2} days ago`);
  }
  if (p === 'all') return t('Toàn bộ', 'All time');
  return p && p !== '-' ? esc(p) : t('Hiện tại', 'Current');
}

const windowPill = (m, { range = false } = {}) =>
  `<span class="wmeta">${windowText(m, { range })} <span class="wn">· n=<span data-shown-n>${m.display.n}</span></span></span>`;

const fmtUnitVal = (v, meta) => {
  const s = formatVal(v, meta);
  if (s === '-') return '-';
  if (meta.unit === '%') return `${s}%`;
  if (meta.unit === 'USD') return `$${s}`;
  if (meta.unit === 'giờ') return `${s}h`;
  return s;
};

function statusBadge(m, { range = false } = {}) {
  const parts = [];
  if (m.meta.orca && m.display.value === null) parts.push(`<span class="orca-badge">${t('chưa có dữ liệu thật (orca-run)', 'no real data yet (orca-run)')}</span>`);
  else if (m.skipped) parts.push(`<span class="orca-badge">${t('bỏ qua ở --offline', 'skipped in --offline')}</span>`);
  parts.push(windowPill(m, { range }));
  return parts.length > 1
    ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${parts.join('')}</div>`
    : parts[0];
}

function renderPanelHead(m, badgeHtml = '', { range = false, emitShownVal = true } = {}) {
  const val = m.skipped ? '-' : formatVal(m.display.value, m.meta);
  const hiddenVal = emitShownVal ? `<span hidden><span class="v" data-shown-val>${esc(val)}</span></span>` : '';
  return `<div class="phead"><h3>${t(m.meta.q, m.meta.qEn)}</h3>${badgeHtml || statusBadge(m, { range })}${hiddenVal}</div>
  <div class="hint"><span class="unit-pill">${t(m.meta.unitLabel, m.meta.unitLabelEn)}</span><span class="good-pill">${t(m.meta.goodLabel, m.meta.goodLabelEn)}</span></div>`;
}

function renderSparkSvg(series, meta, curPeriod, color) {
  const pts = series.filter(s => s.value !== null && Number.isFinite(s.value)).slice(-8);
  if (pts.length < TREND_MIN_PERIODS) {
    return `<span class="early-badge">${pts.length === 0 ? t('Chưa có dữ liệu', 'No data yet') : t(`Cần ${TREND_MIN_PERIODS} kỳ để vẽ xu hướng (mới có ${pts.length} kỳ)`, `Needs ${TREND_MIN_PERIODS} periods to draw a trend (only ${pts.length} so far)`)}</span>`;
  }
  const W = 320, H = 58, PAD = 16;
  const vals = pts.map(p => p.value);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || 1;
  const coords = pts.map((p, i) => [
    PAD + (i * (W - 2 * PAD)) / (pts.length - 1),
    36 - ((p.value - min) / span) * 20,
    p,
  ]);
  const poly = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const first = coords[0], last = coords[coords.length - 1];
  const dots = coords.map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i === coords.length - 1 ? 3.2 : i === 0 ? 2.8 : 2.2}" fill="${color}"/>`).join('');
  return `<svg class="spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.q)}">
    <line class="axis" x1="12" y1="42" x2="308" y2="42"/>
    <polyline fill="none" stroke="${color}" stroke-width="2" points="${poly}"/>${dots}
    <text class="ax" x="${first[0].toFixed(1)}" y="${(first[1] - 7).toFixed(1)}" text-anchor="start">${esc(fmtUnitVal(first[2].value, meta))}</text>
    <text class="tot" x="${last[0].toFixed(1)}" y="${(last[1] - 7).toFixed(1)}" text-anchor="end">${esc(fmtUnitVal(last[2].value, meta))}</text>
    <text class="ax" x="${first[0].toFixed(1)}" y="54" text-anchor="start">${esc(shortPeriod(first[2].period, false))}</text>
    <text class="ax" x="${last[0].toFixed(1)}" y="54" text-anchor="end">${esc(shortPeriod(last[2].period, last[2].period === curPeriod))}</text>
  </svg>`;
}

function renderEarlyTile(m, curPeriod, extraBody = '', extraClass = '') {
  const val = formatVal(m.display.value, m.meta);
  const unit = m.display.value === null || m.skipped ? '' : ` <span style="font-size:14px;font-weight:500;color:var(--mut)">${esc(m.meta.unit)}</span>`;
  const pts = m.allSeries.filter(s => s.value !== null && Number.isFinite(s.value));
  const prevCur = pts.length === 2
    ? `<div class="ks">${esc(shortPeriod(pts[0].period))}: <b>${esc(fmtUnitVal(pts[0].value, m.meta))}</b> -> ${esc(shortPeriod(pts[1].period, pts[1].period === curPeriod))}: <b>${esc(fmtUnitVal(pts[1].value, m.meta))}</b></div>`
    : '';
  const unitWinVi = m.windowType === 'month' ? 'tháng' : 'tuần';
  const unitWinEn = m.windowType === 'month' ? 'months' : 'weeks';
  const badge = m.meta.orca && m.display.value === null
    ? `<span class="orca-badge">${t('chưa có dữ liệu thật (orca-run)', 'no real data yet (orca-run)')}</span>`
    : m.skipped
      ? `<span class="orca-badge">${t('bỏ qua ở --offline', 'skipped in --offline')}</span>`
      : m.empty || pts.length === 0
        ? `<span class="early-badge">${t('Chưa có dữ liệu', 'No data yet')}</span>`
        : `<span class="early-badge">${t(`Cần ${TREND_MIN_PERIODS} ${unitWinVi} để vẽ xu hướng (mới có ${pts.length} ${unitWinVi})`, `Needs ${TREND_MIN_PERIODS} ${unitWinEn} to draw a trend (only ${pts.length} ${unitWinEn} so far)`)}</span>`;
  return `<div ${measureAttrs(m, `kpi ka early-tile ${extraClass}`.trim())} style="margin-bottom:16px">
    <div>
      <div class="kt-row"><div class="kt">${t(m.meta.q, m.meta.qEn)}</div><span class="wmeta">${windowText(m)} <span class="wn">· n=<span data-shown-n>${m.display.n}</span></span></span></div>
      <div class="kv"><span class="v" data-shown-val>${esc(val)}</span>${unit}</div>
      <div class="delta neu"><span class="unit-pill">${t(m.meta.unitLabel, m.meta.unitLabelEn)}</span><span class="good-pill">${t(m.meta.goodLabel, m.meta.goodLabelEn)}</span></div>
    </div>
    ${extraBody}
    ${prevCur}
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;gap:8px;flex-wrap:wrap">
      ${badge}
      <span class="ks">${esc(shortPeriod(m.latestPeriod, m.isRunning))}</span>
    </div>
  </div>`;
}

function renderLineChartSvg(pts, meta, curPeriod, { wide = false, threshold = null } = {}) {
  const W = wide ? 1080 : 520, H = 168, L = wide ? 48 : 36, R = W - 16, B = 136, T = 22;
  const vals = pts.map(p => p.value);
  const rawMax = Math.max(...vals, threshold ?? 0, 1e-6);
  const max = rawMax * 1.18;
  const coords = pts.map((p, i) => [
    L + 32 + (i * (R - L - 64)) / Math.max(pts.length - 1, 1),
    B - (p.value / max) * (B - T),
    p,
  ]);
  const poly = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const thrY = threshold ? B - (threshold / max) * (B - T) : null;
  const thrHtml = thrY !== null
    ? `<line x1="${L}" y1="${thrY.toFixed(1)}" x2="${R}" y2="${thrY.toFixed(1)}" stroke="var(--c3)" stroke-width="1.4" stroke-dasharray="5 3"/><text class="ax" x="${R - 4}" y="${(thrY - 6).toFixed(1)}" text-anchor="end" style="fill:var(--c3);font-weight:600">ngưỡng: ${threshold.toLocaleString('en-US')} ${esc(meta.unit)}</text>`
    : '';
  const els = coords.map(([x, y, p], i) => {
    const isLast = i === coords.length - 1 && p.period === curPeriod;
    const col = isLast ? 'var(--c4)' : 'var(--c1)';
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.6" fill="${col}"/><text class="tot" x="${x.toFixed(1)}" y="${(y - 8).toFixed(1)}" text-anchor="middle">${esc(fmtUnitVal(p.value, meta))}</text><text class="ax" x="${x.toFixed(1)}" y="${B + 18}" text-anchor="middle">${esc(shortPeriod(p.period, p.period === curPeriod))}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.q)}">
    <line class="axis" x1="${L}" y1="${B}" x2="${R}" y2="${B}"/>
    <line class="grid" x1="${L}" y1="${((T + B) / 2).toFixed(1)}" x2="${R}" y2="${((T + B) / 2).toFixed(1)}"/>
    <line class="grid" x1="${L}" y1="${T}" x2="${R}" y2="${T}"/>
    <text class="ax" x="${L - 6}" y="${T + 4}" text-anchor="end">${esc(fmtUnitVal(max, meta))}</text>
    <text class="ax" x="${L - 6}" y="${((T + B) / 2 + 4).toFixed(1)}" text-anchor="end">${esc(fmtUnitVal(max / 2, meta))}</text>
    <text class="ax" x="${L - 6}" y="${B + 4}" text-anchor="end">0</text>
    ${thrHtml}<polyline fill="none" stroke="var(--c1)" stroke-width="2.4" points="${poly}"/>${els}
  </svg>`;
}

function renderBarChartSvg(pts, meta, curPeriod, { wide = false } = {}) {
  const W = wide ? 1080 : 520, H = 168, L = wide ? 48 : 36, R = W - 16, B = 136, T = 22;
  const max = Math.max(...pts.map(p => p.value), 1e-6) * 1.18;
  const slot = (R - L) / Math.max(pts.length, 1);
  const bw = Math.min(wide ? 56 : 44, Math.max(18, slot * 0.55));
  const bars = pts.map((p, i) => {
    const cx = L + slot * (i + 0.5);
    const h = Math.max(2, (p.value / max) * (B - T));
    const y = B - h;
    const isPar = p.period === curPeriod;
    const fill = isPar ? 'var(--c4)' : 'var(--c1)';
    return `<rect${isPar ? ' class="par"' : ''} x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${fill}"/><text class="tot" x="${cx.toFixed(1)}" y="${(y - 7).toFixed(1)}" text-anchor="middle">${esc(fmtUnitVal(p.value, meta))}</text><text class="ax" x="${cx.toFixed(1)}" y="${B + 18}" text-anchor="middle">${esc(shortPeriod(p.period, isPar))}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.q)}">
    <line class="axis" x1="${L}" y1="${B}" x2="${R}" y2="${B}"/>
    <line class="grid" x1="${L}" y1="${((T + B) / 2).toFixed(1)}" x2="${R}" y2="${((T + B) / 2).toFixed(1)}"/>
    <line class="grid" x1="${L}" y1="${T}" x2="${R}" y2="${T}"/>
    <text class="ax" x="${L - 6}" y="${T + 4}" text-anchor="end">${esc(fmtUnitVal(max, meta))}</text>
    <text class="ax" x="${L - 6}" y="${((T + B) / 2 + 4).toFixed(1)}" text-anchor="end">${esc(fmtUnitVal(max / 2, meta))}</text>
    <text class="ax" x="${L - 6}" y="${B + 4}" text-anchor="end">0</text>
    ${bars}
  </svg>`;
}

function renderStackedBarSvg(periods, keys, getVal, meta, curPeriod, { wide = false, unitFmt, totFmt } = {}) {
  const W = wide ? 1080 : 520, H = 178, L = 40, R = W - 28, B = 142, T = 26;
  const totals = periods.map(p => keys.reduce((s, k) => s + (getVal(p, k) ?? 0), 0));
  const max = Math.max(...totals, 1e-6) * 1.15;
  const slot = (R - L) / Math.max(periods.length, 1);
  const bw = Math.min(44, Math.max(18, slot * 0.54));
  const fmt = unitFmt ?? (v => fmtUnitVal(v, meta));
  const fmtTot = totFmt ?? ((v) => fmt(v));
  const bars = periods.map((p, i) => {
    const cx = L + slot * (i + 0.5);
    const isPar = p === curPeriod;
    let yCursor = B;
    const segs = keys.map((k, ki) => {
      const val = getVal(p, k) ?? 0;
      const h = (val / max) * (B - T);
      yCursor -= h;
      const label = h >= 16
        ? `<text class="inbar" x="${cx.toFixed(1)}" y="${(yCursor + h / 2 + 3).toFixed(1)}" text-anchor="middle">${esc(fmt(val))}</text>`
        : (val > 0 ? `<text class="ax" x="${(cx + bw / 2 + 4).toFixed(1)}" y="${(yCursor + h / 2 + 3).toFixed(1)}" text-anchor="start">${esc(fmt(val))}</text>` : '');
      return `<rect${isPar ? ' class="par"' : ''} x="${(cx - bw / 2).toFixed(1)}" y="${yCursor.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" fill="${PALETTE[ki % PALETTE.length]}"/>${label}`;
    }).join('');
    return `${segs}<text class="tot" x="${cx.toFixed(1)}" y="${(yCursor - 6).toFixed(1)}" text-anchor="middle">${esc(fmtTot(totals[i], p, i))}</text><text class="ax" x="${cx.toFixed(1)}" y="${B + 18}" text-anchor="middle">${esc(shortPeriod(p, isPar))}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.q)}">
    <line class="axis" x1="${L}" y1="${B}" x2="${R}" y2="${B}"/>
    <line class="grid" x1="${L}" y1="${((T + B) / 2).toFixed(1)}" x2="${R}" y2="${((T + B) / 2).toFixed(1)}"/>
    <line class="grid" x1="${L}" y1="${T}" x2="${R}" y2="${T}"/>
    <text class="ax" x="${L - 6}" y="${T + 4}" text-anchor="end">${esc(fmt(max))}</text>
    <text class="ax" x="${L - 6}" y="${((T + B) / 2 + 4).toFixed(1)}" text-anchor="end">${esc(fmt(max / 2))}</text>
    <text class="ax" x="${L - 6}" y="${B + 4}" text-anchor="end">0</text>
    ${bars}
  </svg>`;
}

function renderPairedBarSvg(periods, getPair, meta, curPeriod, { unitFmt } = {}) {
  const W = 520, H = 168, L = 40, R = W - 16, B = 132, T = 24;
  const pairs = periods.map(p => getPair(p));
  const max = Math.max(...pairs.flatMap(([a, r]) => [a, r]), 1e-6) * 1.18;
  const slot = (R - L) / Math.max(periods.length, 1);
  const bw = Math.min(28, Math.max(12, slot * 0.24));
  const gap = 4;
  const fmt = unitFmt ?? (v => fmtUnitVal(v, meta));
  const bars = periods.map((p, i) => {
    const cx = L + slot * (i + 0.5);
    const isPar = p === curPeriod;
    const [added, removed] = pairs[i];
    const hA = Math.max(2, (added / max) * (B - T));
    const hR = Math.max(2, (removed / max) * (B - T));
    const yA = B - hA, yR = B - hR;
    const net = added - removed;
    const netLabel = `${net >= 0 ? '+' : '-'}${fmt(Math.abs(net))}`;
    return `<rect${isPar ? ' class="par"' : ''} x="${(cx - bw - gap / 2).toFixed(1)}" y="${yA.toFixed(1)}" width="${bw.toFixed(1)}" height="${hA.toFixed(1)}" rx="4" fill="var(--c1)"/>`
      + `<text class="tot" x="${(cx - bw / 2 - gap / 2).toFixed(1)}" y="${(yA - 6).toFixed(1)}" text-anchor="middle">+${esc(fmt(added))}</text>`
      + `<rect${isPar ? ' class="par"' : ''} x="${(cx + gap / 2).toFixed(1)}" y="${yR.toFixed(1)}" width="${bw.toFixed(1)}" height="${hR.toFixed(1)}" rx="4" fill="var(--c4)"/>`
      + `<text class="tot" x="${(cx + bw / 2 + gap / 2).toFixed(1)}" y="${(yR - 6).toFixed(1)}" text-anchor="middle">-${esc(fmt(removed))}</text>`
      + `<text class="ax" x="${cx.toFixed(1)}" y="${B + 18}" text-anchor="middle">${esc(`${shortPeriod(p, isPar)} (${netLabel})`)}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.q)}">
    <line class="axis" x1="${L}" y1="${B}" x2="${R}" y2="${B}"/>
    <line class="grid" x1="${L}" y1="${((T + B) / 2).toFixed(1)}" x2="${R}" y2="${((T + B) / 2).toFixed(1)}"/>
    <line class="grid" x1="${L}" y1="${T}" x2="${R}" y2="${T}"/>
    <text class="ax" x="${L - 6}" y="${T + 4}" text-anchor="end">${esc(fmt(max))}</text>
    <text class="ax" x="${L - 6}" y="${((T + B) / 2 + 4).toFixed(1)}" text-anchor="end">${esc(fmt(max / 2))}</text>
    <text class="ax" x="${L - 6}" y="${B + 4}" text-anchor="end">0</text>
    ${bars}
  </svg>`;
}

const renderSBar = (segs, leg) => `<div class="sbar">${segs.map(s => `<i style="width:${s.pct.toFixed(1)}%;background:${s.color}">${s.pct >= 9 && s.label ? s.label : ''}</i>`).join('')}</div>${leg?.length ? `<div class="sleg">${leg.map(l => `<span><i style="background:${l.color}"></i>${l.label} <b>${esc(l.val)}</b></span>`).join('')}</div>` : ''}`;

const renderHBars = rows => `<div class="hbars">${rows.map(r => `<div class="hbrow"><span class="hl">${r.label}</span><span class="hb"><i style="width:${Math.min(100, Math.max(0, r.pct)).toFixed(1)}%;background:${r.color ?? 'var(--c1)'}"></i></span><b class="hv">${esc(r.val)}</b><em class="hn2">${r.sub ?? ''}</em></div>`).join('')}</div>`;

function renderSnapPanel(m, extraHtml = '') {
  const val = m.skipped ? '-' : formatVal(m.display.value, m.meta);
  const unit = m.display.value === null || m.skipped ? '' : ` ${esc(m.meta.unit)}`;
  return `<div ${measureAttrs(m, 'panel')}>
    ${renderPanelHead(m, '', { emitShownVal: false })}
    <div class="snap-big"><span class="num"><span class="v" data-shown-val>${esc(val)}</span>${unit}</span><span class="den">n=<span data-shown-n>${m.display.n}</span> · ${esc(shortPeriod(m.latestPeriod, m.isRunning))}</span></div>
    ${extraHtml}
  </div>`;
}

function renderTrendOrTile(m, curPeriod, { kind = 'bar', wide = false, threshold = null, extraBody = '' } = {}) {
  const pts = m.allSeries.filter(s => s.value !== null && Number.isFinite(s.value)).slice(-8);
  if (pts.length < TREND_MIN_PERIODS) return renderEarlyTile(m, curPeriod, extraBody);
  const svg = kind === 'line'
    ? renderLineChartSvg(pts, m.meta, curPeriod, { wide, threshold })
    : renderBarChartSvg(pts, m.meta, curPeriod, { wide });
  return `<div ${measureAttrs(m, 'panel')}>${renderPanelHead(m, '', { range: true })}${svg}${extraBody}</div>`;
}

function renderOverviewTab(views, curWeek) {
  const byId = new Map(views.map(v => [v.id, v]));
  const kpiIds = [
    'session-cost-usd-per-week',
    'sessions-per-week',
    'session-cache-hit-share',
    'curate-success-share',
    'guard-block-fires-per-session',
    'knowledge-notes-created-per-week',
  ];
  const kpis = kpiIds.map(id => {
    const m = byId.get(id);
    const pts = m.allSeries.filter(s => s.value !== null && Number.isFinite(s.value));
    const cur = pts.at(-1), prev = pts.length >= 2 ? pts.at(-2) : null;
    let deltaCls = 'neu', deltaTxt = esc(shortPeriod(m.latestPeriod, m.isRunning));
    let kpiCls = '';
    if (cur && prev && prev.value !== 0) {
      const diff = m.meta.unit === '%' ? (cur.value - prev.value) * 100 : cur.value - prev.value;
      const pct = ((cur.value - prev.value) / Math.abs(prev.value)) * 100;
      const arrow = diff > 0 ? '▲' : diff < 0 ? '▼' : '·';
      const isGood = (m.meta.good === 'down' && diff < 0) || (m.meta.good === 'up' && diff > 0);
      const isBad = (m.meta.good === 'down' && diff > 0) || (m.meta.good === 'up' && diff < 0);
      deltaCls = isGood ? 'good' : isBad ? 'bad' : 'neu';
      kpiCls = isGood ? 'kg' : isBad ? 'kw' : '';
      deltaTxt = `${arrow} ` + (m.meta.unit === '%'
        ? t(`${diff >= 0 ? '+' : ''}${diff.toFixed(1)} đpt`, `${diff >= 0 ? '+' : ''}${diff.toFixed(1)} pp`)
        : t(`${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`, `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`))
      + t(` so với ${shortPeriod(prev.period)}`, ` vs ${shortPeriod(prev.period)}`);
    }
    const sparkColor = kpiCls === 'kg' ? 'var(--c4)' : kpiCls === 'kw' ? 'var(--c3)' : 'var(--c1)';
    const valStr = fmtUnitVal(m.display.value, m.meta);
    return `<div ${measureAttrs(m, `kpi ${kpiCls}`.trim())}>
      <div>
        <div class="kt-row"><div class="kt">${t(m.meta.q, m.meta.qEn)}</div><span class="wmeta">${windowText(m)} <span class="wn">· n=<span data-shown-n>${m.display.n}</span></span></span></div>
        <div class="kv"><span class="v" data-shown-val>${esc(valStr)}</span></div>
        <div class="delta ${deltaCls}">${deltaTxt} <span class="unit-pill">${t(m.meta.unitLabel, m.meta.unitLabelEn)}</span><span class="good-pill">${t(m.meta.goodLabel, m.meta.goodLabelEn)}</span></div>
      </div>
      ${renderSparkSvg(pts, m.meta, curWeek, sparkColor)}
    </div>`;
  }).join('');

  const cliRole = byId.get('sessions-per-cli-role-week');
  const cliSess = byId.get('sessions-per-week');
  const cliRolePeriods = cliSess.periods.filter(p => (cliSess.periodMap.get(p) ?? []).some(r => r.value !== null)).slice(-6);
  const clis = [...new Set(cliSess.latestRows.map(r => r.id.slice('sessions-per-week.'.length)))].filter(Boolean);
  const leftChart = cliRolePeriods.length >= TREND_MIN_PERIODS
    ? renderStackedBarSvg(cliRolePeriods, clis, (p, c) => cliSess.periodMap.get(p)?.find(r => r.id === `sessions-per-week.${c}`)?.value ?? 0, cliSess.meta, curWeek, { unitFmt: v => String(Math.round(v)) })
      + `<div class="legend" style="margin-top:6px;padding-top:8px">${clis.map((c, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(c)}</span>`).join('')}</div>`
    : `<div class="note"><span class="early-badge">${t(`Cần ${TREND_MIN_PERIODS} tuần để vẽ xu hướng (mới có ${cliRolePeriods.length} tuần)`, `Needs ${TREND_MIN_PERIODS} weeks to draw a trend (only ${cliRolePeriods.length} so far)`)}</span></div>`;
  const roles = [...new Set(cliRole.latestRows.map(r => r.id.split('.').pop()))].filter(Boolean);
  const matrixClis = [...new Set(cliRole.latestRows.map(r => r.id.slice('sessions-per-cli-role-week.'.length).split('.')[0]))].filter(Boolean);
  const matrixRows = matrixClis.map(cli => {
    const cells = roles.map(role => {
      const v = cliRole.latestRows.find(r => r.id === `sessions-per-cli-role-week.${cli}.${role}`)?.value ?? 0;
      return `<td${v === 0 ? ' class="z"' : ''}>${v}</td>`;
    }).join('');
    const tot = roles.reduce((s, role) => s + (cliRole.latestRows.find(r => r.id === `sessions-per-cli-role-week.${cli}.${role}`)?.value ?? 0), 0);
    return `<tr><td>${esc(cli)}</td>${cells}<td><b>${tot}</b></td></tr>`;
  }).join('');
  const matrix = matrixClis.length
    ? `<div class="tbl-wrap"><table class="crm" aria-label="Session theo CLI và role"><thead><tr><th>CLI (${esc(shortPeriod(cliRole.latestPeriod, cliRole.isRunning))})</th>${roles.map(r => `<th>${esc(r)}</th>`).join('')}<th>${t('Tổng', 'Total')}</th></tr></thead><tbody>${matrixRows}</tbody></table></div>`
    : `<div class="note">${t('Chưa có dữ liệu CLI x role.', 'No CLI x role data yet.')}</div>`;
  const cliRolePanel = `<div ${measureAttrs(cliRole, 'panel')}>${renderPanelHead(cliRole, '', { range: true })}<div class="two"><div>${leftChart}</div><div>${matrix}</div></div></div>`;

  const attn = [];
  const unread = byId.get('knowledge-notes-unread-90d');
  if (unread.display.value && unread.display.n) {
    const pct = ((unread.display.value / unread.display.n) * 100).toFixed(1);
    attn.push({ dot: 'red', title: t('Tồn đọng note chưa đọc cao:', 'High unread-note backlog:'), text: `${unread.display.value} ${t(`trên ${unread.display.n} note đang hoạt động (${pct}%) chưa được đọc lần nào trong 90 ngày qua.`, `of ${unread.display.n} active notes (${pct}%) were never read in the last 90 days.`)}`, tag: 'Bank memory' });
  }
  const cfail = byId.get('curate-failed-run-share');
  if (cfail.display.value !== null && cfail.display.value > 0) {
    attn.push({ dot: 'amber', title: t('Tỉ lệ run curate thất bại:', 'Curate run failure share:'), text: t(`${(cfail.display.value * 100).toFixed(1)}% thất bại trên ${cfail.display.n} run.`, `${(cfail.display.value * 100).toFixed(1)}% failed of ${cfail.display.n} runs.`), tag: 'Curate' });
  }
  const sc = byId.get('session-start-chars');
  const warnChars = CONTEXT_WARN_CHARS();
  if (sc.display.value !== null && sc.display.value > warnChars) {
    attn.push({ dot: 'amber', title: t(`Context đầu session vượt ${Math.round(warnChars / 1000)}k:`, `Session-start context over ${Math.round(warnChars / 1000)}k:`), text: t(`Scope lớn nhất ở mức ${formatVal(sc.display.value, sc.meta)} ký tự.`, `Largest scope at ${formatVal(sc.display.value, sc.meta)} chars.`), tag: 'Bank memory' });
  }
  const attnBox = `<div class="box"><h2>${t('Cần chú ý', 'Needs attention')}</h2><div class="attn">${attn.length ? attn.map(a => `<div class="attn-item"><span class="dot ${a.dot}"></span><div><b>${a.title}</b> ${a.text}</div><span class="meta-tag">${esc(a.tag)}</span></div>`).join('') : `<div class="note">${t('Không có cảnh báo nào ở ảnh chụp hiện tại.', 'No warnings in the current snapshot.')}</div>`}</div></div>`;

  const cbm = byId.get('cost-by-model');
  const cbmPeriods = cbm.periods.filter(p => (cbm.periodMap.get(p) ?? []).some(r => r.value > 0)).slice(-6);
  const topModels = [...cbm.latestRows].filter(r => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 4).map(r => r.id.slice('cost-by-model.'.length));
  const cbmBody = cbmPeriods.length >= TREND_MIN_PERIODS && topModels.length
    ? renderStackedBarSvg(cbmPeriods, [...topModels, 'other'], (p, mKey) => {
      const rs = cbm.periodMap.get(p) ?? [];
      if (mKey === 'other') return rs.filter(r => !topModels.includes(r.id.slice('cost-by-model.'.length))).reduce((s, r) => s + (r.value ?? 0), 0);
      return rs.find(r => r.id === `cost-by-model.${mKey}`)?.value ?? 0;
    }, cbm.meta, curWeek, { unitFmt: v => `$${v >= 10 ? Math.round(v) : v.toFixed(1)}` })
      + `<div class="legend">${[...topModels, 'other'].map((m, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${m === 'other' ? t('khác', 'other') : esc(m.split('/').pop())}</span>`).join('')}</div>`
    : `<div class="note"><span class="early-badge">${t(`Cần ${TREND_MIN_PERIODS} tuần để vẽ xu hướng (mới có ${cbmPeriods.length} tuần)`, `Needs ${TREND_MIN_PERIODS} weeks to draw a trend (only ${cbmPeriods.length} so far)`)}</span></div>`;
  const cbmPanel = `<div ${measureAttrs(cbm, 'panel')}>${renderPanelHead(cbm, '', { range: true })}${cbmBody}</div>`;

  const rmc = byId.get('role-model-cost-week');
  const rmcPrefix = 'role-model-cost-week.';
  const parseRmcCost = r => {
    if (!r.id.startsWith(rmcPrefix)) return null;
    const rest = r.id.slice(rmcPrefix.length);
    if (rest.startsWith('coverage.') || rest.startsWith('item.')) return null;
    const i1 = rest.indexOf('.');
    const i2 = i1 > 0 ? rest.indexOf('.', i1 + 1) : -1;
    if (i1 < 0 || i2 < 0) return null;
    return { cli: rest.slice(0, i1), group: rest.slice(i1 + 1, i2), model: rest.slice(i2 + 1), value: r.value, n: r.n ?? 0 };
  };
  const parseRmcItem = r => {
    if (!r.id.startsWith(`${rmcPrefix}item.`)) return null;
    const rest = r.id.slice(`${rmcPrefix}item.`.length);
    const i1 = rest.indexOf('.');
    const i2 = i1 > 0 ? rest.indexOf('.', i1 + 1) : -1;
    if (i1 < 0 || i2 < 0) return null;
    return { cli: rest.slice(0, i1), group: rest.slice(i1 + 1, i2), item: rest.slice(i2 + 1), value: r.value ?? 0, n: r.n ?? 0 };
  };
  const fmtUsdCell = v => (v === null || v === undefined || !Number.isFinite(v) ? '-' : `$${v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2)}`);
  const rmcCostRows = rmc.latestRows.map(parseRmcCost).filter(Boolean);
  const rmcItemRows = rmc.latestRows.map(parseRmcItem).filter(Boolean);
  const rmcPeriods = rmc.periods.filter(p => (rmc.periodMap.get(p) ?? []).some(r => parseRmcCost(r)?.value > 0)).slice(-6);
  const groupTotals = new Map();
  for (const c of rmcCostRows) if (c.value > 0) groupTotals.set(c.group, (groupTotals.get(c.group) ?? 0) + c.value);
  const topGroups = [...groupTotals].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([g]) => g);
  const trendGroups = groupTotals.size > 5 ? [...topGroups, 'other'] : topGroups;
  const rmcTrend = rmcPeriods.length >= TREND_MIN_PERIODS && topGroups.length
    ? renderStackedBarSvg(rmcPeriods, trendGroups, (p, gKey) => {
      const rs = (rmc.periodMap.get(p) ?? []).map(parseRmcCost).filter(Boolean);
      if (gKey === 'other') return rs.filter(r => !topGroups.includes(r.group)).reduce((s, r) => s + (r.value ?? 0), 0);
      return rs.filter(r => r.group === gKey).reduce((s, r) => s + (r.value ?? 0), 0);
    }, rmc.meta, curWeek, { unitFmt: v => `$${v >= 10 ? Math.round(v) : v.toFixed(1)}` })
      + `<div class="legend" style="margin-top:6px;padding-top:8px">${trendGroups.map((g, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${g === 'other' ? t('khác', 'other') : esc(g)}</span>`).join('')}</div>`
    : `<div class="note"><span class="early-badge">${t(`Cần ${TREND_MIN_PERIODS} tuần để vẽ xu hướng (mới có ${rmcPeriods.length} tuần)`, `Needs ${TREND_MIN_PERIODS} weeks to draw a trend (only ${rmcPeriods.length} so far)`)}</span></div>`;

  const rmcTables = ['claude-code', 'opencode', 'agy'].map(cli => {
    const mine = rmcCostRows.filter(c => c.cli === cli);
    if (!mine.length) return '';
    const modelTotals = new Map();
    const rowGroupTotals = new Map();
    for (const c of mine) {
      modelTotals.set(c.model, (modelTotals.get(c.model) ?? 0) + (c.value ?? 0));
      rowGroupTotals.set(c.group, (rowGroupTotals.get(c.group) ?? 0) + (c.value ?? 0));
    }
    const models = [...modelTotals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([m]) => m);
    const groups = [...rowGroupTotals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([g]) => g);
    const bodyRows = groups.map(g => {
      const gRows = mine.filter(c => c.group === g);
      const cells = models.map(mod => {
        const hit = gRows.find(c => c.model === mod);
        if (!hit) return '<td class="z">-</td>';
        const per = hit.n > 0 && hit.value !== null ? fmtUsdCell(hit.value / hit.n) : '-';
        return `<td>${hit.n} · ${fmtUsdCell(hit.value)} <span class="wn">(${per})</span></td>`;
      }).join('');
      const totN = gRows.reduce((s, c) => s + c.n, 0);
      const knownCost = gRows.filter(c => c.value !== null);
      const totCost = knownCost.length ? knownCost.reduce((s, c) => s + c.value, 0) : null;
      const avgCost = totN > 0 && totCost !== null ? fmtUsdCell(totCost / totN) : '-';
      const items = rmcItemRows.filter(it => it.cli === cli && it.group === g).sort((a, b) => b.value - a.value).map(it => it.item);
      const itemTxt = items.length ? (g === 'user' ? items.map(x => `user acting as lead on ${x}`).join(', ') : items.join(', ')) : '-';
      const groupLabel = g === 'user' ? `${cli} (user)` : g;
      return `<tr><td>${esc(groupLabel)}</td>${cells}<td><b>${totN} · ${fmtUsdCell(totCost)}</b></td><td><b>${avgCost}</b></td><td style="text-align:left">${esc(itemTxt)}</td></tr>`;
    }).join('');
    const roleCov = rmc.latestRows.find(r => r.id === `${rmcPrefix}coverage.role.${cli}`);
    const itemCov = rmc.latestRows.find(r => r.id === `${rmcPrefix}coverage.item.${cli}`);
    const fmtCov = r => (r && r.value !== null ? `${(r.value * 100).toFixed(1)}% (${Math.round(r.value * r.n)}/${r.n})` : '-');
    const covRow = `<tr class="tot-row"><td>${t('Độ phủ (root)', 'Coverage (root)')}</td><td colspan="${models.length + 3}" style="text-align:left">${t('Role đã đăng ký', 'Registered role')}: <b>${fmtCov(roleCov)}</b> · ${t('Có item', 'With item')}: <b>${fmtCov(itemCov)}</b></td></tr>`;
    return `<div class="tbl-wrap" style="margin-top:10px"><table class="crm" aria-label="${esc(cli)} role x model"><thead><tr><th>${esc(cli)} (${esc(shortPeriod(rmc.latestPeriod, rmc.isRunning))})</th>${models.map(m => `<th title="${esc(m)}">${esc(m.split('/').pop())}</th>`).join('')}<th>${t('Tổng', 'Total')}</th><th title="${t('Với dòng subagent, tính theo mỗi parent session', 'For subagent rows, cost per parent session')}">$/session</th><th style="text-align:left">${t('Item', 'Item')}</th></tr></thead><tbody>${bodyRows}${covRow}</tbody></table></div>`;
  }).filter(Boolean).join('');
  const rmcNote = `<div class="note">${t('Với dòng subagent, $/session tính theo mỗi parent session.', 'For subagent rows, $/session is per parent session.')}</div>`;
  const rmcBody = rmcTables
    ? `${rmcTrend}${rmcTables}${rmcNote}`
    : `<div class="note">${t('Chưa có dữ liệu role x model.', 'No role x model data yet.')}</div>`;
  const rmcPanel = `<div ${measureAttrs(rmc, 'panel')}>${renderPanelHead(rmc, '', { range: true })}${rmcBody}</div>`;

  const cbp = byId.get('cost-by-project');
  const projRows = [...cbp.latestRows].filter(r => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 6);
  const projSum = projRows.reduce((s, r) => s + r.value, 0) || 1;
  const projMax = projRows[0]?.value || 1;
  const cbpPanel = `<div ${measureAttrs(cbp, 'panel')}>${renderPanelHead(cbp)}
    ${renderHBars(projRows.map((r, i) => ({
      label: esc(r.id.slice('cost-by-project.'.length)),
      pct: (r.value / projMax) * 100,
      color: PALETTE[i % PALETTE.length],
      val: `$${formatVal(r.value, cbp.meta)}`,
      sub: `${((r.value / projSum) * 100).toFixed(1)}%`,
    })))}
    <div class="note">${t(`Tổng chi phí trên ${projRows.length} project: `, `Total cost across ${projRows.length} projects: `)}<b>$${formatVal(projSum, cbp.meta)}</b>${t('.', '.')}</div>
  </div>`;

  return `<section class="tab" id="overview">
    <div class="thead"><div><h2 class="tt">${t('Tổng quan', 'Overview')}</h2><p class="tq">${t('Nhịp tuần của chi phí, số session, tỉ lệ hit cache, curate, guard và tốc độ tích lũy knowledge trong bank.', 'Weekly pulse of cost, session counts, cache hit share, curate, guards and knowledge accumulation in the bank.')}</p></div><div class="tm"><span class="chip">${t('6 KPI · 4 phân rã', '6 KPIs · 4 breakdowns')}</span></div></div>
    <div class="kpis">${kpis}</div>
    ${cliRolePanel}
    ${attnBox}
    <div class="two">${cbmPanel}${cbpPanel}</div>
    ${rmcPanel}
  </section>`;
}

function renderFunnelCard({ title, nRuns, unitPill, goodPill, steps, footerHtml }) {
  const rows = steps.map(s => `<div class="fst">
    <span class="flab">${s.label}</span>
    <div class="ftrack"><div class="fbar" style="width:${s.pct.toFixed(1)}%;background:${s.color}"></div></div>
    <span class="fval"><b>${s.count.toLocaleString('en-US')}</b> · ${s.pct.toFixed(1)}%</span>
  </div>`).join('');
  return `<div class="panel">
    <div class="phead"><h3>${title}</h3><span class="wmeta">${t('Toàn bộ', 'All time')} <span class="wn">· n=${nRuns} run</span></span></div>
    <div class="hint"><span class="unit-pill">${unitPill}</span><span class="good-pill">${goodPill}</span></div>
    <div class="fun">${rows}</div>
    ${footerHtml}
  </div>`;
}

function renderCurateTab(views, curWeek, curate) {
  const byId = new Map(views.map(v => [v.id, v]));
  const fail = byId.get('curate-failed-run-share');
  const failPct = (fail.display.value ?? 0) * 100;
  const failClasses = fail.latestRows.filter(r => r.id.includes('.class.') && r.value > 0);
  const failSegs = [
    ...failClasses.map((r, i) => ({ pct: r.value * 100, color: PALETTE[(i + 2) % PALETTE.length], label: `${(r.value * 100).toFixed(0)}%` })),
    { pct: Math.max(0, 100 - failPct), color: 'var(--c4)', label: `${(100 - failPct).toFixed(0)}% ok` },
  ];
  const failLeg = failClasses.map((r, i) => ({ color: PALETTE[(i + 2) % PALETTE.length], label: esc(r.id.split('.class.')[1]), val: `${(r.value * 100).toFixed(1)}%` }));
  const failPanel = renderSnapPanel(fail, renderSBar(failSegs, failLeg));

  const dropPanel = renderSnapPanel(byId.get('curate-dropped-items-per-run'));
  const omisPanel = renderSnapPanel(byId.get('curate-omissions-per-run'));
  const fixPrsPanel = renderTrendOrTile(byId.get('curate-fix-prs-per-month'), curWeek, { kind: 'bar' });

  const dur = byId.get('curate-duration-and-manual-share');
  const manRow = dur.latestRows.find(r => r.id.endsWith('.manual-share'));
  const manPct = (manRow?.value ?? 0) * 100;
  const durBody = manRow && manRow.value !== null ? renderSBar([{ pct: manPct, color: 'var(--c2)', label: t(`${manPct.toFixed(0)}% chạy tay`, `${manPct.toFixed(0)}% manual`) }, { pct: 100 - manPct, color: 'var(--c1)', label: t(`${(100 - manPct).toFixed(0)}% tự động`, `${(100 - manPct).toFixed(0)}% automated`) }], []) : '';
  const durPanel = renderTrendOrTile(dur, curWeek, { kind: 'line', extraBody: durBody });

  const usdBurnedPanel = renderTrendOrTile(byId.get('curate-usd-burned'), curWeek, { kind: 'bar' });
  const retryRoles = [...curate.retryByRole.entries()].map(([role, count]) => ({
    role,
    count,
    cost: curate.retryCostByRole.get(role) ?? 0,
  })).sort((a, b) => (b.cost - a.cost) || (b.count - a.count));
  const retryMax = Math.max(...retryRoles.map(r => r.cost || r.count), 1e-6);
  const retryShare = curate.totalRoleCost > 0 ? ((curate.retryCost / curate.totalRoleCost) * 100).toFixed(1) : '0.0';
  const retryPanel = `<div class="panel">
    <div class="phead"><h3>${t('Tiền lãng phí do retry (chạy lại) rơi vào role nào?', 'Which roles burn retry (re-run) money?')}</h3><span class="wmeta">${t('Toàn bộ', 'All time')} <span class="wn">· n=${curate.roleCalls} ${t('lần gọi', 'calls')}</span></span></div>
    <div class="hint"><span class="unit-pill">${t('USD & số lần retry (attempt > 1)', 'USD & retry counts (attempt > 1)')}</span><span class="good-pill">${t('tốt = giảm', 'good = down')}</span></div>
    <div class="snap-big"><span class="num" style="color:var(--c3)">$${curate.retryCost.toFixed(2)}</span><span class="den">${t(`${retryShare}% của $${curate.totalRoleCost.toFixed(2)} tổng chi phí role`, `${retryShare}% of $${curate.totalRoleCost.toFixed(2)} total role cost`)} · <b>${curate.retryCalls}/${curate.roleCalls}</b> ${t('lần gọi là retry', 'calls were retries')}</span></div>
    ${retryRoles.length ? renderHBars(retryRoles.map((r, i) => ({
      label: esc(r.role),
      pct: ((r.cost || r.count) / retryMax) * 100,
      color: PALETTE[(i + 3) % PALETTE.length],
      val: `$${r.cost.toFixed(2)}`,
      sub: t(`${r.count} lần retry`, `${r.count} retries`),
    }))) : `<div class="empty-box"><b>${t('Chưa có lần retry nào', 'No retries yet')}</b> ${t('trong', 'in')} <code>roles.jsonl</code>.</div>`}
    <div class="note">${t('Đọc từ', 'Read from')} <code>roles.jsonl</code> (<code>attempt &gt; 1</code>)${t(' - cho thấy phần chi phí bị đốt do phải chạy lại từng role.', ' - shows the cost burned by re-running each role.')}</div>
  </div>`;

  const roleCost = byId.get('curate-role-cost-and-timeouts');
  const roleCostRows = roleCost.latestRows.filter(r => r.id.includes('.avg-cost.') && r.value !== null);
  const roleCostMax = Math.max(...roleCostRows.map(r => r.value), 1e-6);
  const roleCostPanel = renderSnapPanel(roleCost, roleCostRows.length ? renderHBars(roleCostRows.map((r, i) => {
    const role = r.id.split('.avg-cost.')[1];
    const failR = roleCost.latestRows.find(x => x.id === `${roleCost.id}.fail-share.${role}`);
    return { label: esc(role), pct: (r.value / roleCostMax) * 100, color: PALETTE[i % PALETTE.length], val: `$${r.value.toFixed(2)}`, sub: failR ? `${(failR.value * 100).toFixed(1)}% fail` : '' };
  })) : `<div class="note">${t('Chưa có dữ liệu role curate.', 'No curate role data yet.')}</div>`);

  const usdPerKeptPanel = renderSnapPanel(byId.get('curate-usd-per-kept-item'));

  const notesAccepted = curate.notesNew + curate.notesUpdated;
  const notesDrafted = notesAccepted + curate.notesSkip;
  const kBase = Math.max(curate.claimsFact, notesDrafted, 1);
  const knowledgeFunnel = renderFunnelCard({
    title: t('Luồng knowledge (note): rút ra -> nháp -> chấp nhận', 'Knowledge (note) funnel: extracted -> drafted -> accepted'),
    nRuns: curate.totalRuns,
    unitPill: t('Phễu fact claim -> note nháp -> note ghi vào bank', 'Fact claim -> draft note -> bank note funnel'),
    goodPill: t('tốt = tỉ lệ giữ ổn định', 'good = stable keep share'),
    steps: [
      { label: t('1. Claim rút ra (fact)', '1. Claims extracted (fact)'), count: curate.claimsFact, pct: (curate.claimsFact / kBase) * 100, color: 'var(--c1c)' },
      { label: t('2. Bản nháp (drafted)', '2. Drafted'), count: notesDrafted, pct: (notesDrafted / kBase) * 100, color: 'var(--c1b)' },
      { label: t('3. Chấp nhận (ghi bank)', '3. Accepted (written to bank)'), count: notesAccepted, pct: (notesAccepted / kBase) * 100, color: 'var(--c1)' },
    ],
    footerHtml: `<div class="note">${t(`Trong ${notesAccepted} note ghi vào bank: `, `Of ${notesAccepted} notes written to the bank: `)}<b>${curate.notesNew} ${t('tạo mới', 'new')}</b>, <b>${curate.notesUpdated} ${t('cập nhật', 'updated')}</b>. ${t(`${curate.notesSkip} nháp bị bỏ qua.`, `${curate.notesSkip} drafts skipped.`)}</div>`,
  });

  const sBase = Math.max(curate.claimsLesson, curate.draftsTotal, 1);
  const skillMax = Math.max(curate.appliedSkill, curate.appliedRule, 1);
  const skillRuleFunnel = renderFunnelCard({
    title: t('Luồng skill & rule: rút ra -> nháp -> chấp nhận', 'Skill & rule funnel: extracted -> drafted -> accepted'),
    nRuns: curate.totalRuns,
    unitPill: t('Phễu lesson claim -> nháp -> owner chấp nhận', 'Lesson claim -> draft -> owner-accepted funnel'),
    goodPill: t('tốt = tỉ lệ chấp nhận tăng', 'good = rising accept share'),
    steps: [
      { label: t('1. Claim rút ra (lesson)', '1. Claims extracted (lesson)'), count: curate.claimsLesson, pct: (curate.claimsLesson / sBase) * 100, color: 'var(--c2b)' },
      { label: t('2. Bản nháp (drafted)', '2. Drafted'), count: curate.draftsTotal, pct: (curate.draftsTotal / sBase) * 100, color: 'var(--c2)' },
      { label: t('3. Chấp nhận (accepted)', '3. Accepted'), count: curate.appliedCount, pct: (curate.appliedCount / sBase) * 100, color: 'var(--c4)' },
    ],
    footerHtml: `<h4>${t('Tách theo loại đã chấp nhận', 'Accepted by kind')}</h4>${renderHBars([
      { label: 'skill', pct: (curate.appliedSkill / skillMax) * 100, color: 'var(--c1)', val: String(curate.appliedSkill), sub: curate.draftsSkill ? t(`từ ${curate.draftsSkill} nháp (${Math.round((curate.appliedSkill / curate.draftsSkill) * 100)}%)`, `from ${curate.draftsSkill} drafts (${Math.round((curate.appliedSkill / curate.draftsSkill) * 100)}%)`) : '' },
      { label: 'rule', pct: (curate.appliedRule / skillMax) * 100, color: 'var(--c2)', val: String(curate.appliedRule), sub: curate.draftsRule ? t(`từ ${curate.draftsRule} nháp (${Math.round((curate.appliedRule / curate.draftsRule) * 100)}%)`, `from ${curate.draftsRule} drafts (${Math.round((curate.appliedRule / curate.draftsRule) * 100)}%)`) : '' },
    ])}`,
  });

  const sc = curate.scopeCounts;
  const totProj = sc.note.project + sc.skill.project + sc.rule.project;
  const totGlob = sc.note.global + sc.skill.global + sc.rule.global;
  const totScope = totProj + totGlob;
  const scopeRows = [
    { label: 'Note', ...sc.note },
    { label: 'Skill', ...sc.skill },
    { label: 'Rule', ...sc.rule },
  ].map(r => {
    const sum = r.project + r.global;
    const pPct = sum ? (r.project / sum) * 100 : 0;
    const gPct = sum ? (r.global / sum) * 100 : 0;
    return `<div class="scope-row">
      <span class="hl"><b>${r.label}</b> (${sum})</span>
      <div class="sbar">${sum ? `<i style="width:${pPct.toFixed(1)}%;background:var(--c1)">${pPct >= 12 ? `${pPct.toFixed(0)}%` : ''}</i><i style="width:${gPct.toFixed(1)}%;background:var(--c4)">${gPct >= 12 ? `${gPct.toFixed(0)}%` : ''}</i>` : ''}</div>
      <span class="hn2"><b>${r.project}</b> project · <b>${r.global}</b> global</span>
    </div>`;
  }).join('');
  const scopePanel = `<div class="panel">
    <div class="phead"><h3>${t('Các mục đã chấp nhận thuộc scope nào: project hay global?', 'Accepted items by scope: project or global?')}</h3><span class="wmeta">${t('Toàn bộ', 'All time')} <span class="wn">· n=${totScope} ${t('mục', 'items')}</span></span></div>
    <div class="hint"><span class="unit-pill">${t('Phân bổ scope (project vs global) của note, skill và rule đã ghi vào bank', 'Scope split (project vs global) of notes, skills and rules written to the bank')}</span><span class="good-pill">${t('tốt = đúng phạm vi sử dụng', 'good = right scope of use')}</span></div>
    ${totScope ? `${renderSBar([
      { pct: (totProj / totScope) * 100, color: 'var(--c1)', label: `${((totProj / totScope) * 100).toFixed(1)}% project (${totProj})` },
      { pct: (totGlob / totScope) * 100, color: 'var(--c4)', label: `${((totGlob / totScope) * 100).toFixed(1)}% global (${totGlob})` },
    ], [])}<div class="scope-grid">${scopeRows}</div>` : `<div class="empty-box">${t('Chưa có mục nào được chấp nhận trong cache curate.', 'No accepted items in the curate cache yet.')}</div>`}
  </div>`;

  const inv = byId.get('curate-written-invalidated-share');
  const invPct = (inv.display.value ?? 0) * 100;
  const invPanel = renderSnapPanel(inv, inv.display.value !== null ? renderSBar([{ pct: invPct, color: 'var(--c3)', label: `${invPct.toFixed(1)}%` }, { pct: 100 - invPct, color: 'var(--c4)', label: t(`${(100 - invPct).toFixed(1)}% còn hiệu lực`, `${(100 - invPct).toFixed(1)}% still valid`) }], []) : '');

  const acc = byId.get('curate-accept-share');
  const accRows = acc.latestRows.filter(r => r.value !== null);
  const accPanel = renderSnapPanel(acc, accRows.length ? renderHBars(accRows.map((r, i) => ({ label: esc(r.id.slice(`${acc.id}.`.length)), pct: r.value * 100, color: PALETTE[i % PALETTE.length], val: `${(r.value * 100).toFixed(1)}%`, sub: `n=${r.n}` }))) : '');

  const accItems = byId.get('curate-accepted-items-per-run');
  const medRows = accItems.latestRows.filter(r => r.id.includes('.median.') && r.value !== null);
  const medMax = Math.max(...medRows.map(r => r.value), 1);
  const accItemsPanel = renderSnapPanel(accItems, medRows.length ? renderHBars(medRows.map((r, i) => {
    const layer = r.id.split('.median.')[1];
    const p90 = accItems.latestRows.find(x => x.id === `${accItems.id}.p90.${layer}`);
    return { label: esc(layer), pct: (r.value / medMax) * 100, color: PALETTE[i % PALETTE.length], val: String(r.value), sub: p90 ? `p90: ${p90.value}` : '' };
  })) : '');

  const findKind = byId.get('curate-finding-share-by-kind');
  const fkRows = findKind.latestRows.filter(r => r.value !== null);
  const findKindPanel = renderSnapPanel(findKind, fkRows.length ? renderSBar(fkRows.map((r, i) => ({ pct: r.value * 100, color: PALETTE[i % PALETTE.length], label: `${(r.value * 100).toFixed(0)}%` })), fkRows.map((r, i) => ({ color: PALETTE[i % PALETTE.length], label: esc(r.id.slice(`${findKind.id}.`.length)), val: `${(r.value * 100).toFixed(1)}%` }))) : `<div class="note">${t('Chưa có dữ liệu findings.', 'No findings data yet.')}</div>`);

  const dec = byId.get('curate-decline-reasons-by-layer');
  const decShares = dec.latestRows.filter(r => r.id.includes('.declined-share.') && r.value !== null);
  const decReasons = dec.latestRows.filter(r => r.id.includes('.reason.') && r.value > 0).sort((a, b) => b.value - a.value).slice(0, 5);
  const decPanel = renderSnapPanel(dec, `${decShares.length ? renderHBars(decShares.map((r, i) => ({ label: esc(r.id.split('.declined-share.')[1]), pct: r.value * 100, color: PALETTE[(i + 2) % PALETTE.length], val: `${(r.value * 100).toFixed(0)}%`, sub: `n=${r.n}` }))) : ''}${decReasons.length ? `<div class="note">${t('Lý do phổ biến: ', 'Top reasons: ')}${decReasons.map(r => `<code>${esc(r.id.split('.reason.')[1])}</code> (${r.value})`).join(', ')}</div>` : ''}`);

  return `<section class="tab" id="curate">
    <div class="thead"><div><h2 class="tt">Curate</h2><p class="tq">${t('Pipeline tự động rút fact, lesson, rule và skill từ session để đưa vào bank - theo dõi độ ổn định, chi phí (gồm retry), phễu nội dung, scope và độ bền.', 'Automated pipeline pulling facts, lessons, rules and skills from sessions into the bank - tracking reliability, cost (incl. retries), content funnels, scope and durability.')}</p></div><div class="tm"><span class="wmeta">${t('Toàn bộ', 'All time')} <span class="wn">· n=${curate.totalRuns} run</span></span><span class="chip">${t('4 nhóm · 13 chỉ số', '4 groups · 13 measures')}</span></div></div>
    <div class="grp"><span class="num">1</span><h3>${t('Độ ổn định & chất lượng run', 'Run reliability & quality')}</h3><span class="gd">${t('Tỉ lệ fail, mục bị bỏ, lỗi bỏ sót, fix PR và thời lượng chạy', 'Fail share, dropped items, omissions, fix PRs and run duration')}</span></div>
    <div class="three">${failPanel}${dropPanel}${omisPanel}</div>
    <div class="two">${fixPrsPanel}${durPanel}</div>
    <div class="grp"><span class="num">2</span><h3>${t('Chi phí & phân bổ theo role', 'Cost & per-role breakdown')}</h3><span class="gd">${t('Chi phí tuần, tiền lãng phí do retry, chi phí/timeout theo role và giá mỗi mục giữ lại', 'Weekly cost, retry waste, per-role cost/timeout and cost per kept item')}</span></div>
    <div class="two">${usdBurnedPanel}${retryPanel}</div>
    <div class="two">${roleCostPanel}${usdPerKeptPanel}</div>
    <div class="grp"><span class="num">3</span><h3>${t('Luồng nội dung & scope', 'Content funnels & scope')}</h3><span class="gd">${t('Phễu claim -> nháp -> chấp nhận tách riêng 2 luồng và phân bổ scope project vs global', 'Claim -> draft -> accepted funnels split into two flows plus project vs global scope split')}</span></div>
    <div class="two">${knowledgeFunnel}${skillRuleFunnel}</div>
    ${scopePanel}
    <div class="grp"><span class="num">4</span><h3>${t('Kết quả, độ bền (Survives) & chất lượng nháp', 'Outcomes, survival (Survives) & draft quality')}</h3><span class="gd">${t('Note curate có sống lâu không, tỉ lệ chấp nhận, findings tự bắt và lý do từ chối', 'How long curate notes survive, accept share, self-caught findings and decline reasons')}</span></div>
    <div class="two">${invPanel}${accPanel}</div>
    <div class="three">${accItemsPanel}${findKindPanel}${decPanel}</div>
  </section>`;
}

function renderOrchestrateTab(views, curWeek) {
  const byId = new Map(views.map(v => [v.id, v]));
  const handoffPanel = renderTrendOrTile(byId.get('orchestrate-handoff-to-merge-hours-median'), curWeek, { kind: 'line', wide: true });

  const bkl = byId.get('backlog-throughput-and-merge-time');
  const bklBody = bkl.latestRows.length ? renderHBars(bkl.latestRows.filter(r => r.value !== null).map((r, i) => ({
    label: esc(r.id.slice(`${bkl.id}.`.length)), pct: r.unit === 'hours' ? 30 : Math.min(100, (r.value / Math.max(...bkl.latestRows.map(x => x.value ?? 0), 1)) * 100),
    color: PALETTE[i % PALETTE.length], val: r.unit === 'hours' ? `${r.value.toFixed(1)}h` : String(r.value), sub: esc(r.unit),
  }))) : '';
  const bklPanel = renderTrendOrTile(bkl, curWeek, { kind: 'bar', wide: true, extraBody: bklBody });

  const usdRunPanel = renderSnapPanel(byId.get('orchestrate-usd-per-run'));
  const sub = byId.get('subagent-cost-share');
  const subPct = (sub.display.value ?? 0) * 100;
  const subBody = sub.display.value !== null ? renderSBar([{ pct: subPct, color: 'var(--c2)', label: `${subPct.toFixed(1)}%` }, { pct: 100 - subPct, color: 'var(--c1)', label: t(`${(100 - subPct).toFixed(1)}% session chính`, `${(100 - subPct).toFixed(1)}% main session`) }], []) : '';
  const subPanel = renderTrendOrTile(sub, curWeek, { kind: 'line', extraBody: subBody });
  const promptBytesPanel = renderSnapPanel(byId.get('orchestrate-prompt-bytes'));

  const ownerTurnsPanel = renderTrendOrTile(byId.get('orchestrate-owner-turns-per-run'), curWeek, { kind: 'line' });
  const autonomyPanel = renderTrendOrTile(byId.get('autonomy-turn-class-share'), curWeek, { kind: 'bar' });
  const unwantedPanel = renderTrendOrTile(byId.get('unwanted-stop-or-workaround-share'), curWeek, { kind: 'line' });
  const runKindPanel = renderTrendOrTile(byId.get('consistency-run-kind-share'), curWeek, { kind: 'bar' });

  const verifiedPanel = renderTrendOrTile(byId.get('verified-body-complete'), curWeek, { kind: 'bar' });
  const noRework = byId.get('hq-no-rework-share-proxy');
  const nrPct = (noRework.display.value ?? 0) * 100;
  const noReworkPanel = renderSnapPanel(noRework, noRework.display.value !== null ? renderSBar([{ pct: nrPct, color: 'var(--c4)', label: `${nrPct.toFixed(1)}%` }, { pct: 100 - nrPct, color: 'var(--c3)', label: `${(100 - nrPct).toFixed(1)}%` }], []) : '');
  const fixPrsMergedPanel = renderTrendOrTile(byId.get('fix-prs-per-merged-pr'), curWeek, { kind: 'bar', wide: true });
  const roleMapPanel = renderTrendOrTile(byId.get('role-map-misses-per-week'), curWeek, { kind: 'bar', wide: true });

  return `<section class="tab" id="orchestrate">
    <div class="thead"><div><h2 class="tt">Orchestrate</h2><p class="tq">${t('Tốc độ bàn giao PR, chi phí mỗi run, tải điều hướng của owner, mức độ tự chủ, chất lượng đầu ra và định tuyến worker.', 'PR delivery speed, cost per run, owner steering load, autonomy, output quality and worker routing.')}</p></div><div class="tm"><span class="chip">${t('5 nhóm · 13 chỉ số', '5 groups · 13 measures')}</span></div></div>
    <div class="grp"><span class="num">1</span><h3>${t('Tốc độ bàn giao & luồng backlog', 'Delivery speed & backlog flow')}</h3><span class="gd">${t('Thời gian từ handoff đến merge và thông lượng backlog mỗi tuần', 'Handoff-to-merge time and weekly backlog throughput')}</span></div>
    ${handoffPanel}${bklPanel}
    <div class="grp"><span class="num">2</span><h3>${t('Chi phí', 'Cost')}</h3><span class="gd">${t('Chi phí mỗi run, tỉ trọng subagent và dung lượng prompt orchestrate', 'Cost per run, subagent share and orchestrate prompt size')}</span></div>
    <div class="two">${usdRunPanel}${subPanel}</div>
    ${promptBytesPanel}
    <div class="grp"><span class="num">3</span><h3>${t('Tải điều hướng của owner & mức độ tự chủ', 'Owner steering load & autonomy')}</h3><span class="gd">${t('Số lượt owner phải điều hướng, tỉ lệ lượt tự chủ, dừng ngoài ý muốn và cơ cấu loại run', 'Owner turns needed, autonomy share, unwanted stops and run-kind mix')}</span></div>
    <div class="two">${ownerTurnsPanel}${autonomyPanel}</div>
    <div class="two">${unwantedPanel}${runKindPanel}</div>
    <div class="grp"><span class="num">4</span><h3>${t('Chất lượng đầu ra', 'Output quality')}</h3><span class="gd">${t('PR có phần xác minh đầy đủ, merge sạch không phải sửa lại và tỉ lệ fix PR', 'PRs with complete verified bodies, clean merges without rework and fix-PR ratio')}</span></div>
    <div class="two">${verifiedPanel}${noReworkPanel}</div>
    ${fixPrsMergedPanel}
    <div class="grp"><span class="num">5</span><h3>${t('Định tuyến worker', 'Worker routing')}</h3><span class="gd">${t('Số lần lệch role-map và thời gian worker phải chờ', 'Role-map miss count and how long workers wait')}</span></div>
    ${roleMapPanel}
  </section>`;
}

function renderBankMemoryTab(views, curWeek, curMonth) {
  const byId = new Map(views.map(v => [v.id, v]));
  const invPanel = renderTrendOrTile(byId.get('knowledge-notes-invalidated-per-week'), curWeek, { kind: 'bar' });
  const unread = byId.get('knowledge-notes-unread-90d');
  const unPct = unread.display.n ? ((unread.display.value ?? 0) / unread.display.n) * 100 : 0;
  const unreadPanel = renderSnapPanel(unread, unread.display.value !== null ? renderSBar([{ pct: unPct, color: 'var(--c3)', label: t(`${unPct.toFixed(1)}% chưa đọc`, `${unPct.toFixed(1)}% unread`) }, { pct: 100 - unPct, color: 'var(--c4)', label: t(`${(100 - unPct).toFixed(1)}% đã đọc`, `${(100 - unPct).toFixed(1)}% read`) }], []) : '');
  const readPanel = renderTrendOrTile(byId.get('knowledge-read-count'), curWeek, { kind: 'bar' });
  const defects = byId.get('knowledge-summary-defects-share');
  const defPct = (defects.display.value ?? 0) * 100;
  const defectsPanel = renderSnapPanel(defects, defects.display.value !== null ? renderSBar([{ pct: defPct, color: 'var(--c3)', label: `${defPct.toFixed(1)}%` }, { pct: 100 - defPct, color: 'var(--c4)', label: t(`${(100 - defPct).toFixed(1)}% đạt chuẩn`, `${(100 - defPct).toFixed(1)}% up to standard`) }], []) : '');

  const searchCallsPanel = renderTrendOrTile(byId.get('bank-search-calls-per-session'), curWeek, { kind: 'line' });
  const searchZeroPanel = renderTrendOrTile(byId.get('bank-search-zero-hit-share'), curWeek, { kind: 'line' });

  const startCharsPanel = renderTrendOrTile(byId.get('session-start-chars'), curWeek, { kind: 'line', threshold: CONTEXT_WARN_CHARS() });
  const comp = byId.get('session-start-composition');
  const compLayers = ['rules', 'index', 'skills'];
  const compPeriods = comp.periods.filter(p => (comp.periodMap.get(p) ?? []).some(r => r.value > 0)).slice(-6);
  const compSvg = compPeriods.length >= TREND_MIN_PERIODS
    ? renderStackedBarSvg(compPeriods, compLayers, (p, layer) => {
      const rs = (comp.periodMap.get(p) ?? []).filter(r => r.id.endsWith(`.${layer}`));
      return rs.length ? Math.max(...rs.map(r => r.value ?? 0)) : 0;
    }, comp.meta, curWeek, { unitFmt: v => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)) })
      + `<div class="legend">${compLayers.map((l, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${l}</span>`).join('')}</div>`
    : null;
  const compPanel = compSvg
    ? `<div ${measureAttrs(comp, 'panel')}>${renderPanelHead(comp, '', { range: true })}${compSvg}</div>`
    : renderEarlyTile(comp, curWeek);

  const skill = byId.get('skill-miss-share');
  const neverLoaded = skill.latestRows.filter(r => r.id.includes('.never-loaded.')).map(r => r.id.split('.never-loaded.')[1]);
  const skPct = (skill.display.value ?? 0) * 100;
  const skillBody = `${skill.display.value !== null ? renderSBar([{ pct: 100 - skPct, color: 'var(--c4)', label: t(`${(100 - skPct).toFixed(0)}% đã nạp`, `${(100 - skPct).toFixed(0)}% loaded`) }, { pct: skPct, color: 'var(--c3)', label: `${skPct.toFixed(1)}%` }], []) : ''}${neverLoaded.length ? `<div class="note">${t('Skill chưa từng được nạp:', 'Skills never loaded:')}</div><div class="pill-list">${neverLoaded.slice(0, 8).map(s => `<span>${esc(s)}</span>`).join('')}${neverLoaded.length > 8 ? `<span>${t(`+${neverLoaded.length - 8} khác`, `+${neverLoaded.length - 8} more`)}</span>` : ''}</div>` : ''}`;
  const skillPanel = renderTrendOrTile(skill, curWeek, { kind: 'line', wide: true, extraBody: skillBody });

  const fmtTok = v => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)));
  const cleanupAct = byId.get('cleanup-actions-per-month');
  const CLEAN_TYPE_META = [
    { key: 'merge', label: t('Gộp / khử trùng (merge)', 'Merge / sanitize'), color: 'var(--c1)' },
    { key: 'compress', label: t('Nén gọn (compress)', 'Compress'), color: 'var(--c1b)' },
    { key: 'demote', label: t('Hạ rule -> skill (demote)', 'Demote rule -> skill'), color: 'var(--c2)' },
    { key: 'promote', label: t('Lên framework (skill/agent)', 'Promote to framework (skill/agent)'), color: 'var(--c4)' },
    { key: 'remove', label: t('Xóa bỏ (remove)', 'Remove'), color: 'var(--c3)' },
  ];
  let cleanupActPanel;
  if (cleanupAct.empty || cleanupAct.skipped) {
    cleanupActPanel = renderEarlyTile(cleanupAct, curWeek);
  } else if ((cleanupAct.display.value ?? 0) === 0 && cleanupAct.display.n === 0) {
    cleanupActPanel = renderSnapPanel(
      cleanupAct,
      `<div class="empty-box"><b>${t('Chưa có sự kiện dọn dẹp nào (n=0):', 'No cleanup events yet (n=0):')}</b> ${t('ledger sự kiện bảo trì bắt đầu ghi từ 2026-11-27.', 'the maintenance-event ledger starts recording on 2026-11-27.')}</div>`,
    );
  } else {
    const bySuffix = new Map(cleanupAct.latestRows.map(r => [r.id.slice(cleanupAct.id.length + 1), r]));
    const rows = CLEAN_TYPE_META.map(t => ({
      ...t,
      count: bySuffix.get(`clean-${t.key}-count`)?.value ?? 0,
      tokens: bySuffix.get(`clean-${t.key}-tokens`)?.value ?? 0,
    }));
    const maxCnt = Math.max(...rows.map(r => r.count), 1);
    const bars = renderHBars(rows.map(r => ({
      label: r.label,
      pct: (r.count / maxCnt) * 100,
      color: r.color,
      val: String(r.count),
      sub: r.tokens > 0 ? `-${fmtTok(r.tokens)} tok` : (r.tokens < 0 ? `+${fmtTok(Math.abs(r.tokens))} tok` : '0 tok'),
    })));
    const monthNote = cleanupAct.allSeries.length
      ? `<div class="note">${t('Theo tháng:', 'By month:')} ${cleanupAct.allSeries.slice(-6).map(s => `${esc(shortPeriod(s.period, s.period === cleanupAct.latestPeriod && cleanupAct.isRunning))}: <b>${s.value ?? 0}</b>`).join(' · ')}</div>`
      : '';
    cleanupActPanel = `<div ${measureAttrs(cleanupAct, 'panel')}>${renderPanelHead(cleanupAct)}${bars}${monthNote}</div>`;
  }

  const cleanupBatch = byId.get('cleanup-tokens-saved-per-batch');
  const batchRows = cleanupBatch.latestRows.filter(r => r.id.includes('.batch-')).sort((a, b) => (a.id < b.id ? 1 : -1));
  const maxBatchTok = Math.max(...batchRows.map(r => Math.abs(r.value ?? 0)), 1);
  const batchBars = batchRows.length
    ? renderHBars(batchRows.map(r => ({
      label: esc(r.id.split('.batch-')[1]),
      pct: (Math.abs(r.value ?? 0) / maxBatchTok) * 100,
      color: 'var(--c4)',
      val: `${(r.value ?? 0) >= 0 ? '-' : '+'}${fmtTok(Math.abs(r.value ?? 0))}`,
      sub: t(`${r.n ?? 0} mục`, `${r.n ?? 0} items`),
    })))
    : `<div class="empty-box">${t('Chưa có đợt dọn dẹp nào được ghi nhận.', 'No cleanup batches recorded yet.')}</div>`;
  const meanBatch = cleanupBatch.latestRows.find(r => r.id === `${cleanupBatch.id}.tokens-per-batch`);
  const batchNote = meanBatch && Number.isFinite(meanBatch.value)
    ? `<div class="note">${t('Trung bình', 'On average')} <b>-${fmtTok(meanBatch.value)} tok</b>${t(' mỗi đợt', ' per batch')}</div>`
    : '';
  const cleanupBatchPanel = renderSnapPanel(cleanupBatch, `${batchBars}${batchNote}`);

  const guardInjPanel = renderTrendOrTile(byId.get('guard-inject-fires-per-session'), curWeek, { kind: 'line' });
  const guardTop = byId.get('guard-pass-fail-and-top-5');
  const top5Rows = guardTop.latestRows.filter(r => r.id.includes('.top.')).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, 5);
  const top5Max = Math.max(...top5Rows.map(r => r.value ?? 0), 1);
  const guardTopPanel = renderSnapPanel(guardTop, top5Rows.length ? renderHBars(top5Rows.map((r, i) => ({ label: esc(r.id.split('.top.')[1]), pct: ((r.value ?? 0) / top5Max) * 100, color: PALETTE[i % PALETTE.length], val: String(r.value ?? 0), sub: esc(r.unit) }))) : '');

  const correctsPanel = renderTrendOrTile(byId.get('corrects-lines-per-month'), curWeek, { kind: 'bar' });
  const mistakesPanel = renderTrendOrTile(byId.get('recorded-mistakes'), curWeek, { kind: 'bar' });
  const toolErr = byId.get('tool-errors-per-session');
  const topErrs = toolErr.latestRows.filter(r => r.id.includes('.top.')).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, 6);
  const topErrMax = Math.max(...topErrs.map(r => r.value ?? 0), 1);
  const errBars = topErrs.length ? renderHBars(topErrs.map((r, i) => ({ label: esc(r.id.split('.top.')[1]), pct: ((r.value ?? 0) / topErrMax) * 100, color: PALETTE[i % PALETTE.length], val: String(r.value ?? 0), sub: esc(r.unit) }))) : '';
  const toolErrPts = toolErr.allSeries.filter(s => s.value !== null && Number.isFinite(s.value)).slice(-8);
  const toolErrPanel = toolErrPts.length >= TREND_MIN_PERIODS
    ? (errBars
      ? `<div ${measureAttrs(toolErr, 'panel')}>${renderPanelHead(toolErr, '', { range: true })}<div class="two">${renderLineChartSvg(toolErrPts, toolErr.meta, curWeek)}${errBars}</div></div>`
      : `<div ${measureAttrs(toolErr, 'panel')}>${renderPanelHead(toolErr, '', { range: true })}${renderLineChartSvg(toolErrPts, toolErr.meta, curWeek, { wide: true })}</div>`)
    : renderEarlyTile(toolErr, curWeek, errBars);

  const stock = byId.get('rule-skill-stock');
  const stockKeys = ['rule-tokens', 'skill-desc-tokens', 'skill-body-tokens'];
  const stockLabels = [t('rule (luôn nạp)', 'rules (always loaded)'), t('skill description (luôn nạp)', 'skill descriptions (always loaded)'), t('SKILL.md body (khi trigger)', 'SKILL.md body (on trigger)')];
  const stockPeriods = stock.periods.filter(p => (stock.periodMap.get(p) ?? []).some(r => r.value > 0)).slice(-6);
  const stockRowVal = (rows, scope, sfx) => rows.find(r => r.id === `${stock.id}.${scope}.${sfx}`)?.value ?? 0;
  const stockLatest = stock.latestRows ?? [];
  const stockScopes = [...new Set(stockLatest.map(r => r.id.slice(stock.id.length + 1).split('.').slice(0, -1).join('.')).filter(s => s && s !== 'total'))];
  const sumStock = (scopeList, sfx) => scopeList.reduce((s, sc) => s + stockRowVal(stockLatest, sc, sfx), 0);
  const projScopes = stockScopes.filter(s => s !== 'global');
  const stockTableRows = stockLatest.length
    ? [
      { label: 'project', rc: sumStock(projScopes, 'rule-count'), rt: sumStock(projScopes, 'rule-tokens'), sc: sumStock(projScopes, 'skill-count'), sd: sumStock(projScopes, 'skill-desc-tokens'), sb: sumStock(projScopes, 'skill-body-tokens') },
      { label: 'global', rc: sumStock(['global'], 'rule-count'), rt: sumStock(['global'], 'rule-tokens'), sc: sumStock(['global'], 'skill-count'), sd: sumStock(['global'], 'skill-desc-tokens'), sb: sumStock(['global'], 'skill-body-tokens') },
      { label: t('Tổng', 'Total'), cls: 'tot-row', rc: stockRowVal(stockLatest, 'total', 'rule-count'), rt: stockRowVal(stockLatest, 'total', 'rule-tokens'), sc: stockRowVal(stockLatest, 'total', 'skill-count'), sd: stockRowVal(stockLatest, 'total', 'skill-desc-tokens'), sb: stockRowVal(stockLatest, 'total', 'skill-body-tokens') },
    ].map(r => `<tr${r.cls ? ` class="${r.cls}"` : ''}><td>${r.label}</td><td>${r.rc} · ${esc(fmtTok(r.rt))}</td><td>${r.sc}</td><td>${esc(fmtTok(r.sd))} tok</td><td>${esc(fmtTok(r.sb))} tok</td></tr>`).join('')
    : '';
  const stockTableHtml = stockTableRows
    ? `<div class="tbl-wrap" style="margin-top:10px"><table class="crm" aria-label="Tồn kho rule và skill theo scope"><thead><tr><th>Scope (${esc(shortPeriod(stock.latestPeriod, stock.isRunning))})</th><th>Rule (sl · tok)</th><th>Skill (sl)</th><th>${t('Skill desc (luôn nạp)', 'Skill desc (always loaded)')}</th><th>SKILL.md body (trigger)</th></tr></thead><tbody>${stockTableRows}</tbody></table></div>`
    : '';
  const stockSvg = stockPeriods.length >= TREND_MIN_PERIODS
    ? renderStackedBarSvg(stockPeriods, stockKeys, (p, k) => stockRowVal(stock.periodMap.get(p) ?? [], 'total', k), stock.meta, curWeek, {
      unitFmt: fmtTok,
      totFmt: (tot, p) => {
        const rs = stock.periodMap.get(p) ?? [];
        const cnt = stockRowVal(rs, 'total', 'rule-count') + stockRowVal(rs, 'total', 'skill-count');
        return `${fmtTok(tot)} (${cnt})`;
      },
    }) + `<div class="legend">${stockLabels.map((l, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(l)}</span>`).join('')}</div>`
    : null;
  const stockPanel = stockSvg
    ? `<div ${measureAttrs(stock, 'panel')}>${renderPanelHead(stock, '', { range: true })}${stockSvg}${stockTableHtml}</div>`
    : renderEarlyTile(stock, curWeek, stockTableHtml);

  const flow = byId.get('rule-skill-stock-flow');
  const flowPeriods = flow.periods.slice(-6);
  const flowPair = p => {
    const rs = flow.periodMap.get(p) ?? [];
    return [
      rs.find(r => r.id === `${flow.id}.total.added`)?.value ?? 0,
      rs.find(r => r.id === `${flow.id}.total.removed`)?.value ?? 0,
    ];
  };
  const flowSvg = flowPeriods.length >= TREND_MIN_PERIODS
    ? renderPairedBarSvg(flowPeriods, flowPair, flow.meta, curMonth, { unitFmt: fmtTok })
      + `<div class="legend"><span><i style="background:var(--c1)"></i>${t('curate thêm mới', 'added by curate')}</span><span><i style="background:var(--c4)"></i>${t('dọn dẹp cắt giảm', 'removed by cleanup')}</span></div>`
    : null;
  const flowPanel = flowSvg
    ? `<div ${measureAttrs(flow, 'panel')}>${renderPanelHead(flow, '', { range: true })}${flowSvg}</div>`
    : renderEarlyTile(flow, curMonth);

  return `<section class="tab" id="bank-memory">
    <div class="thead"><div><h2 class="tt">Bank memory</h2><p class="tq">${t('Tăng trưởng knowledge, tồn đọng chưa đọc, truy xuất (search), phình context đầu session, skill, bảo trì rule/skill, guard và lỗi tool.', 'Knowledge growth, unread backlog, retrieval (search), session-start context bloat, skills, rule/skill maintenance, guards and tool errors.')}</p></div><div class="tm"><span class="chip">${t('7 nhóm · 18 chỉ số', '7 groups · 18 measures')}</span></div></div>
    <div class="grp"><span class="num">1</span><h3>${t('Kho knowledge & chất lượng', 'Knowledge store & quality')}</h3><span class="gd">${t('Tạo mới vs hủy, tồn đọng 90 ngày chưa đọc, lượt đọc và lỗi summary', 'Created vs invalidated, 90-day unread backlog, read counts and summary defects')}</span></div>
    <div class="two">${invPanel}${unreadPanel}</div>
    <div class="two">${readPanel}${defectsPanel}</div>
    <div class="grp"><span class="num">2</span><h3>${t('Truy xuất (Retrieval)', 'Retrieval')}</h3><span class="gd">${t('Tần suất agent gọi bank search và tỉ lệ trả về 0 kết quả', 'How often agents call bank search and the zero-hit share')}</span></div>
    <div class="two">${searchCallsPanel}${searchZeroPanel}</div>
    <div class="grp"><span class="num">3</span><h3>${t('Context lúc mở session', 'Session-start context')}</h3><span class="gd">${t('Dung lượng context inject đầu session so với ngưỡng 12k ký tự và cơ cấu thành phần', 'Session-start injected context vs the 12k-char threshold and its composition')}</span></div>
    <div class="two">${startCharsPanel}${compPanel}</div>
    <div class="grp"><span class="num">4</span><h3>${t('Skills', 'Skills')}</h3><span class="gd">${t('Tỉ lệ skill bị bỏ lỡ trigger và danh sách skill chưa từng được nạp', 'Missed skill-trigger share and the list of skills never loaded')}</span></div>
    ${skillPanel}
    <div class="grp"><span class="num">5</span><h3>${t('Bảo trì rule & learned skill', 'Rule & learned-skill maintenance')}</h3><span class="gd">${t('Tồn kho số lượng & token theo scope, thao tác dọn dẹp, token tiết kiệm mỗi đợt và tăng trưởng vs dọn dẹp', 'Count & token stock by scope, cleanup actions, tokens saved per batch and growth vs cleanup')}</span></div>
    <div class="two">${stockPanel}${cleanupActPanel}</div>
    <div class="two">${cleanupBatchPanel}${flowPanel}</div>
    <div class="grp"><span class="num">6</span><h3>${t('Guards', 'Guards')}</h3><span class="gd">${t('Tần suất kích hoạt guard inject, tỉ lệ pass/fail và top 5 guard kích hoạt nhiều nhất', 'Guard-inject frequency, pass/fail share and the top 5 most-fired guards')}</span></div>
    <div class="two">${guardInjPanel}${guardTopPanel}</div>
    <div class="grp"><span class="num">7</span><h3>${t('Lỗi & sửa sai', 'Errors & corrections')}</h3><span class="gd">${t('Dòng sửa sai (CORRECTS), lỗi ghi nhận theo tháng và lỗi tool theo session', 'CORRECTS lines, mistakes recorded per month and tool errors per session')}</span></div>
    <div class="two">${correctsPanel}${mistakesPanel}</div>
    ${toolErrPanel}
  </section>`;
}

function renderGuideTab() {
  return `<section class="tab" id="guide">
  <div class="thead">
    <div>
      <h2 class="tt">${t('Hướng dẫn & Thuật ngữ', 'Guide & Glossary')}</h2>
      <p class="tq">${t('Tóm tắt nhanh cách đọc số, quy ước khung thời gian và định nghĩa các thuật ngữ dùng trong 4 tab dữ liệu.', 'Quick summary of how to read the numbers, time-window conventions and definitions of the terms used across the 4 data tabs.')}</p>
    </div>
    <div class="tm"><span class="chip">${t('Đọc nhanh trong 1 phút', '1-minute read')}</span></div>
  </div>
  <div class="intro">
    <div class="box">
      <h2>${t('Cách đọc nhanh', 'Quick read')}</h2>
      <p>${t('Dashboard gom số liệu theo 4 tab: ', 'The dashboard groups measures into 4 tabs: ')}<b>${t('Tổng quan', 'Overview')}</b>, <b>Curate</b>, <b>Orchestrate</b> ${t('và', 'and')} <b>Bank memory</b>. ${t(`Xu hướng chỉ vẽ khi đủ ${TREND_MIN_PERIODS} kỳ; 1-2 kỳ hiện thẻ trạng thái sớm.`, `Trends draw only from ${TREND_MIN_PERIODS} periods; 1-2 periods show an early status tile.`)}</p>
      <div class="steps">
        <div class="step"><i>1</i><b>${t('Số chính & hướng tốt', 'Main value & good direction')}</b>${t('Số lớn là kỳ mới nhất; nhãn xanh báo chiều cải thiện (', 'The big number is the latest period; green labels mark the improving direction (')}<code>${t('tốt = giảm / tăng', 'good = down / up')}</code>${t(').', ').')}</div>
        <div class="step"><i>2</i><b>${t('Khung & cỡ mẫu (n)', 'Window & sample size (n)')}</b>${t('Góc phải mỗi thẻ dùng một chuẩn: ', 'Every card top-right uses one convention: ')}<code>${t('Khung · n=số mẫu', 'Window · n=samples')}</code>${t('.', '.')}</div>
        <div class="step"><i>3</i><b>${t('Kỳ chưa hết (*)', 'Period not ended (*)')}</b>${t('Dấu ', 'The ')}<code>*</code>${t(' và cột nét đứt là kỳ đang chạy, số còn thay đổi.', ' mark and dashed columns are the running period; numbers still change.')}</div>
      </div>
      <h2 class="h2b">${t('Thuật ngữ', 'Glossary')}</h2>
      <div class="term-list">
        <div class="term-row"><strong>Bank</strong>: ${t('kho git lưu trí nhớ chung của mọi agent và CLI (rule, skill, note, guard, log).', 'a git store of the shared memory of every agent and CLI (rules, skills, notes, guards, logs).')}</div>
        <div class="term-row"><strong>Session</strong>: ${t('một phiên làm việc với coding agent (', 'one working session with a coding agent (')}<code>claude-code</code>, <code>opencode</code>, <code>agy</code>, <code>pi</code>${t(').', ').')}</div>
        <div class="term-row"><strong>Rule</strong>: ${t('nguyên tắc luôn nạp ở đầu session và áp dụng liên tục.', 'a principle loaded at session start and applied continuously.')}</div>
        <div class="term-row"><strong>Skill</strong>: ${t('hướng dẫn theo quy trình, chỉ nạp khi đúng tình huống trigger.', 'procedural guidance, loaded only when the trigger situation matches.')}</div>
        <div class="term-row"><strong>Note</strong>: ${t('sự thật đã kiểm chứng về hệ thống hoặc project trong ', 'a verified fact about the system or a project in ')}<code>knowledge/</code>${t('.', '.')}</div>
        <div class="term-row"><strong>Scope</strong>: ${t('phạm vi áp dụng - ', 'application scope - ')}<code>project</code> ${t('(riêng một repo) hoặc ', '(one repo) or ')}<code>global</code> ${t('(mọi repo).', '(every repo).')}</div>
        <div class="term-row"><strong>Run (curate)</strong>: ${t('một lần chạy 6 bước: preflight -> extract -> draft -> validate -> verify -> write.', 'one 6-step run: preflight -> extract -> draft -> validate -> verify -> write.')}</div>
        <div class="term-row"><strong>Retry cost</strong>: ${t('tiền USD tốn cho các lần gọi role chạy lại (', 'USD spent on re-run role calls (')}<code>attempt &gt; 1</code>${t(').', ').')}</div>
        <div class="term-row"><strong>Claim -&gt; Draft -&gt; Accepted</strong>: ${t('phễu curate từ claim rút ra -> bản nháp -> mục ghi vào bank.', 'the curate funnel from extracted claim -> draft -> item written to the bank.')}</div>
        <div class="term-row"><strong>Invalidated</strong>: ${t('note curate viết ra nhưng sau đó bị đánh dấu ', 'a curate-written note later marked ')}<code>invalid_at</code> ${t('hoặc sửa bằng ', 'or fixed via ')}<code>CORRECTS</code>${t('.', '.')}</div>
        <div class="term-row"><strong>Guard</strong>: ${t('kiểm tra tự động trước thao tác - ', 'automated checks before operations - ')}<code>block</code> ${t('chặn lỗi, ', 'blocks mistakes, ')}<code>inject</code> ${t('chèn nhắc nhở.', 'injects reminders.')}</div>
        <div class="term-row"><strong>Skill description vs SKILL.md body</strong>: <code>description</code> ${t('luôn nạp đầu session; ', 'always loads at session start; ')}<code>SKILL.md body</code> ${t('chỉ nạp khi trigger.', 'loads only on trigger.')}</div>
        <div class="term-row"><strong>${t('Cleanup (bảo trì rule/skill)', 'Cleanup (rule/skill maintenance)')}</strong>: ${t('dọn định kỳ (merge, compress, demote, lên framework, remove) để giảm token.', 'periodic cleanup (merge, compress, demote, promote to framework, remove) to cut tokens.')}</div>
        <div class="term-row"><strong>n</strong>: ${t('cỡ mẫu (số session, run, PR, note hoặc lần gọi) làm cơ sở tính chỉ số.', 'the sample size (sessions, runs, PRs, notes or calls) behind the measure.')}</div>
      </div>
    </div>
    <div>
      <div class="box">
        <h2>${t('Nguồn dữ liệu', 'Data sources')}</h2>
        <p>${t('Chỉ số chính đọc từ ', 'Main measures read from ')}<code>bank audit report --all --json</code>${t('; chi tiết curate tính từ ', '; curate details are computed from ')}<code>~/bank/.cache/curate/</code>.</p>
      </div>
      <div class="box">
        <h2>${t('Quy ước khung thời gian', 'Time-window conventions')}</h2>
        <div class="term-list" style="margin-top:8px">
          <div class="term-row"><strong>${t('Tuần W43-W48* · n=142', 'Weeks W43-W48* · n=142')}</strong>: ${t('chuỗi tuần ISO; ', 'ISO week series; ')}<code>n</code> ${t('là cỡ mẫu kỳ mới nhất.', 'is the latest period sample size.')}</div>
          <div class="term-row"><strong>${t('Tháng 10-11* · n=428', 'Months 10-11* · n=428')}</strong>: ${t('chuỗi tháng dương lịch (cần đủ 3 tháng để vẽ biểu đồ).', 'calendar-month series (3 months needed to draw a chart).')}</div>
          <div class="term-row"><strong>${t('30 ngày gần nhất · n=50', 'Last 30 days · n=50')}</strong>: ${t('cửa sổ trượt theo ngày tính tới hiện tại.', 'a rolling daily window up to now.')}</div>
          <div class="term-row"><strong>${t('90 ngày qua · n=302', 'Last 90 days · n=302')}</strong>: ${t('cửa sổ trượt 90 ngày tính tới hôm nay.', 'a rolling 90-day window up to today.')}</div>
          <div class="term-row"><strong>${t('Toàn bộ · n=96', 'All time · n=96')}</strong>: ${t('cộng dồn toàn bộ lịch sử hiện có.', 'all recorded history summed.')}</div>
          <div class="term-row"><strong>${t('Hiện tại · n=12', 'Current · n=12')}</strong>: ${t('ảnh chụp trạng thái tại thời điểm chạy báo cáo.', 'a state snapshot taken at report time.')}</div>
        </div>
      </div>
      <div class="box">
        <h2>${t('Nhãn trạng thái', 'Status labels')}</h2>
        <div style="margin-top:6px">
          <span class="b b-run">${t('W48* · kỳ chưa hết', 'W48* · period not ended')}</span>
          <span class="b b-early">${t('Cần 3 kỳ (trạng thái sớm)', 'Needs 3 periods (early status)')}</span>
          <span class="b b-null">${t('- · chưa có dữ liệu', '- · no data yet')}</span>
          <span class="b b-good">${t('tốt = giảm / tăng', 'good = down / up')}</span>
        </div>
      </div>
    </div>
  </div>
</section>`;
}

const CSS = `:root{
  --bg:#f6f7fb; --card:#fff; --line:#e6e8f0; --line2:#eef0f6; --ink:#0f1222; --mut:#525866; --mut2:#6b7280;
  --c1:#4f46e5; --c1b:#6366f1; --c1c:#c7d2fe; --c2:#d97706; --c2b:#fcd34d; --c3:#dc2626; --c4:#16a34a;
  --inbar:#ffffff;
  --shadow:0 1px 2px rgba(16,24,40,.04),0 2px 8px rgba(16,24,40,.05);
  --shadow2:0 1px 2px rgba(16,24,40,.05),0 8px 24px rgba(16,24,40,.07);
  --r:14px; --r2:10px;
}
@media (prefers-color-scheme: dark){:root{
  --bg:#0e1014; --card:#161920; --line:#252932; --line2:#1e222a; --ink:#eef0f6; --mut:#a3adbf; --mut2:#8b95a7;
  --c1:#818cf8; --c1b:#6366f1; --c1c:#3b3f7a; --c2:#fbbf24; --c2b:#92580a; --c3:#f87171; --c4:#4ade80;
  --inbar:#0e1014;
  --shadow:0 1px 2px rgba(0,0,0,.4),0 2px 8px rgba(0,0,0,.35);
  --shadow2:0 1px 2px rgba(0,0,0,.45),0 8px 24px rgba(0,0,0,.4);
}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:radial-gradient(1100px 360px at 18% -120px,color-mix(in srgb,var(--c1) 10%,transparent),transparent 70%),var(--bg);color:var(--ink);
  font:14px/1.5 -apple-system,BlinkMacSystemFont,"Inter","Segoe UI",system-ui,sans-serif;
  font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
.ban{background:linear-gradient(90deg,#fef3c7,#fffbeb);color:#92400e;font-size:12px;font-weight:600;padding:7px 24px;border-bottom:1px solid #fde68a}
@media (prefers-color-scheme: dark){.ban{background:linear-gradient(90deg,#2a2410,#1d1a0d);color:#fcd34d;border-bottom-color:#3a3416}}
header.top{background:var(--card);border-bottom:1px solid var(--line)}
header.top .inner{max-width:1180px;margin:0 auto;padding:12px 24px;display:flex;justify-content:space-between;align-items:center;gap:16px}
h1{font-size:22px;line-height:1.2;margin:0;letter-spacing:-.025em;font-weight:700}
.grad{background:linear-gradient(100deg,var(--c1),var(--c4) 92%);-webkit-background-clip:text;background-clip:text;color:transparent}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:5px}
.chip{font-size:11px;color:var(--mut);border:1px solid var(--line);background:var(--line2);padding:2px 9px;border-radius:999px}
.meta{color:var(--mut);font-size:11.5px;text-align:right;line-height:1.45;white-space:nowrap}
.meta b{color:var(--ink);font-weight:600}
.tabs{position:sticky;top:0;z-index:20;backdrop-filter:blur(14px);background:color-mix(in srgb,var(--card) 90%,transparent);border-bottom:1px solid var(--line);transition:box-shadow .2s}
.tabs.scrolled{box-shadow:0 8px 24px rgba(16,24,40,.08)}
@media (prefers-color-scheme: dark){.tabs.scrolled{box-shadow:0 8px 24px rgba(0,0,0,.45)}}
.tabs .inner{max-width:1180px;margin:0 auto;padding:9px 24px;display:flex;gap:6px;align-items:center;overflow-x:auto}
.seg{position:relative;display:inline-flex;gap:2px;padding:4px;border-radius:999px;background:var(--line2)}
.seg .ind{position:absolute;top:4px;left:0;height:calc(100% - 8px);width:0;border-radius:999px;background:var(--card);box-shadow:var(--shadow);transition:transform .28s cubic-bezier(.4,0,.2,1),width .28s cubic-bezier(.4,0,.2,1)}
.seg button{position:relative;z-index:1;font:inherit;font-size:13px;font-weight:500;padding:6px 14px;border:none;background:transparent;color:var(--mut);border-radius:999px;cursor:pointer;transition:color .18s;white-space:nowrap}
.seg button:hover{color:var(--ink)}
.seg button.on{color:var(--ink);font-weight:600}
.bd{font-style:normal;font-size:10px;font-weight:600;margin-left:6px;padding:1px 6px;border-radius:999px;background:color-mix(in srgb,var(--ink) 7%,transparent);color:var(--mut2)}
.seg button.on .bd{background:color-mix(in srgb,var(--c1) 14%,transparent);color:var(--c1)}
main{max-width:1180px;margin:0 auto;padding:24px 24px 80px}
section.tab{display:none;scroll-margin-top:72px;padding-top:4px;animation:fade .18s ease-out}
section.tab.on{display:block}
@keyframes fade{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}
.thead{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin:0 0 18px;padding-bottom:12px;border-bottom:1px solid var(--line)}
.tt{font-size:22px;margin:0;letter-spacing:-.025em;font-weight:700}
.tt::after{content:"";display:block;width:36px;height:3px;border-radius:2px;background:linear-gradient(90deg,var(--c1),var(--c4));margin-top:6px}
.tq{margin:6px 0 0;font-size:12.5px;color:var(--mut);max-width:72ch}
.tm{display:flex;gap:6px;flex-wrap:wrap;flex:none;align-items:center}
.box,.panel,.kpi{background:var(--card);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow)}
.box{padding:16px 20px;margin-bottom:16px}
.box h2{font-size:15px;margin:0 0 8px;font-weight:680;letter-spacing:-.01em}
.box h2.h2b{margin-top:16px}
.box p{margin:5px 0;font-size:13px;color:var(--ink)}
.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:16px}
.kpi{padding:14px 16px;position:relative;overflow:hidden;transition:transform .18s,box-shadow .18s;display:flex;flex-direction:column;justify-content:space-between;gap:8px}
.kpi::before{content:"";position:absolute;inset:0 auto 0 0;width:3px;background:var(--c1);opacity:.85}
.kpi.kw::before{background:var(--c3)}
.kpi.kg::before{background:var(--c4)}
.kpi.ka::before{background:var(--c2)}
.kpi.early-tile{justify-content:flex-start;gap:10px}
.kpi:hover{transform:translateY(-1px);box-shadow:var(--shadow2)}
.kt-row{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
.kt{font-size:13px;color:var(--ink);font-weight:650;line-height:1.35}
.kv{font-size:26px;font-weight:750;letter-spacing:-.025em;margin:2px 0;color:var(--ink)}
.ks{font-size:11.5px;color:var(--mut)}
.delta{font-size:11.5px;font-weight:600;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.delta.good{color:var(--c4)}
.delta.bad{color:var(--c3)}
.delta.neu{color:var(--mut)}
.spark{display:block;width:100%;height:auto;margin-top:2px}
.wmeta{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:600;padding:2px 9px;border-radius:999px;background:color-mix(in srgb,var(--c1) 9%,var(--line2));border:1px solid color-mix(in srgb,var(--c1) 20%,var(--line));color:var(--ink);white-space:nowrap;flex:none}
.wmeta .wn{color:var(--mut);font-weight:500}
.early-badge{display:inline-block;font-size:10.5px;font-weight:600;padding:2px 8px;border-radius:999px;background:color-mix(in srgb,var(--c2) 16%,transparent);color:var(--c2);width:fit-content}
.orca-badge{display:inline-block;font-size:10.5px;font-weight:600;padding:2px 8px;border-radius:999px;background:color-mix(in srgb,var(--c2) 16%,transparent);color:var(--c2);border:1px solid color-mix(in srgb,var(--c2) 32%,transparent);white-space:nowrap}
.empty-box{padding:12px 14px;border-radius:var(--r2);border:1px dashed var(--line);background:var(--line2);font-size:12px;color:var(--mut);line-height:1.5}
.empty-box b{color:var(--ink)}
.attn{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.attn-item{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:var(--r2);background:var(--line2);border:1px solid var(--line);font-size:13px}
.dot{width:9px;height:9px;border-radius:50%;flex:none;margin-top:5px}
.dot.red{background:var(--c3);box-shadow:0 0 0 3px color-mix(in srgb,var(--c3) 20%,transparent)}
.dot.amber{background:var(--c2);box-shadow:0 0 0 3px color-mix(in srgb,var(--c2) 20%,transparent)}
.attn-item b{font-weight:650;color:var(--ink)}
.attn-item .meta-tag{margin-left:auto;font-size:11px;color:var(--mut);white-space:nowrap;padding:1px 8px;border-radius:999px;background:var(--card);border:1px solid var(--line)}
.grp{margin:24px 0 12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.grp .num{width:23px;height:23px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11.5px;font-weight:700;color:#fff;background:linear-gradient(135deg,var(--c1),var(--c4));box-shadow:var(--shadow);flex:none}
.grp h3{font-size:15.5px;margin:0;letter-spacing:-.015em;font-weight:680}
.grp .gd{font-size:12px;color:var(--mut)}
.panel{padding:16px 18px;margin-bottom:16px;position:relative;overflow:hidden;transition:transform .18s,box-shadow .18s}
.panel::before{content:"";position:absolute;top:0;left:0;right:0;height:2px;background:linear-gradient(90deg,var(--c1),var(--c4));opacity:.8}
.panel:hover{transform:translateY(-1px);box-shadow:var(--shadow2)}
.phead{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:6px;flex-wrap:wrap}
.panel h3{font-size:14px;margin:0;letter-spacing:-.015em;font-weight:650;line-height:1.35}
.panel h3::before{content:"";display:inline-block;width:7px;height:7px;border-radius:2px;background:linear-gradient(135deg,var(--c1),var(--c4));margin-right:8px;vertical-align:1px}
.hint{font-size:11.5px;color:var(--mut);margin:2px 0 12px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.good-pill{font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px;background:color-mix(in srgb,var(--c4) 13%,transparent);color:var(--c4)}
.unit-pill{font-size:10.5px;font-weight:500;padding:1px 7px;border-radius:999px;background:var(--line2);color:var(--mut)}
.panel h4{font-size:12px;margin:12px 0 6px;font-weight:600;color:var(--mut)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.three{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
.hbars{display:flex;flex-direction:column;gap:8px}
.hbrow{display:grid;grid-template-columns:150px 1fr 62px 104px;align-items:center;gap:10px;font-size:12.5px}
.hl{color:var(--ink);font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hb{background:var(--line2);border-radius:6px;height:10px;overflow:hidden}
.hb i{display:block;height:100%;border-radius:6px}
.hv{text-align:right;font-weight:650}
.hn2{font-size:11px;color:var(--mut);font-style:normal}
.note{font-size:11.5px;color:var(--mut);margin-top:8px;line-height:1.5}
.sbar{display:flex;height:26px;border-radius:8px;overflow:hidden;box-shadow:inset 0 0 0 1px var(--line)}
.sbar i{display:flex;align-items:center;justify-content:center;height:100%;font-style:normal;font-size:11px;font-weight:650;color:var(--inbar);white-space:nowrap;overflow:hidden}
.sleg{display:flex;gap:14px;font-size:12px;margin-top:9px;flex-wrap:wrap;color:var(--mut)}
.sleg b{color:var(--ink);font-weight:650}
.sleg i{display:inline-block;width:10px;height:10px;border-radius:3px;vertical-align:-1px;margin-right:5px}
.fun{display:flex;flex-direction:column;gap:10px;margin-top:8px}
.fst{display:grid;grid-template-columns:168px 1fr 104px;align-items:center;gap:10px;font-size:12.5px}
.flab{color:var(--ink);font-weight:550;white-space:nowrap}
.ftrack{background:var(--line2);border-radius:8px;height:22px;overflow:hidden;box-shadow:inset 0 0 0 1px var(--line)}
.fbar{height:100%;border-radius:7px;min-width:6px}
.fval{text-align:right;white-space:nowrap;color:var(--mut);font-size:12px}
.fval b{color:var(--ink);font-weight:700;font-size:13px}
.scope-grid{display:flex;flex-direction:column;gap:10px;margin-top:12px}
.scope-row{display:grid;grid-template-columns:92px 1fr 165px;align-items:center;gap:12px;font-size:12.5px}
.scope-row .sbar{height:20px}
.scope-row .sbar i{font-size:10.5px}
.chart{width:100%;height:auto;display:block}
svg text{fill:var(--ink)}
svg .axis{stroke:var(--line)}
svg .grid{stroke:var(--line2)}
svg .ax{font-size:10px;fill:var(--mut)}
svg .tot{font-size:10.5px;fill:var(--ink);font-weight:650}
svg .inbar{font-size:9.5px;fill:var(--inbar);font-weight:700}
svg .par{stroke:var(--mut);stroke-width:1.2;stroke-dasharray:4 3;fill-opacity:.72}
.legend{display:flex;gap:14px;flex-wrap:wrap;align-items:center;margin-top:10px;padding-top:10px;border-top:1px solid var(--line2);font-size:12px;color:var(--mut)}
.legend i{display:inline-block;width:10px;height:10px;border-radius:3px;vertical-align:-1px;margin-right:5px}
code{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--line2);padding:1px 5px;border-radius:5px;color:var(--mut)}
.snap-big{display:flex;align-items:baseline;gap:10px;margin:4px 0 8px;flex-wrap:wrap}
.snap-big .num{font-size:30px;font-weight:750;letter-spacing:-.03em;color:var(--ink)}
.snap-big .den{font-size:12.5px;color:var(--mut)}
.pill-list{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.pill-list span{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;padding:3px 8px;border-radius:6px;background:var(--line2);border:1px solid var(--line);color:var(--ink)}
.tbl-wrap{overflow-x:auto}
table.crm{width:100%;border-collapse:collapse;font-size:12px}
table.crm th{text-align:right;font-size:10.5px;text-transform:uppercase;letter-spacing:.03em;color:var(--mut);font-weight:600;padding:6px 6px;border-bottom:1px solid var(--line);white-space:nowrap}
table.crm th:first-child{text-align:left}
table.crm td{padding:7px 6px;border-bottom:1px solid var(--line2);text-align:right;color:var(--ink)}
table.crm td:first-child{text-align:left;font-weight:600;white-space:nowrap}
table.crm td.z{color:var(--mut2)}
table.crm tr.tot-row td{font-weight:700;border-top:1px solid var(--line);border-bottom:none}
.intro{display:grid;grid-template-columns:1.2fr .8fr;gap:16px;align-items:start}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:10px}
.step{background:var(--line2);border-radius:var(--r2);padding:9px 11px;font-size:12px;color:var(--mut);line-height:1.45}
.step b{display:block;color:var(--ink);font-size:12.5px;font-weight:650;margin-bottom:2px}
.step i{font-style:normal;display:inline-flex;width:18px;height:18px;border-radius:50%;background:linear-gradient(135deg,var(--c1),var(--c4));color:#fff;font-size:10px;font-weight:700;align-items:center;justify-content:center;margin-bottom:5px}
.term-list{display:flex;flex-direction:column;gap:6px;margin-top:10px}
.term-row{background:var(--line2);border-radius:var(--r2);padding:7px 11px;font-size:12.5px;line-height:1.45;color:var(--mut)}
.term-row strong{color:var(--ink);font-weight:650}
.b{display:inline-block;font-size:10.5px;font-weight:600;padding:2px 8px;border-radius:999px;margin:2px 4px 2px 0;white-space:nowrap}
html[lang="en"] .i18n-vi{display:none}
html[lang="vi"] .i18n-en{display:none}
.hdr-actions{display:flex;gap:10px;align-items:center;flex:none;align-self:center}
#regen-btn{font:inherit;font-size:12px;font-weight:600;padding:6px 14px;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--mut);cursor:pointer;white-space:nowrap;transition:color .18s,border-color .18s}
#regen-btn:hover:not(:disabled){color:var(--ink);border-color:var(--mut)}
#regen-btn:disabled{opacity:.55;cursor:progress}
.lang-sw{display:inline-flex;gap:2px;padding:3px;border-radius:999px;background:var(--line2);border:1px solid var(--line);flex:none;align-self:center}
.lang-sw button{font:inherit;font-size:11px;font-weight:600;padding:3px 11px;border:none;background:transparent;color:var(--mut);border-radius:999px;cursor:pointer;transition:color .18s;white-space:nowrap}
.lang-sw button:hover{color:var(--ink)}
.lang-sw button.on{background:var(--card);color:var(--ink);box-shadow:var(--shadow)}
.b-run{background:#ffedd5;color:#9a3412}
.b-early{background:color-mix(in srgb,var(--c2) 18%,transparent);color:var(--c2)}
.b-null{background:var(--line2);color:var(--mut);border:1px solid var(--line)}
.b-good{background:color-mix(in srgb,var(--c4) 15%,transparent);color:var(--c4)}
@media (prefers-color-scheme: dark){
  .b-run{background:#3b2a12;color:#fdba74}
  .b-null{background:#242832;color:#a3adbf}
}
@media (max-width:960px){
  .two,.three,.kpis,.intro,.steps{grid-template-columns:1fr}
  header.top .inner{flex-direction:column;align-items:flex-start}
  .meta{text-align:left}
  .thead{flex-direction:column;align-items:flex-start}
  .hbrow{grid-template-columns:120px 1fr 54px 78px}
  .fst{grid-template-columns:138px 1fr 88px}
  .scope-row{grid-template-columns:76px 1fr 130px}
}`;

export function generateDashboard({ bank = BANK, reportData = null, offline = false, now = Date.now(), outputPath = null } = {}) {
  const report = reportData ?? fetchAuditReport({ bank, offline });
  const curate = readCurateCache(bank, now);
  const views = buildMeasureViews(report, now);
  const nowDate = new Date(now);
  const runAt = `${today(nowDate)} ${clock(nowDate)}`;
  const curWeek = isoWeek(nowDate);
  const curMonth = today(nowDate).slice(0, 7);
  const weekNum = curWeek.split('-W')[1];
  const monthLabel = `${today(nowDate).slice(5, 7)}/${nowDate.getFullYear()}`;
  const skippedList = (report.skipped ?? []).join(', ');
  const skippedCount = (report.skipped ?? []).length;
  const offlineBan = offline || skippedCount > 0
    ? `<div class="ban">${t('Chế độ', 'Mode')} <code>--offline</code>${t(`: đã bỏ qua ${skippedCount} chỉ số GitHub (${skippedList}).`, `: skipped ${skippedCount} GitHub measures (${skippedList}).`)}</div>`
    : '';

  const html = `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Audit Dashboard - ${esc(today(nowDate))}</title><style>${CSS}</style></head>
<body>
${offlineBan}<header class="top"><div class="inner">
  <div><h1>${t('Audit: bank và các agent', 'Audit: the bank and its agents')} <span class="grad">${t('đang hoạt động ra sao', 'in actual operation')}</span></h1>
  <div class="chips"><span class="chip">luna-bank-framework</span><span class="chip">${t('5 tab (4 dữ liệu + 1 hướng dẫn)', '5 tabs (4 data + 1 guide)')}</span><span class="chip">${t(`Xu hướng khi đủ ${TREND_MIN_PERIODS} kỳ`, `Trends from ${TREND_MIN_PERIODS} periods`)}</span></div></div>
  <div class="meta">${t('Chụp lúc', 'Captured at')} <b>${esc(runAt)}</b><br>${t('Tuần hiện tại', 'Current week')} <b>W${esc(weekNum)}*</b> · ${t('Tháng', 'Month')} <b>${esc(monthLabel)}*</b></div>
  <div class="hdr-actions"><button type="button" id="regen-btn" title="Tạo lại dashboard từ dữ liệu mới (khoảng 1 phút, chỉ mở qua bank ui)">⟳ ${t('Tạo lại', 'Regenerate')}</button><div class="lang-sw" role="group" aria-label="Ngôn ngữ / Language"><button type="button" data-lang="vi" class="on">VI</button><button type="button" data-lang="en">EN</button></div></div>
</div></header>
<div class="tabs" id="tabs"><div class="inner">
  <div class="seg" id="seg"><span class="ind" id="ind"></span>
    <button data-t="overview">${t('Tổng quan', 'Overview')}<i class="bd" title="10 chỉ số">10</i></button>
    <button data-t="curate">Curate<i class="bd" title="13 chỉ số">13</i></button>
    <button data-t="orchestrate">Orchestrate<i class="bd" title="13 chỉ số">13</i></button>
    <button data-t="bank-memory">Bank memory<i class="bd" title="18 chỉ số">18</i></button>
    <button data-t="guide">${t('Hướng dẫn & Thuật ngữ', 'Guide & Glossary')}</button>
  </div>
</div></div>
<main>
${renderOverviewTab(views, curWeek)}
${renderCurateTab(views, curWeek, curate)}
${renderOrchestrateTab(views, curWeek)}
${renderBankMemoryTab(views, curWeek, curMonth)}
${renderGuideTab()}
</main>
<script>
const LANG_KEY = 'audit-dashboard-lang';
const langBtns = [...document.querySelectorAll('.lang-sw button')];
function setLang(l) {
  document.documentElement.lang = l;
  try { localStorage.setItem(LANG_KEY, l); } catch {}
  langBtns.forEach(b => b.classList.toggle('on', b.dataset.lang === l));
}
let savedLang = 'vi';
try { savedLang = localStorage.getItem(LANG_KEY) || 'vi'; } catch {}
setLang(savedLang === 'en' ? 'en' : 'vi');
langBtns.forEach(b => b.onclick = () => setLang(b.dataset.lang));
const regen = document.getElementById('regen-btn');
regen.onclick = async () => {
  regen.disabled = true;
  const old = regen.textContent;
  regen.textContent = '…';
  try {
    const res = await fetch('/api/dashboard/regenerate', { method: 'POST', headers: { 'x-bank': '1' } });
    if (res.ok) { location.reload(); return; }
    alert((await res.text()) || ('HTTP ' + res.status));
  } catch { alert(t('Chỉ dùng được qua bank ui (bank ui).', 'Only available through bank ui.')); }
  regen.disabled = false; regen.textContent = old;
};
const tabs = [...document.querySelectorAll('.seg button[data-t]')];
const ind = document.getElementById('ind');
function moveInd(b) { if (!b) return; ind.style.width = b.offsetWidth + 'px'; ind.style.transform = 'translateX(' + b.offsetLeft + 'px)'; }
function show(t) {
  document.querySelectorAll('section.tab').forEach(s => s.classList.toggle('on', s.id === t));
  tabs.forEach(b => b.classList.toggle('on', b.dataset.t === t));
  moveInd(tabs.find(b => b.dataset.t === t));
}
tabs.forEach(b => b.onclick = () => {
  history.replaceState(null, '', '#' + b.dataset.t);
  show(b.dataset.t);
  window.scrollTo({ top: 0, behavior: 'smooth' });
});
const validTabs = ['overview','curate','orchestrate','bank-memory','guide'];
const h = location.hash.slice(1);
show(validTabs.includes(h) ? h : 'overview');
window.addEventListener('resize', () => moveInd(document.querySelector('.seg button.on')));
const bar = document.getElementById('tabs');
window.addEventListener('scroll', () => bar.classList.toggle('scrolled', window.scrollY > 4), { passive: true });
</script>
</body></html>\n`;

  const resolvedOut = outputPath ? resolve(outputPath) : defaultOutputPath(bank, now);
  return { html: plain(html), outputPath: resolvedOut, summary: { totalMeasures: views.length, curateRuns: curate.totalRuns, skipped: report.skipped ?? [] } };
}

const decodeAttr = s => s.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');

function parseMeasureCells(html) {
  const openRe = /<div\s+([^>]*\bdata-measure-id="[^"]+"[^>]*)>/g;
  const matches = [...html.matchAll(openRe)];
  return matches.map((m, idx) => {
    const start = m.index + m[0].length;
    const end = idx + 1 < matches.length ? matches[idx + 1].index : html.length;
    const body = html.slice(start, end);
    const attrs = {};
    for (const a of m[1].matchAll(/\b(data-[a-z-]+)="([^"]*)"/g)) attrs[a[1]] = decodeAttr(a[2]);
    const shownValRaw = body.match(/<span class="v" data-shown-val>([^<]*)<\/span>/)?.[1];
    const shownVal = shownValRaw !== undefined ? decodeAttr(shownValRaw) : null;
    const shownNRaw = body.match(/<span data-shown-n>(\d+)<\/span>/)?.[1];
    const shownN = shownNRaw !== undefined ? Number(shownNRaw) : null;
    return { attrs, shownVal, shownN };
  });
}

export function verifyHtml(html, reportData, { now = Date.now() } = {}) {
  const cells = parseMeasureCells(html);
  const errors = [];
  const results = reportData?.results ?? [];
  const byKey = new Map(results.map(r => [`${r.id}|${r.period}`, r]));
  const expectedViews = new Map(buildMeasureViews(reportData ?? { results: [] }, now).map(v => [v.id, v]));
  const curDate = new Date(now);
  const curMonth = today(curDate).slice(0, 7);
  const curWeek = isoWeek(curDate);
  const windowsChecked = new Set();
  const seenIds = new Set();
  const checked = [];

  for (const cell of cells) {
    const c = cell.attrs;
    const id = c['data-measure-id'];
    if (seenIds.has(id)) errors.push(`${id}: duplicate measure in HTML`);
    seenIds.add(id);

    const expView = expectedViews.get(id);
    if (!expView) {
      errors.push(`${id}: missing from report views`);
      continue;
    }
    if (c['data-skipped'] === 'true') {
      if (!expView.skipped) errors.push(`${id}: marked skipped in HTML but present in report`);
      continue;
    }
    if (expView.skipped) {
      errors.push(`${id}: skipped in report but not marked skipped in HTML`);
      continue;
    }
    if (c['data-empty'] === 'true') {
      if (!expView.empty) errors.push(`${id}: marked empty in HTML but has rows in report`);
      if (cell.shownVal !== '-') errors.push(`${id}: empty measure displayed value mismatch (shown=${cell.shownVal}, expected=-)`);
      if (cell.shownN !== 0) errors.push(`${id}: empty measure displayed n mismatch (shown=${cell.shownN}, expected=0)`);
      continue;
    }
    if (expView.empty) {
      errors.push(`${id}: empty in report but not marked empty in HTML`);
      continue;
    }

    const rawId = c['data-raw-id'];
    const rawPeriod = c['data-raw-period'];
    const rawVal = c['data-raw-value'];
    const rawN = Number(c['data-raw-n']);
    const expected = byKey.get(`${rawId}|${rawPeriod}`);
    if (!expected) {
      errors.push(`${id}: missing report row (${rawId}, ${rawPeriod})`);
      continue;
    }
    const expVal = expected.value === null ? 'null' : String(expected.value);
    if (rawVal !== expVal) errors.push(`${id}: value mismatch (html=${rawVal}, report=${expVal})`);
    if (rawN !== expected.n) errors.push(`${id}: n mismatch (html=${rawN}, report=${expected.n})`);

    const expShownVal = plain(expView.meta.tab === 'overview' && expView.meta.section === 'kpi'
      ? fmtUnitVal(expView.display.value, expView.meta)
      : formatVal(expView.display.value, expView.meta));
    if (cell.shownVal !== expShownVal) {
      errors.push(`${id}: displayed value mismatch (shown=${cell.shownVal}, expected=${expShownVal})`);
    }
    if (cell.shownN !== expView.display.n) {
      errors.push(`${id}: displayed n mismatch (shown=${cell.shownN}, expected=${expView.display.n})`);
    }

    try {
      const series = JSON.parse(c['data-latest-series'] || '[]');
      for (const s of series) {
        const hit = byKey.get(`${s.id}|${s.period}`);
        if (!hit || hit.value !== s.value || hit.n !== s.n) {
          errors.push(`${id}: series entry mismatch for ${s.id}|${s.period}`);
        }
      }
    } catch {
      errors.push(`${id}: invalid data-latest-series JSON`);
    }

    const ended = (c['data-ended-periods'] || '').split(',').filter(Boolean);
    if (ended.some(p => p === curWeek || p === curMonth || p === 'all' || p.startsWith('days-') || p.startsWith('last-'))) {
      errors.push(`${id}: ended periods include non-ended period`);
    }

    windowsChecked.add(c['data-window-type']);
    checked.push({ id, windowType: c['data-window-type'], rawId, rawPeriod, rawVal, rawN, shownVal: cell.shownVal, shownN: cell.shownN });
  }

  for (const id of expectedViews.keys()) {
    if (!seenIds.has(id)) errors.push(`${id}: missing from HTML`);
  }

  return { ok: errors.length === 0, checked, windowsChecked: [...windowsChecked], errors };
}

function parseCliArgs(argv) {
  const opts = { offline: false, verify: false, bank: BANK, now: Date.now(), reportJson: null, outputPath: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--offline') opts.offline = true;
    else if (a === '--verify') {
      opts.verify = true;
      if (argv[i + 1] && !argv[i + 1].startsWith('--')) opts.outputPath = argv[++i];
    } else if (a === '--bank') opts.bank = argv[++i];
    else if (a === '--now') {
      const raw = argv[++i];
      opts.now = /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw);
    } else if (a === '--report-json') opts.reportJson = argv[++i];
    else if (a === '--pr-impacts-json') i++;
    else if (!a.startsWith('--') && !opts.outputPath) opts.outputPath = a;
    else throw new Error(`unknown arg: ${a}`);
  }
  return opts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const opts = parseCliArgs(process.argv.slice(2));
  const reportData = opts.reportJson ? JSON.parse(readFileSync(resolve(opts.reportJson), 'utf8')) : fetchAuditReport({ bank: opts.bank, offline: opts.offline });

  if (opts.verify) {
    const target = opts.outputPath ? resolve(opts.outputPath) : defaultOutputPath(opts.bank, opts.now);
    const html = readFileSync(target, 'utf8');
    const res = verifyHtml(html, reportData, { now: opts.now });
    if (!res.ok) {
      process.stderr.write(`verify failed:\n${res.errors.join('\n')}\n`);
      process.exit(1);
    }
    process.stdout.write(`verify ok: ${res.checked.length} measures checked (${res.windowsChecked.join(', ')}) in ${target}\n`);
    process.exit(0);
  }

  const { html, outputPath, summary } = generateDashboard({ bank: opts.bank, reportData, offline: opts.offline, now: opts.now, outputPath: opts.outputPath });
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, html);
  process.stdout.write(`${outputPath}\n${JSON.stringify(summary)}\n`);
}
