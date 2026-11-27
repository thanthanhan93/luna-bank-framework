#!/usr/bin/env node
// Audit dashboard generator: builds static HTML from `bank audit report --all --json` and curate cache, and verifies cell data against report JSON.
import { existsSync, mkdirSync, openSync, closeSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BANK, ROOT } from '../bin/infra/roots.mjs';
import { DAY_MS, cfg } from '../bin/infra/config.mjs';
import { today, clock } from '../bin/infra/time.mjs';
import { tryJson } from '../bin/infra/util.mjs';
import { mergedPrs } from '../bin/infra/gh.mjs';

const REGISTERED_TAB_COUNTS = (() => {
  const dir = join(ROOT, 'bin', 'feature', 'audit', 'measure');
  const counts = {};
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.mjs')) continue;
    const src = readFileSync(join(dir, file), 'utf8');
    const row = src.match(/\brow:\s*['"]([^'"]+)['"]/)?.[1] ?? '';
    const tab = row.split('/')[0].trim();
    if (tab) counts[tab] = (counts[tab] ?? 0) + 1;
  }
  return counts;
})();

const RUN_DIR_RE = /^\d{8}-\d{6}-/;
const PIPELINE_STEPS = ['preflight', 'extract', 'draft', 'validate', 'verify', 'write'];

const TOPICS = [
  { id: 'curate', title: 'curate', desc: 'Quy trình tự động rút rule, skill, note từ session và ghi vào bank.' },
  { id: 'orchestrate', title: 'orchestrate', desc: 'Quy trình chung làm mọi loại việc với coding agent tới khi ra PR.' },
  { id: 'bank-memory', title: 'bank-memory', desc: 'Bank là trí nhớ chung của agent: rule, skill, note, log. Guard là kiểm tra tự động giữ hành vi bạn yêu cầu.' },
];

const GOALS_META = {
  'curate / Survives': { title: 'Survives', q: 'Nội dung curate ghi vào bank có giữ được lâu dài không?' },
  'curate / Reliable': { title: 'Reliable', q: 'Pipeline curate có chạy ổn định, ít lỗi và không cần sửa tay không?' },
  'curate / Good drafts': { title: 'Good drafts', q: 'Bản nháp rule/skill có đúng ý và được bạn chấp nhận không?' },
  'orchestrate / High quality': { title: 'High quality', q: 'Kết quả đạt yêu cầu ngay lần giao đầu không?' },
  'orchestrate / No bugs from the process': { title: 'No bugs from the process', q: 'Lỗi sau merge mà quy trình lẽ ra bắt được có giảm không?' },
  'orchestrate / Time': { title: 'Time', q: 'Từ yêu cầu đến kết quả được chấp nhận mất bao lâu?' },
  'orchestrate / Lean process': { title: 'Lean process', q: 'Chỉ dẫn orchestrate nạp có nhỏ gọn không?' },
  'orchestrate / Autonomy': { title: 'Autonomy', q: 'Một run orchestrate tự đi đến đích mà bạn phải can thiệp bao nhiêu lượt?' },
  'orchestrate / Lower cost at kept quality': { title: 'Lower cost at kept quality', q: 'Chi phí mỗi kết quả có giảm mà chất lượng giữ nguyên?' },
  'bank-memory / Followed': { title: 'Followed', q: 'Hành vi bạn yêu cầu có được giữ trong mọi session không?' },
  'bank-memory / No repeated mistakes': { title: 'No repeated mistakes', q: 'Lỗi đã ghi lại có lặp lại không?' },
  'bank-memory / Not misled': { title: 'Not misled', q: 'Có kết quả sai do tin mục bank sai không?' },
  'bank-memory / Lean context': { title: 'Lean context', q: 'Bank nạp lúc đầu session có dưới mức trần không?' },
  'bank-memory / Every platform': { title: 'Every platform', q: 'Mục tiêu có đúng trên mọi platform không?' },
  'bank-memory / Read use': { title: 'Read use', q: 'Agent có thật sự tìm và đọc bank không?' },
  'bank-memory / Knowledge growth': { title: 'Knowledge growth', q: 'Bank có thêm và bỏ note đều đặn không?' },
  'bank-memory / Knowledge quality': { title: 'Knowledge quality', q: 'Note có dòng summary đúng chuẩn không?' },
};

const MEASURES_META = [
  // curate (6)
  { id: 'curate-written-invalidated-share', row: 'curate / Survives', name: 'Tỉ lệ mục curate bị hủy/sửa sai', desc: '% mục curate ghi vào bank sau đó bị invalid_at, CORRECTS hoặc xóa, theo tháng ghi.', unit: '%', scale: 100, mode: 'single' },
  { id: 'curate-failed-run-share', row: 'curate / Reliable', name: 'Tỉ lệ run curate bị fail', desc: 'Tỉ lệ run thất bại trong 30 run gần nhất, tách theo loại lỗi và bước.', unit: '%', scale: 100, mode: 'main-breakdown' },
  { id: 'curate-dropped-items-per-run', row: 'curate / Reliable', name: 'Số mục bị bỏ mỗi run', desc: 'Trung bình số dòng findings severity=dropped mỗi run trong 30 run gần nhất.', unit: 'mục/run', mode: 'single' },
  { id: 'curate-omissions-per-run', row: 'curate / Reliable', name: 'Số lỗi bỏ sót mỗi run', desc: 'Trung bình số findings class=omission mỗi run trong 30 run gần nhất.', unit: 'lỗi/run', mode: 'single' },
  { id: 'curate-fix-prs-per-month', row: 'curate / Reliable', name: 'PR sửa lỗi curate mỗi tháng', desc: 'Số PR fix chạm code curate merge trong tháng.', unit: 'PR', gh: true, mode: 'single' },
  { id: 'curate-accept-share', row: 'curate / Good drafts', name: 'Tỉ lệ chấp nhận nháp rule/skill', desc: 'Tỉ lệ bản nháp được bạn áp dụng trên tổng số nháp đã quyết định/bỏ qua.', unit: '%', scale: 100, mode: 'weighted-layers' },

  // orchestrate (8)
  { id: 'hq-no-rework-share-proxy', row: 'orchestrate / High quality', name: 'PR không phải sửa lại', desc: 'PR merge 14-44 ngày trước không bị PR fix sửa cùng file trong 14 ngày.', unit: '%', scale: 100, gh: true, mode: 'single' },
  { id: 'fix-prs-per-merged-pr', row: 'orchestrate / No bugs from the process', name: 'PR sửa lỗi trên mỗi PR merge', desc: '% PR merge có tiêu đề "fix", theo tháng.', unit: '%', scale: 100, gh: true, mode: 'single' },
  { id: 'orchestrate-handoff-to-merge-hours-median', row: 'orchestrate / Time', name: 'Giờ từ handoff đến merge', desc: 'Trung vị giờ từ handoff đến run orchestrate kết thúc bằng merge, theo tuần.', unit: 'giờ', mode: 'single' },
  { id: 'orchestrate-prompt-bytes', row: 'orchestrate / Lean process', name: 'Kích thước prompt orchestrate', desc: 'Tổng byte các file prompt pstack và agents orchestrate nạp lúc chạy báo cáo.', unit: 'byte', mode: 'single' },
  { id: 'orchestrate-owner-turns-per-run', row: 'orchestrate / Autonomy', name: 'Lượt bạn can thiệp mỗi run', desc: 'Trung bình lượt owner turn mỗi orchestrate run trong tuần.', unit: 'lượt/run', mode: 'single' },
  { id: 'orchestrate-usd-per-run', row: 'orchestrate / Lower cost at kept quality', name: 'Tiền model mỗi run', desc: 'Trung vị USD session cost của mỗi orchestrate run, theo tuần mới nhất có run.', unit: 'USD', mode: 'latest-suffix' },
  { id: 'session-cost-usd-per-week', row: 'orchestrate / Lower cost at kept quality', name: 'Tiền model mỗi tuần', desc: 'Tổng USD mọi session trong tuần, theo platform.', unit: 'USD', mode: 'sum-platforms' },
  { id: 'session-cache-hit-share', row: 'orchestrate / Lower cost at kept quality', name: 'Token đọc từ cache', desc: '% token đầu vào lấy từ cache, theo platform.', unit: '%', scale: 100, mode: 'weighted-platforms' },

  // bank-memory (13)
  { id: 'guard-block-fires-per-session', row: 'bank-memory / Followed', name: 'Guard chặn agent', desc: 'Lần guard chặn mỗi session mỗi tuần, theo guard và platform.', unit: 'lần/session', mode: 'sum-guard-platforms' },
  { id: 'guard-inject-fires-per-session', row: 'bank-memory / Followed', name: 'Guard nhắc agent', desc: 'Lần guard chèn lời nhắc mỗi session mỗi tuần, theo guard và platform.', unit: 'lần/session', mode: 'sum-guard-platforms' },
  { id: 'recorded-mistakes', row: 'bank-memory / No repeated mistakes', name: 'Số lỗi đã ghi lại', desc: 'Dòng Failures: + Lessons: trong log mỗi tháng.', unit: 'dòng', mode: 'month-total' },
  { id: 'corrects-lines-per-month', row: 'bank-memory / Not misled', name: 'Lần phát hiện mục bank sai', desc: 'Dòng CORRECTS trong log mỗi tháng.', unit: 'dòng', mode: 'month-total' },
  { id: 'session-start-chars', row: 'bank-memory / Lean context', name: 'Ký tự nạp lúc bắt đầu session', desc: 'Ký tự bank nạp đầu session theo project (hiển thị project cao nhất).', unit: 'ký tự', mode: 'max-scope' },
  { id: 'sessions-per-week', row: 'bank-memory / Every platform', name: 'Số session mỗi tuần', desc: 'Tổng session theo tuần, gộp theo platform.', unit: 'session', mode: 'sum-platforms' },
  { id: 'bank-search-calls-per-session', row: 'bank-memory / Read use', name: 'Lần gọi bank search mỗi session', desc: 'Trung bình số lần gọi bank search mỗi session trong tuần, theo platform.', unit: 'lần/session', mode: 'weighted-platforms' },
  { id: 'bank-search-zero-hit-share', row: 'bank-memory / Read use', name: 'Tỉ lệ bank search không ra kết quả', desc: '% truy vấn bank search trả về rỗng, theo platform.', unit: '%', scale: 100, mode: 'weighted-platforms' },
  { id: 'knowledge-read-count', row: 'bank-memory / Read use', name: 'Lần đọc note knowledge', desc: 'Lần session mở file trong knowledge/ mỗi tuần, theo platform.', unit: 'lần', mode: 'sum-platforms' },
  { id: 'knowledge-notes-unread-90d', row: 'bank-memory / Read use', name: 'Note không ai đọc 90 ngày', desc: 'Note còn hiệu lực không ai đọc trong 13 tuần, theo platform.', unit: 'note', mode: 'list-platforms' },
  { id: 'knowledge-notes-created-per-week', row: 'bank-memory / Knowledge growth', name: 'Note mới mỗi tuần', desc: 'Note có created: trong tuần, tổng qua các scope.', unit: 'note', mode: 'sum-scopes' },
  { id: 'knowledge-notes-invalidated-per-week', row: 'bank-memory / Knowledge growth', name: 'Note hết hiệu lực mỗi tuần', desc: 'Note có invalid_at: trong tuần, tổng qua các scope.', unit: 'note', mode: 'sum-scopes' },
  { id: 'knowledge-summary-defects-share', row: 'bank-memory / Knowledge quality', name: 'Note lỗi dòng tóm tắt', desc: '% note thiếu summary hoặc summary dài hơn 80 ký tự.', unit: '%', scale: 100, mode: 'weighted-scopes' },
];

const META_BY_ID = new Map(MEASURES_META.map(m => [m.id, m]));

const plain = s => String(s ?? '').replace(/[\u2013\u2014]/g, '-');
const esc = s => plain(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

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

function readJsonLines(file) {
  let raw = '';
  try { raw = readFileSync(file, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch {}
  }
  return out;
}

const pickFile = (dir, ...rels) => rels.map(r => join(dir, r)).find(p => existsSync(p)) ?? null;

function classifyFinding(f) {
  const msg = plain(f.message || '');
  if (/summary over 80|summary quá 80/i.test(msg)) return { key: 'summary quá 80 ký tự', sev: f.severity || 'warn' };
  if (/quote is a log line|not a witness|quote cites/i.test(msg)) return { key: 'trích dẫn không đạt', sev: f.severity || 'error' };
  if (/source is a log path|lỗi trích nguồn/i.test(msg)) return { key: 'lỗi trích nguồn', sev: f.severity || 'error' };
  if (f.class === 'omission' || /has no candidate|missing from manifest/i.test(msg)) return { key: 'bỏ sót dòng log / claim', sev: f.severity || 'error' };
  if (f.class === 'format' || /missing|not a JSON/i.test(msg)) return { key: 'lỗi định dạng / thiếu file', sev: f.severity || 'error' };
  if (f.severity === 'retry') return { key: 'retry kiểm tra lại', sev: 'retry' };
  return { key: f.class ? `lỗi ${f.class}` : 'lỗi khác', sev: f.severity || 'warn' };
}

export function readCurateCache(bank, now = Date.now()) {
  const cacheDir = join(bank, '.cache', 'curate');
  const todayStr = today(new Date(now));

  // 1. runs.jsonl: newest state per run + summed cost across attempts
  const runLedger = new Map();
  for (const row of readJsonLines(join(cacheDir, 'runs.jsonl'))) {
    if (!row?.run) continue;
    const prev = runLedger.get(row.run);
    const cost = (prev?.cost ?? 0) + (Number(row.costUsd) || 0);
    const latest = !prev || (row.at ?? 0) >= (prev.at ?? 0) ? row : prev.latest;
    runLedger.set(row.run, { latest, cost, at: latest.at ?? prev?.at ?? 0 });
  }

  const runs = [...runLedger.values()].sort((a, b) => a.at - b.at).map(({ latest, cost }) => {
    const d = new Date(latest.at || now);
    return {
      run: latest.run,
      date: today(d),
      label: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`,
      failed: latest.state === 'failed',
      step: latest.step || 'unknown',
      cls: latest.class || 'unknown',
      manual: !!latest.manual,
      costUsd: cost,
    };
  });

  const dayMap = new Map();
  for (const r of runs) {
    const g = dayMap.get(r.date) ?? { date: r.date, label: r.label, total: 0, done: 0, failed: 0, doneCost: 0, failCost: 0, isToday: r.date === todayStr };
    g.total++;
    if (r.failed) { g.failed++; g.failCost += r.costUsd; }
    else { g.done++; g.doneCost += r.costUsd; }
    dayMap.set(r.date, g);
  }
  const daily = [...dayMap.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  const totalRuns = runs.length;
  const failedRuns = runs.filter(r => r.failed);
  const totalCost = runs.reduce((s, r) => s + r.costUsd, 0);
  const failCost = failedRuns.reduce((s, r) => s + r.costUsd, 0);
  const manualRuns = runs.filter(r => r.manual).length;

  const failByClass = {};
  const failByStep = Object.fromEntries(PIPELINE_STEPS.map(s => [s, 0]));
  for (const r of failedRuns) {
    failByClass[r.cls] = (failByClass[r.cls] ?? 0) + 1;
    if (r.step in failByStep) failByStep[r.step]++;
    else failByStep[r.step] = (failByStep[r.step] ?? 0) + 1;
  }

  // 2. Run directories: roles.jsonl, claims, manifest, drafts, apply, findings
  let dirs = [];
  try { dirs = readdirSync(cacheDir).filter(d => RUN_DIR_RE.test(d)).sort(); } catch {}

  const roleAgg = new Map();
  const retryByStep = new Map();
  let roleCalls = 0, roleCost = 0, retryCalls = 0, retryCost = 0;
  let claimsRuns = 0, factClaims = 0, lessonClaims = 0, factProj = 0, factGlobal = 0, lessonProj = 0, lessonGlobal = 0;
  let noteRuns = 0, noteNew = 0, noteUpdated = 0, noteSkip = 0;
  let draftRuns = 0, draftActive = 0, draftSkip = 0, draftSkill = 0, draftRule = 0;
  let applyRuns = 0, appliedSkill = 0, appliedRule = 0, appliedNote = 0, declinedCount = 0;
  let findingsRuns = 0, findingsTotal = 0;
  const findingsSev = { warn: 0, error: 0, retry: 0, fail: 0 };
  const findingsKinds = new Map();

  for (const d of dirs) {
    const rd = join(cacheDir, d);
    for (const r of readJsonLines(join(rd, 'roles.jsonl'))) {
      if (!r?.role || r.kind === 'verify') continue;
      roleCalls++;
      const c = Number(r.costUsd) || 0;
      roleCost += c;
      const cur = roleAgg.get(r.role) ?? { role: r.role, calls: 0, cost: 0, models: new Map() };
      cur.calls++;
      cur.cost += c;
      if (r.model) cur.models.set(r.model, (cur.models.get(r.model) ?? 0) + 1);
      roleAgg.set(r.role, cur);
      if ((r.attempt ?? 1) > 1) {
        retryCalls++;
        retryCost += c;
        const step = r.step || 'khác';
        const curRetry = retryByStep.get(step) ?? { step, calls: 0, cost: 0 };
        curRetry.calls++;
        curRetry.cost += c;
        retryByStep.set(step, curRetry);
      }
    }

    const cf = pickFile(rd, 'validate/claims-fact.json', 'claims-fact.json');
    const cl = pickFile(rd, 'validate/claims-lesson.json', 'claims-lesson.json');
    if (cf || cl) claimsRuns++;
    if (cf) {
      const arr = tryJson(cf);
      if (Array.isArray(arr)) {
        factClaims += arr.length;
        for (const x of arr) if (x?.scope === 'global') factGlobal++; else factProj++;
      }
    }
    if (cl) {
      const arr = tryJson(cl);
      if (Array.isArray(arr)) {
        lessonClaims += arr.length;
        for (const x of arr) if (x?.scope === 'global') lessonGlobal++; else lessonProj++;
      }
    }

    const mf = pickFile(rd, 'write/manifest.json', 'writer/manifest.json');
    if (mf) {
      const arr = tryJson(mf);
      if (Array.isArray(arr)) {
        noteRuns++;
        for (const x of arr) {
          if (x?.status === 'new') noteNew++;
          else if (x?.status === 'updated') noteUpdated++;
          else if (x?.status === 'skip') noteSkip++;
        }
      }
    }

    const df = pickFile(rd, 'draft/drafts.json', 'drafts.json');
    if (df) {
      const parsed = tryJson(df);
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.drafts) ? parsed.drafts : null;
      if (arr) {
        draftRuns++;
        for (const x of arr) {
          if (x?.skip) { draftSkip++; continue; }
          draftActive++;
          if (String(x?.target).startsWith('skills/')) draftSkill++;
          else if (String(x?.target).startsWith('rules/')) draftRule++;
        }
      }
    }

    const af = pickFile(rd, 'apply/apply.json', 'apply.json');
    if (af) {
      const parsed = tryJson(af);
      if (Array.isArray(parsed)) {
        applyRuns++;
        for (const x of parsed) {
          if (x?.outcome !== 'applied') continue;
          if (String(x.target).startsWith('skills/')) appliedSkill++;
          else if (String(x.target).startsWith('rules/')) appliedRule++;
          else appliedNote++;
        }
      } else if (parsed && typeof parsed === 'object') {
        applyRuns++;
        for (const x of parsed.applied ?? []) {
          if (x?.kind === 'skill' || String(x?.target).startsWith('skills/')) appliedSkill++;
          else if (x?.kind === 'rule' || String(x?.target).startsWith('rules/')) appliedRule++;
          else appliedNote++;
        }
        for (const x of parsed.declined ?? []) {
          declinedCount++;
        }
      }
    }

    const fp = join(rd, 'findings.jsonl');
    if (existsSync(fp)) {
      const lines = readJsonLines(fp);
      if (lines.length) {
        findingsRuns++;
        findingsTotal += lines.length;
        for (const f of lines) {
          const s = f.severity || 'warn';
          findingsSev[s] = (findingsSev[s] ?? 0) + 1;
          const { key, sev } = classifyFinding(f);
          const cur = findingsKinds.get(key) ?? { key, count: 0, sev };
          cur.count++;
          findingsKinds.set(key, cur);
        }
      }
    }
  }

  const roles = ['writer', 'drafter', 'extractor'].map(name => {
    const r = roleAgg.get(name) ?? { role: name, calls: 0, cost: 0, models: new Map() };
    const topModel = [...r.models.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    return { role: name, model: topModel, calls: r.calls, cost: r.cost };
  });

  const dateRange = daily.length
    ? `${daily[0].label}${daily.length > 1 ? `-${daily[daily.length - 1].label}` : ''}`
    : 'không có dữ liệu';

  return {
    totalRuns,
    failedCount: failedRuns.length,
    totalCost,
    failCost,
    manualRuns,
    noStarterRuns: totalRuns - manualRuns,
    daily,
    dateRange,
    failByClass,
    failByStep,
    roles,
    roleCalls,
    roleCost,
    retryCalls,
    retryCost,
    retryByStep,
    claimsRuns,
    factClaims,
    lessonClaims,
    factProj,
    factGlobal,
    lessonProj,
    lessonGlobal,
    noteRuns,
    noteNew,
    noteUpdated,
    noteSkip,
    draftRuns,
    draftActive,
    draftSkip,
    draftSkill,
    draftRule,
    applyRuns,
    appliedSkill,
    appliedRule,
    appliedNote,
    declinedCount,
    findingsRuns,
    findingsTotal,
    findingsSev,
    findingsKinds: [...findingsKinds.values()].sort((a, b) => b.count - a.count),
  };
}

export function fetchAuditReport({ bank = BANK, offline = false } = {}) {
  const tmp = join(tmpdir(), `audit-report-${process.pid}-${Date.now()}.json`);
  const cli = join(ROOT, 'bin', 'bank.mjs');
  const args = [cli, 'audit', 'report', '--all', ...(offline ? ['--offline'] : []), '--json'];
  const fd = openSync(tmp, 'w');
  let res;
  try {
    res = spawnSync(process.execPath, args, {
      cwd: ROOT,
      env: { ...process.env, MEMORY_BANK: bank },
      stdio: ['ignore', fd, 'pipe'],
      encoding: 'utf8',
    });
  } finally {
    closeSync(fd);
  }
  let raw = '';
  try { raw = readFileSync(tmp, 'utf8'); } finally { try { unlinkSync(tmp); } catch {} }
  if (res.status !== 0) throw new Error(`bank audit report exited ${res.status}: ${res.stderr}`);
  return JSON.parse(raw);
}

export function pickImpactPrs(cwd = ROOT, count = cfg('audit.dashboard_pr_count')) {
  const all = mergedPrs(cwd, ['number', 'state', 'mergedAt']);
  if (!Array.isArray(all)) return [];
  return all
    .filter(p => p?.state === 'MERGED' && Number.isInteger(p.number))
    .sort((a, b) => String(b.mergedAt ?? '').localeCompare(String(a.mergedAt ?? '')) || b.number - a.number)
    .slice(0, count)
    .map(p => p.number);
}

export function fetchPrImpacts({ bank = BANK, prs = pickImpactPrs() } = {}) {
  const cli = join(ROOT, 'bin', 'bank.mjs');
  return prs.map(n => {
    const res = spawnSync(process.execPath, [cli, 'audit', 'report', '--pr', String(n), '--json'], {
      cwd: ROOT,
      env: { ...process.env, MEMORY_BANK: bank },
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    });
    if (res.status !== 0) return { prNumber: n, error: `bank audit report --pr ${n} exited ${res.status}: ${(res.stderr || '').trim()}` };
    try { return JSON.parse(res.stdout); }
    catch (e) { return { prNumber: n, error: `unparsable report --pr ${n} output: ${e.message}` }; }
  });
}

const baseIdOf = id => {
  for (const m of MEASURES_META) if (id === m.id || id.startsWith(`${m.id}.`)) return m.id;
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

function summarizePeriodValue(meta, rows, period) {
  const mode = meta?.mode ?? 'single';
  const valid = rows.filter(r => r.value !== null && Number.isFinite(r.value));
  const totalN = rows.reduce((s, r) => s + (r.n ?? 0), 0);

  if (mode === 'latest-suffix') {
    const r = [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true })).at(-1);
    const suffix = r ? r.id.slice(meta.id.length + 1) : '';
    return { value: r?.value ?? null, n: r?.n ?? 0, note: suffix ? `Tuần ${suffix}` : '' };
  }
  if (mode === 'single') {
    const r = rows[0];
    return { value: r?.value ?? null, n: r?.n ?? 0, note: '' };
  }
  if (mode === 'main-breakdown') {
    const main = rows.find(r => r.id === meta.id) ?? rows[0];
    const classes = rows.filter(r => r.id.includes('.class.')).map(r => `${r.id.split('.class.')[1]} ${Math.round(r.value * 100)}%`);
    return { value: main?.value ?? null, n: main?.n ?? 0, note: classes.length ? `Theo loại: ${classes.join(' · ')}` : '' };
  }
  if (mode === 'month-total') {
    const main = rows.find(r => r.id === `${meta.id}.${period}`) ?? rows[0];
    const parts = rows.filter(r => r.id !== main?.id).map(r => `${r.id.split('.').pop()} ${r.value ?? '-'}`);
    return { value: main?.value ?? null, n: main?.n ?? 0, note: parts.length ? parts.join(' · ') : '' };
  }
  if (mode === 'sum-platforms' || mode === 'sum-scopes') {
    if (!valid.length) return { value: null, n: totalN, note: '' };
    const sum = valid.reduce((s, r) => s + r.value, 0);
    const parts = mode === 'sum-platforms'
      ? rows.map(r => `${r.id.slice(meta.id.length + 1)}: ${r.value === null ? '-' : formatVal(r.value, meta)} (n=${r.n})`)
      : [...valid].sort((a, b) => b.value - a.value).filter(r => r.value > 0).slice(0, 3).map(r => `${r.id.slice(meta.id.length + 1)} ${r.value}`);
    return { value: sum, n: totalN, note: parts.join(' · ') };
  }
  if (mode === 'weighted-platforms' || mode === 'weighted-scopes' || mode === 'weighted-layers') {
    const w = valid.filter(r => r.n > 0);
    const wSum = w.reduce((s, r) => s + r.n, 0);
    const value = wSum ? w.reduce((s, r) => s + r.value * r.n, 0) / wSum : (valid.length ? valid[0].value : null);
    const parts = mode === 'weighted-scopes'
      ? [...valid].sort((a, b) => b.value - a.value).filter(r => r.value > 0).slice(0, 3).map(r => `${r.id.slice(meta.id.length + 1)} ${formatVal(r.value, meta)}${meta.unit}`)
      : rows.map(r => `${r.id.slice(meta.id.length + 1)}: ${r.value === null ? '-' : `${formatVal(r.value, meta)}${meta.unit}`} (n=${r.n})`);
    return { value, n: totalN, note: parts.join(' · ') };
  }
  if (mode === 'max-scope') {
    if (!valid.length) return { value: null, n: rows.length, note: '' };
    const top = [...valid].sort((a, b) => b.value - a.value)[0];
    const scope = top.id.slice(meta.id.length + 1);
    return { value: top.value, n: rows.length, note: `Cao nhất: ${scope} (${formatVal(top.value, meta)} ${meta.unit}, ${rows.length} scope)` };
  }
  if (mode === 'list-platforms') {
    const r = pickCanonicalRow(meta.id, rows, period);
    const parts = rows.map(x => `${x.id.slice(meta.id.length + 1)}: ${x.value ?? '-'} (n=${x.n})`);
    return { value: r?.value ?? null, n: r?.n ?? 0, note: parts.join(' · ') };
  }
  if (mode === 'sum-guard-platforms') {
    if (!valid.length) return { value: null, n: 0, note: '' };
    const byPf = new Map();
    for (const r of valid) {
      const segs = r.id.slice(meta.id.length + 1).split('.');
      const pf = segs.pop();
      const g = segs.join('.');
      const cur = byPf.get(pf) ?? { sum: 0, n: r.n, topG: g, topV: r.value };
      cur.sum += r.value;
      if (r.value > cur.topV) { cur.topG = g; cur.topV = r.value; }
      byPf.set(pf, cur);
    }
    const vals = [...byPf.values()];
    const maxSum = Math.max(...vals.map(v => v.sum));
    const maxN = vals.reduce((s, v) => s + v.n, 0);
    const parts = [...byPf.entries()].map(([pf, v]) => `${pf}: ${v.sum.toFixed(2)} (n=${v.n})`);
    return { value: maxSum, n: maxN, note: parts.join(' · ') };
  }
  const r = rows[0];
  return { value: r?.value ?? null, n: r?.n ?? 0, note: '' };
}

function formatVal(v, meta) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '-';
  const scaled = meta?.scale ? v * meta.scale : v;
  if (meta?.unit === '%') return scaled.toFixed(1);
  if (meta?.unit === 'USD') return scaled >= 100 ? Math.round(scaled).toLocaleString('en-US') : scaled.toFixed(2);
  if (meta?.unit === 'ký tự' || meta?.unit === 'byte') {
    return scaled >= 10000 ? `${(scaled / 1000).toFixed(1)}k` : Math.round(scaled).toLocaleString('en-US');
  }
  if (Number.isInteger(scaled)) return scaled.toLocaleString('en-US');
  return Math.abs(scaled) >= 10 ? scaled.toFixed(1) : scaled.toFixed(2);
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

  const knownIds = MEASURES_META.map(m => m.id);
  for (const base of byBase.keys()) if (!META_BY_ID.has(base)) knownIds.push(base);

  return knownIds.map(baseId => {
    const rawRows = byBase.get(baseId) ?? [];
    const meta = META_BY_ID.get(baseId) ?? {
      id: baseId, row: rawRows[0]?.row ?? 'other / Other', name: baseId, desc: '', unit: rawRows[0]?.unit ?? '', mode: 'single',
    };
    const isSkipped = skippedSet.has(baseId) && rawRows.length === 0;
    if (isSkipped || rawRows.length === 0) {
      return {
        id: baseId, meta, row: meta.row, skipped: true, windowType: 'none', latestPeriod: '-',
        canonical: null, latestRows: [], endedSeries: [], isPartial: false, marks: ['null', ...(meta.gh ? ['gh'] : [])],
        display: { value: null, n: 0, note: meta.gh ? 'Bỏ qua khi chạy --offline.' : 'Chưa có dữ liệu trong báo cáo.' }, runAt,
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
    const latestPeriod = periods[periods.length - 1];
    const latestRows = periodMap.get(latestPeriod);
    const isRolling = latestPeriod.startsWith('last-');
    const isRunning = latestPeriod === curWeek || latestPeriod === curMonth || isRolling;
    const isCurrent = latestRows.some(r => r.current);

    const endedPeriods = periods.filter(p => {
      if (p === curWeek || p === curMonth) return false;
      if (p === 'all' || p.startsWith('days-') || p.startsWith('last-')) return false;
      return true;
    });
    const endedSeries = endedPeriods.map(p => ({
      period: p,
      ...summarizePeriodValue(meta, periodMap.get(p), p),
    }));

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
      id: baseId,
      meta,
      row: meta.row || rawRows[0]?.row || 'other / Other',
      skipped: false,
      windowType,
      latestPeriod,
      isRunning,
      isCurrent,
      isPartial: isRunning || isCurrent,
      canonical,
      latestRows,
      endedPeriods,
      endedSeries,
      missing,
      marks,
      display,
      runAt,
    };
  });
}

function renderSparkSvg(series, meta) {
  const pts = series.filter(s => s.value !== null && Number.isFinite(s.value));
  if (pts.length < 2) {
    if (pts.length === 1) return `<div class="trend-txt">1 kỳ đã kết thúc: <b>${esc(pts[0].period)}</b> (${esc(formatVal(pts[0].value, meta))} ${esc(meta.unit)})</div>`;
    return '<div class="trend-txt">Chưa có kỳ đã kết thúc</div>';
  }
  const W = 148, H = 32, PAD = 4;
  const vals = pts.map(p => p.value);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || 1;
  const coords = pts.map((p, i) => {
    const x = PAD + (i * (W - 2 * PAD)) / (pts.length - 1);
    const y = H - PAD - ((p.value - min) / span) * (H - 2 * PAD);
    return [x, y, p];
  });
  const poly = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const dots = coords.map(([x, y, p], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i === coords.length - 1 ? 2.6 : 1.8}" fill="var(--c1)"><title>${esc(p.period)}: ${esc(formatVal(p.value, meta))} ${esc(meta.unit)}</title></circle>`).join('');
  const first = pts[0], last = pts[pts.length - 1];
  return `<svg class="spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="Xu hướng kỳ đã kết thúc"><polyline fill="none" stroke="var(--c1)" stroke-width="1.6" points="${poly}"/>${dots}</svg><div class="trend-txt">${esc(first.period)} → ${esc(last.period)}: ${esc(formatVal(first.value, meta))} → ${esc(formatVal(last.value, meta))}</div>`;
}

function renderBadges(m) {
  const out = [];
  if (m.isRunning) {
    const label = m.windowType === 'week'
      ? `tuần ${m.latestPeriod.split('-W')[1]} chưa hết`
      : m.windowType === 'month'
        ? `tháng ${m.latestPeriod.slice(5)} chưa hết`
        : `${m.latestPeriod} · kỳ chưa hết`;
    out.push(`<span class="b b-run" title="period not ended - kỳ chưa kết thúc, số còn đổi">${esc(label)}</span>`);
  }
  if (m.isCurrent) {
    out.push(`<span class="b b-today" title="today - đo lúc chạy báo cáo (${esc(m.runAt)})">đo lúc này · ${esc(m.runAt.slice(11))}</span>`);
  }
  if (m.display.value === null) {
    out.push(`<span class="b b-null" title="Chưa đủ dữ liệu để tính">chưa có số</span>`);
  }
  for (const tag of m.missing ?? []) {
    out.push(`<span class="b b-miss" title="Số vẫn tính được nhưng thiếu dữ liệu: ${esc(tag)}">thiếu: ${esc(tag)}</span>`);
  }
  if (m.meta.gh) {
    out.push(`<span class="b b-gh" title="Lấy từ GitHub">${m.skipped ? 'lấy từ GitHub (bỏ qua --offline)' : 'lấy từ GitHub'}</span>`);
  }
  return out.join('');
}

function renderMeasureCell(m) {
  const cls = m.isPartial ? 'm2 is-partial' : 'm2';
  const rawSeries = m.latestRows.map(r => ({ id: r.id, period: r.period, value: r.value, n: r.n }));
  const attrs = [
    `class="${cls}"`,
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
  ].join(' ');

  const valStr = m.skipped ? '-' : formatVal(m.display.value, m.meta);
  const unitStr = m.display.value === null || m.skipped ? '' : `<span class="u">${esc(m.meta.unit)}</span>`;
  const subNote = m.display.note ? `<div class="note">${esc(m.display.note)}</div>` : '';
  const periodLabel = m.latestPeriod && m.latestPeriod !== 'all' && !m.latestPeriod.startsWith('days-') ? ` · kỳ ${esc(m.latestPeriod)}` : '';
  const partialHint = m.isPartial ? `<div class="note">Giá trị tạm (${m.isRunning ? 'kỳ chưa hết' : 'đo lúc ' + esc(m.runAt)})</div>` : '';

  return `<div ${attrs}>
    <div><b>${esc(m.meta.name)}</b> <code>${esc(m.id)}</code><div class="note">${esc(m.meta.desc)}</div>${subNote}</div>
    <div class="m2t">${renderSparkSvg(m.endedSeries ?? [], m.meta)}</div>
    <div class="m2v"><span class="v">${esc(valStr)}</span> ${unitStr}<div class="note">n=${m.display.n}${periodLabel}</div>${partialHint}</div>
    <div class="m2b">${renderBadges(m)}</div>
  </div>`;
}

function renderGoalCards(measures) {
  const byGoal = new Map();
  for (const m of measures) {
    if (!byGoal.has(m.row)) byGoal.set(m.row, []);
    byGoal.get(m.row).push(m);
  }
  return [...byGoal.entries()].map(([row, ms]) => {
    const gm = GOALS_META[row] ?? { title: row.split(' / ')[1] ?? row, q: '' };
    return `<div class="goal"><div class="gh"><h3>${esc(gm.title)}</h3><div class="q">${esc(gm.q)}</div></div>${ms.map(renderMeasureCell).join('')}</div>`;
  }).join('');
}

function renderDailyRateSvg(daily) {
  const W = 560, H = 156, BASE = 130, TOP = 12;
  if (!daily.length) return '<div class="note">Chưa có dữ liệu run trong runs.jsonl.</div>';
  const step = (W - 36) / daily.length;
  const bw = Math.min(44, Math.max(4, Math.floor(step * 0.56)));
  const bars = daily.map((d, i) => {
    const x = 28 + i * step + (step - bw) / 2;
    const cx = x + bw / 2;
    const rate = d.total ? d.done / d.total : 0;
    const pct = Math.round(rate * 100);
    const bh = d.done === 0 ? 2 : Math.max(4, rate * (BASE - TOP));
    const y = BASE - bh;
    const cls = d.isToday ? ' class="par"' : '';
    return `<rect${cls} x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw}" height="${bh.toFixed(1)}" rx="4" fill="var(--c4)"/><text class="tot" x="${cx.toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle">${pct}%</text><text class="ax" x="${cx.toFixed(1)}" y="145" text-anchor="middle">${esc(d.label)}</text><text class="ax" x="${cx.toFixed(1)}" y="156" text-anchor="middle">n=${d.total}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><line class="axis" x1="0" y1="${BASE}" x2="${W}" y2="${BASE}"/><line class="grid" x1="0" y1="65" x2="${W}" y2="65"/><text class="ax" x="2" y="10">100%</text><text class="ax" x="2" y="63">50%</text>${bars}</svg>`;
}

function renderDailyCostSvg(daily) {
  const W = 560, H = 156, BASE = 130, TOP = 14;
  if (!daily.length) return '<div class="note">Chưa có dữ liệu chi phí theo ngày.</div>';
  const maxCost = Math.max(0.01, ...daily.map(d => d.doneCost + d.failCost));
  const step = (W - 36) / daily.length;
  const bw = Math.min(44, Math.max(4, Math.floor(step * 0.56)));
  const bars = daily.map((d, i) => {
    const x = 18 + i * step + (step - bw) / 2;
    const cx = x + bw / 2;
    const tot = d.doneCost + d.failCost;
    const hDone = (d.doneCost / maxCost) * (BASE - TOP);
    const hFail = (d.failCost / maxCost) * (BASE - TOP);
    const cls = d.isToday ? ' class="par"' : '';
    const rDone = hDone > 0.2 ? `<rect${cls} x="${x.toFixed(1)}" y="${(BASE - hDone).toFixed(1)}" width="${bw}" height="${hDone.toFixed(1)}" rx="4" fill="var(--c4)"/>` : '';
    const rFail = hFail > 0.2 ? `<rect${cls} x="${x.toFixed(1)}" y="${(BASE - hDone - hFail).toFixed(1)}" width="${bw}" height="${hFail.toFixed(1)}" rx="4" fill="var(--c3)"/>` : '';
    const topY = BASE - hDone - hFail - 6;
    return `${rDone}${rFail}<text class="tot" x="${cx.toFixed(1)}" y="${topY.toFixed(1)}" text-anchor="middle">$${tot.toFixed(2)}</text><text class="ax" x="${cx.toFixed(1)}" y="145" text-anchor="middle">${esc(d.label)}</text><text class="ax" x="${cx.toFixed(1)}" y="156" text-anchor="middle">n=${d.total}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><line class="axis" x1="0" y1="${BASE}" x2="${W}" y2="${BASE}"/><line class="grid" x1="0" y1="12" x2="${W}" y2="12"/><text class="ax" x="${W}" y="10" text-anchor="end">$${maxCost.toFixed(2)}</text>${bars}</svg>`;
}

function renderRoleDonutSvg(roles, totalCost) {
  const colors = ['var(--c1)', 'var(--c1b)', 'var(--c1c)'];
  const R = 58, C = 2 * Math.PI * R;
  let offset = 0;
  const segs = roles.map((r, i) => {
    const frac = totalCost > 0 ? r.cost / totalCost : 0;
    const len = frac * C;
    const el = `<circle cx="76" cy="76" r="${R}" fill="none" stroke="${colors[i]}" stroke-width="28" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"/>`;
    offset += len;
    return el;
  }).join('');
  const svg = `<svg class="donut-svg" width="152" height="152" viewBox="0 0 152 152" style="transform:rotate(-90deg)"><circle cx="76" cy="76" r="${R}" fill="none" stroke="var(--line2)" stroke-width="28"/>${segs}</svg>`;
  const leg = roles.map((r, i) => `<span><i style="background:${colors[i]}"></i>${esc(r.role)}${r.model ? ` · ${esc(r.model)}` : ''} <b>$${r.cost.toFixed(2)}</b> <em>${r.calls} lần gọi</em></span>`).join('');
  return `<div class="dnw"><div class="donut">${svg}<div class="dh"><b>$${totalCost.toFixed(2)}</b><span>tổng role call</span></div></div><div class="dleg">${leg}</div></div>`;
}

function renderCurateTab(c, curateMeasures) {
  const failPct = c.totalRuns ? Math.round((c.failedCount / c.totalRuns) * 100) : 0;
  const failCostPct = c.totalCost > 0 ? Math.round((c.failCost / c.totalCost) * 100) : 0;

  const chartDays = c.daily;
  const chartRuns = chartDays.reduce((s, d) => s + d.total, 0);
  const chartRange = chartDays.length
    ? `${chartDays[0].label}${chartDays.length > 1 ? `-${chartDays[chartDays.length - 1].label}` : ''}`
    : 'không có dữ liệu';
  const endedDaily = chartDays.filter(d => !d.isToday);
  const endedRates = endedDaily.map(d => `${d.total ? Math.round((d.done / d.total) * 100) : 0}%`).join(' → ');
  const endedFailCosts = endedDaily.map(d => `$${d.failCost.toFixed(2)}`).join(' → ');
  const todayDay = chartDays.find(d => d.isToday);
  const todayRateNote = todayDay ? ` Hôm nay mới ${todayDay.total} run nên chưa tính vào xu hướng.` : '';

  const classColors = { timeout: 'var(--c3)', content: 'var(--c2)', infra: 'var(--c1)', unknown: 'var(--mut2)' };
  const classEntries = Object.entries(c.failByClass).sort((a, b) => b[1] - a[1]);
  const sbar = c.failedCount
    ? classEntries.map(([k, v]) => `<i style="width:${(v / c.failedCount) * 100}%;background:${classColors[k] ?? 'var(--mut2)'}" title="${esc(k)}: ${v}"></i>`).join('')
    : '<i style="width:100%;background:var(--c4)" title="Không có run fail"></i>';
  const sleg = c.failedCount
    ? classEntries.map(([k, v]) => `<span><i style="background:${classColors[k] ?? 'var(--mut2)'}"></i>${esc(k)} <b>${v}</b> · ${Math.round((v / c.failedCount) * 100)}%</span>`).join('')
    : '<span>Không có run fail trong runs.jsonl.</span>';

  const pipeHtml = PIPELINE_STEPS.map((st, idx) => {
    const fCount = c.failByStep[st] ?? 0;
    const rt = c.retryByStep.get(st);
    const cls = ['pn', fCount > 0 ? 'bad' : '', rt ? 'wr' : ''].filter(Boolean).join(' ');
    const arrow = idx < PIPELINE_STEPS.length - 1 ? '<span class="arr">→</span>' : '';
    const fv = fCount > 0 ? `<b class="f">${fCount} fail</b>` : '<span class="ok2">0 fail</span>';
    const rv = rt ? `<span class="rt">${rt.calls} retry · $${rt.cost.toFixed(2)}</span>` : '';
    return `<div class="${cls}"><div class="pt">${st}</div><div class="pv">${fv}${rv}</div>${arrow}</div>`;
  }).join('');

  const retrySteps = [...c.retryByStep.values()].sort((a, b) => b.cost - a.cost);
  const maxRetryCost = Math.max(0.01, ...retrySteps.map(s => s.cost));
  const retryColors = ['var(--c1)', 'var(--c1b)', 'var(--c1c)', 'var(--mut2)'];
  const retryBars = retrySteps.length
    ? retrySteps.map((s, i) => `<div class="hbrow"><span class="hl">${esc(s.step)}</span><span class="hb"><i style="width:${(s.cost / maxRetryCost) * 100}%;background:${retryColors[i] ?? 'var(--mut2)'}"></i></span><b class="hv">$${s.cost.toFixed(2)}</b><em class="hn2">${s.calls} lần</em></div>`).join('')
    : '<div class="note">Chưa ghi nhận retry.</div>';
  const retryPct = c.roleCost > 0 ? Math.round((c.retryCost / c.roleCost) * 100) : 0;

  const noteWritten = c.noteNew + c.noteUpdated;
  const noteRatio = c.factClaims ? Math.min(100, (noteWritten / c.factClaims) * 100) : 0;
  const draftMax = Math.max(1, c.lessonClaims, c.draftActive, c.appliedSkill + c.appliedRule);
  const acceptTotal = c.appliedSkill + c.appliedRule;
  const maxSplit = Math.max(1, c.appliedSkill, c.appliedRule);
  const totalProj = c.factProj + c.lessonProj;
  const totalGlobal = c.factGlobal + c.lessonGlobal;
  const scopeMax = Math.max(1, totalProj, totalGlobal);
  const scopeProjPct = totalProj + totalGlobal ? Math.round((totalProj / (totalProj + totalGlobal)) * 100) : 0;

  const maxFinding = Math.max(1, ...c.findingsKinds.map(k => k.count));
  const findingBars = c.findingsKinds.length
    ? c.findingsKinds.slice(0, 8).map(k => {
        const bg = k.sev === 'error' || k.sev === 'fail' ? 'var(--c3)' : k.sev === 'retry' ? 'var(--c2)' : 'var(--c1)';
        return `<div class="hbrow"><span class="hl">${esc(k.key)}</span><span class="hb"><i style="width:${(k.count / maxFinding) * 100}%;background:${bg}"></i></span><b class="hv">${k.count}</b><em class="hn2">${esc(k.sev)}</em></div>`;
      }).join('')
    : '<div class="note">Chưa có dòng findings.</div>';

  return `<section class="tab" id="curate">
    <div class="thead">
      <div><h2 class="tt">curate</h2><p class="tq">Quy trình tự động rút rule, skill, note từ session và ghi vào bank.</p></div>
      <div class="tm"><span class="chip">${c.totalRuns} run · ${esc(c.dateRange)}</span><span class="chip">đọc từ cache curate</span><span class="chip">${curateMeasures.length} measure từ report</span></div>
    </div>

    <div class="kpis">
      <div class="kpi kw"><div class="kt">Run fail</div><div class="kv">${c.failedCount}/${c.totalRuns}</div><div class="ks">${failPct}% trong ${c.daily.length} ngày</div></div>
      <div class="kpi kw"><div class="kt">Tiền đốt vào run fail</div><div class="kv">$${c.failCost.toFixed(2)}</div><div class="ks">${failCostPct}% của $${c.totalCost.toFixed(2)} (${c.totalRuns} run)</div></div>
      <div class="kpi"><div class="kt">Bạn khởi động tay</div><div class="kv">${c.manualRuns}/${c.totalRuns}</div><div class="ks">${c.noStarterRuns} run còn lại không ghi ai khởi động</div></div>
    </div>

    <div class="grp"><span class="num">1</span><h3>Run và độ ổn định</h3><span class="gd">curate có chạy đều, tự chạy và ít lỗi không</span></div>
    <div class="two">
      <div class="panel"><h3><span class="bs">tổng ${chartRuns} run · ${esc(chartRange)}</span>Tỉ lệ run xong theo ngày</h3>
        ${renderDailyRateSvg(chartDays)}
        <div class="legend"><span><i style="background:var(--c4)"></i> run xong / tổng run ngày đó</span><span><i class="parl"></i> hôm nay, kỳ chưa hết</span></div>
        <p class="pd">${endedDaily.length} ngày đã kết thúc: <b>${esc(endedRates || '-')}</b>.${todayRateNote}</p>
        <div class="note">Số dưới mỗi cột là n (số run ngày đó). ${c.noStarterRuns}/${c.totalRuns} run không ghi ai khởi động nên không tách được hook vs chạy tay.</div>
      </div>
      <div class="panel"><h3><span class="bs">tổng ${c.failedCount} run fail</span>Fail theo loại lỗi</h3>
        <div class="sbar">${sbar}</div>
        <div class="sleg">${sleg}</div>
        <div class="note">Phân loại theo trường class trong runs.jsonl.</div>
      </div>
    </div>

    <div class="panel"><h3><span class="bs">tổng ${chartRuns} run · ${esc(chartRange)}</span>Tiền theo ngày: tiền đốt vào run fail có giảm không</h3>
      ${renderDailyCostSvg(chartDays)}
      <div class="legend"><span><i style="background:var(--c4)"></i> tiền vào run xong</span><span><i style="background:var(--c3)"></i> tiền đốt vào run fail</span><span><i class="parl"></i> hôm nay, kỳ chưa hết</span></div>
      <p class="pd">Tiền đốt vào run fail, ${endedDaily.length} ngày đã kết thúc: <b>${esc(endedFailCosts || '-')}</b>.</p>
      <div class="note">Số dưới mỗi cột là n (số run ngày đó). Cột viền đứt = hôm nay, kỳ chưa hết; chỉ đọc xu hướng từ các ngày đã kết thúc.</div>
    </div>

    <div class="panel"><h3><span class="bs">tổng ${c.totalRuns} run</span>6 bước của run: fail và retry rơi ở đâu</h3>
      <div class="pipe">${pipeHtml}</div>
      <div class="note">Số đỏ là run fail tại bước đó, nhãn cam là bước có retry từ roles.jsonl.</div>
    </div>

    <div class="grp"><span class="num">2</span><h3>Chi phí</h3><span class="gd">tiền đi đâu, cả khi run không ra kết quả</span></div>
    <div class="two">
      <div class="panel"><h3><span class="bs">roles.jsonl · tổng ${c.roleCalls} lần gọi</span>Chi phí theo 3 vai trò</h3>
        ${renderRoleDonutSvg(c.roles, c.roleCost)}
        <div class="note">Tính trực tiếp trên mọi roles.jsonl còn trong cache curate.</div>
      </div>
      <div class="panel"><h3><span class="bs">tổng ${c.roleCalls} lần gọi role</span>Retry: chạy lại tốn bao nhiêu</h3>
        <p class="pd"><b>${c.retryCalls}/${c.roleCalls}</b> lần gọi role là chạy lại, tốn <b>$${c.retryCost.toFixed(2)}</b> (${retryPct}% chi phí role).</p>
        <h4>Tốn ở bước nào</h4>
        <div class="hbars">${retryBars}</div>
      </div>
    </div>

    <div class="grp"><span class="num">3</span><h3>Luồng nội dung</h3><span class="gd">claim đi vào bank theo 3 loại: knowledge, rule, skill</span></div>
    <div class="two">
      <div class="panel"><h3><span class="bs">claim ${c.claimsRuns} run · note ${c.noteRuns} run</span>Luồng knowledge (note)</h3>
        <div class="fun">
          <div class="fst"><div class="fw" style="width:100%;background:var(--c1c);color:var(--ink)"><span>claim rút ra: <b>${c.factClaims}</b></span></div></div>
          <div class="fst"><div class="fw" style="width:${Math.max(12, noteRatio).toFixed(1)}%;background:var(--c1)"><span>note ghi vào bank: <b>${noteWritten}</b></span></div></div>
        </div>
        <div class="note">Note ghi tự động (${c.noteNew} mới, ${c.noteUpdated} cập nhật, ${c.noteSkip} bỏ qua).</div>
      </div>
      <div class="panel"><h3><span class="bs">claim ${c.claimsRuns} run · nháp ${c.draftRuns} run · nhận ${c.applyRuns} run</span>Luồng rule / skill</h3>
        <div class="fun">
          <div class="fst"><div class="fw" style="width:${Math.max(12, (c.lessonClaims / draftMax) * 100).toFixed(1)}%;background:var(--c2b);color:var(--ink)"><span>claim rút ra: <b>${c.lessonClaims}</b></span></div></div>
          <div class="fst"><div class="fw" style="width:${Math.max(12, (c.draftActive / draftMax) * 100).toFixed(1)}%;background:var(--c2)"><span>bản nháp: <b>${c.draftActive}</b></span></div></div>
          <div class="fst"><div class="fw" style="width:${Math.max(12, (acceptTotal / draftMax) * 100).toFixed(1)}%;background:var(--c4)"><span>bạn chấp nhận: <b>${acceptTotal}</b></span></div></div>
        </div>
        <h4>Tách theo loại</h4>
        <div class="hbars">
          <div class="hbrow"><span class="hl">skill</span><span class="hb"><i style="width:${(c.appliedSkill / maxSplit) * 100}%;background:var(--c1)"></i></span><b class="hv">${c.appliedSkill}</b><em class="hn2">từ ${c.draftSkill} nháp</em></div>
          <div class="hbrow"><span class="hl">rule</span><span class="hb"><i style="width:${(c.appliedRule / maxSplit) * 100}%;background:var(--c2)"></i></span><b class="hv">${c.appliedRule}</b><em class="hn2">từ ${c.draftRule} nháp</em></div>
        </div>
        <div class="note">Từ chối: ${c.declinedCount} · Draft bỏ qua (skip): ${c.draftSkip}.</div>
      </div>
    </div>

    <div class="panel"><h3><span class="bs">tổng ${c.claimsRuns} run</span>Claim thuộc scope nào: project vs global</h3>
      <div class="hbars">
        <div class="hbrow"><span class="hl">project</span><span class="hb"><i style="width:${(totalProj / scopeMax) * 100}%;background:var(--c1)"></i></span><b class="hv">${totalProj}</b><em class="hn2">${c.factProj} fact · ${c.lessonProj} lesson</em></div>
        <div class="hbrow"><span class="hl">global</span><span class="hb"><i style="width:${(totalGlobal / scopeMax) * 100}%;background:var(--c1c)"></i></span><b class="hv">${totalGlobal}</b><em class="hn2">${c.factGlobal} fact · ${c.lessonGlobal} lesson</em></div>
      </div>
      <div class="note">${scopeProjPct}% claim viết cho chính project đang chạy.</div>
    </div>

    <div class="grp"><span class="num">4</span><h3>Chất lượng nháp</h3><span class="gd">curate tự soi nháp của chính nó được gì</span></div>
    <div class="panel"><h3><span class="bs">tổng ${c.findingsTotal} dòng findings · ${c.findingsRuns} run</span>Lỗi curate tự bắt được (findings)</h3>
      <p class="pd">Bước validate và verify soát lại nháp vừa viết: <b>${c.findingsSev.warn ?? 0} warn · ${c.findingsSev.error ?? 0} error · ${c.findingsSev.retry ?? 0} retry · ${c.findingsSev.fail ?? 0} fail</b>.</p>
      <h4>Bắt được gì</h4>
      <div class="hbars">${findingBars}</div>
    </div>

    <div class="grp"><span class="num">5</span><h3>Đo từ bank audit report</h3><span class="gd">${curateMeasures.length} measure chính thức trong report</span></div>
    ${renderGoalCards(curateMeasures)}
  </section>`;
}

function renderOrchestrateTab(measures, prImpacts) {
  return `<section class="tab" id="orchestrate">
    <div class="thead">
      <div><h2 class="tt">orchestrate</h2><p class="tq">Quy trình chung làm mọi loại việc với coding agent tới khi ra PR.</p></div>
      <div class="tm"><span class="chip">${measures.length} measure</span><span class="chip">đọc từ bank audit report</span></div>
    </div>
    ${renderChangeImpactPanel(prImpacts)}
    <div class="grp"><span class="num">2</span><h3>Measure</h3><span class="gd">${measures.length} measure đọc từ bank audit report --all --json</span></div>
    <div class="box notice"><h2>Trạng thái dữ liệu orchestrate</h2><p>Các measure chạy theo orca-run row mới hoạt động từ #653 (<code>orchestrate-runs-from-orca</code>): rows còn thưa cho đến khi judges và Orca runs chạy đều; số chưa có hiển thị là missing (chưa có số / thiếu), không chặn trang.</p></div>
    ${renderGoalCards(measures)}
  </section>`;
}

function renderBankMemoryTab(measures) {
  return `<section class="tab" id="bank-memory">
    <div class="thead">
      <div><h2 class="tt">bank-memory</h2><p class="tq">Bank là trí nhớ chung của agent: rule, skill, note, log. Guard là kiểm tra tự động giữ hành vi bạn yêu cầu.</p></div>
      <div class="tm"><span class="chip">${measures.length} measure</span><span class="chip">đọc từ bank audit report</span></div>
    </div>
    ${renderGoalCards(measures)}
  </section>`;
}

const missTxt = reason => `missing (${esc(reason ?? 'không rõ')})`;

function impactField(label, valueHtml) {
  return `<div class="cirow"><span class="cil">${esc(label)}</span><span class="civ">${valueHtml}</span></div>`;
}

function renderMeasureImpact(tm) {
  if (!tm?.id) return missTxt(tm?.reason);
  const head = `<code>${esc(tm.id)}</code>`;
  if (tm.status !== 'ok') {
    const why = tm.status === 'no dated series' ? tm.reason || 'chưa có kỳ đã kết thúc' : tm.reason || tm.status;
    return `${head} - ${esc(tm.status)}${why ? ` (${esc(why)})` : ''}`;
  }
  const fmt = rows => rows.length
    ? rows.map(r => `${esc(r.period)} ${r.value === null ? 'null' : esc(String(r.value))} n=${r.n} ${esc(r.unit ?? '')}`).join(' · ')
    : 'none';
  const series = (tm.series ?? []).map(s =>
    `<div class="ciser"><code>${esc(s.id)}</code> trước: ${fmt(s.before)} · kỳ merge (loại): ${esc(s.mergePeriod)} · sau: ${fmt(s.after)}</div>`
  ).join('');
  return `${head}${series ? `<div class="ciseries">${series}</div>` : ''}`;
}

function renderCostImpact(sc) {
  const parts = Object.entries(sc?.platforms ?? {}).sort(([a], [b]) => a.localeCompare(b))
    .map(([pf, v]) => `${esc(pf)}: ${v.unknown ? 'unknown' : `${v.cost} usd`}${v.estimated ? ' (estimated)' : ''}`);
  if (!parts.length) return missTxt(sc?.missing?.length ? sc.missing.join(', ') : sc?.reason);
  return parts.join(' · ') + (sc?.missing?.length ? ` · missing: ${esc(sc.missing.join(', '))}` : '');
}

function renderImpactCard(d) {
  if (d?.error && !d?.pr) return `<div class="panel ci"><h3>PR #${esc(d.prNumber)}</h3><div class="note">report --pr lỗi: ${esc(d.error)}</div></div>`;
  const prLine = d.pr ? `PR #${d.pr.number} ${esc(d.pr.title)}` : missTxt(d.prReason);
  const head = `<div class="panel ci"><h3>${prLine}${d.pr ? ` <span class="bs">head: ${esc(d.pr.headRefName)}</span>` : ''}</h3>`;
  if (!d.pr) return `${head}${impactField('PR', missTxt(d.prReason))}</div>`;
  const rows = [
    impactField('merge date', d.mergeDate ? esc(d.mergeDate) : missTxt(d.mergeDateReason)),
    impactField('change type', d.changeType ? esc(d.changeType) : missTxt(d.changeTypeReason)),
    impactField('item', d.item ? `${esc(d.item)}${d.itemKind ? ` (${esc(d.itemKind)})` : ''}` : missTxt(d.itemReason)),
    impactField('cli', d.cli?.length ? esc(d.cli.join(', ')) : missTxt(d.cliReason)),
    impactField('sessions', d.sessions !== null && d.sessions !== undefined ? String(d.sessions) : missTxt(d.sessionsReason)),
    impactField('target measure', renderMeasureImpact(d.targetMeasure)),
    impactField('session cost', renderCostImpact(d.sessionCost)),
    impactField('same-period PRs', d.samePeriodPrs?.status === 'missing'
      ? missTxt(d.samePeriodPrs.reason)
      : (d.samePeriodPrs?.prs?.length ? d.samePeriodPrs.prs.map(p => `#${p.number}`).join(' ') : 'none')),
    impactField('fix items citing', d.fixItemsCitingPr?.length ? esc(d.fixItemsCitingPr.join(', ')) : (d.fixItemsReason ? missTxt(d.fixItemsReason) : 'none')),
  ];
  return `${head}${rows.join('')}</div>`;
}

function renderChangeImpactPanel(prImpacts) {
  const cards = prImpacts.map(renderImpactCard).join('');
  return `<div class="grp"><span class="num">1</span><h3>Change impact</h3><span class="gd">${prImpacts.length} PR merge gần nhất - đọc từ bank audit report --pr lúc tạo trang</span></div>
  <div class="box notice"><h2>Trạng thái dữ liệu change impact</h2><p>PR merge trước khi action ledger chạy (từ #645) hiện <code>missing (no ledger rows)</code> cho item, CLI và cost - trang hiển thị missing, không chặn.</p></div>
  ${cards || '<div class="note">Không có PR merge nào để hiển thị.</div>'}`;
}

const CSS = `:root{
  --bg:#f6f7fb; --card:#fff; --line:#e6e8f0; --line2:#eef0f6; --ink:#0f1222; --mut:#6b7280; --mut2:#9aa1ae;
  --c1:#4f46e5; --c1b:#818cf8; --c1c:#c7d2fe; --c2:#d97706; --c2b:#fcd34d; --c3:#dc2626; --c4:#16a34a;
  --shadow:0 1px 2px rgba(16,24,40,.04),0 2px 8px rgba(16,24,40,.05);
  --shadow2:0 1px 2px rgba(16,24,40,.05),0 8px 24px rgba(16,24,40,.07);
  --r:14px; --r2:10px;
}
@media (prefers-color-scheme: dark){:root{
  --bg:#0e1014; --card:#161920; --line:#252932; --line2:#1e222a; --ink:#e8eaf0; --mut:#98a2b3; --mut2:#6b7280;
  --c1:#818cf8; --c1b:#6366f1; --c1c:#3f3f8f; --c2:#fbbf24; --c2b:#b45309; --c3:#f87171; --c4:#4ade80;
  --shadow:0 1px 2px rgba(0,0,0,.4),0 2px 8px rgba(0,0,0,.35);
  --shadow2:0 1px 2px rgba(0,0,0,.45),0 8px 24px rgba(0,0,0,.4);
}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:radial-gradient(1100px 380px at 18% -120px,color-mix(in srgb,var(--c1) 12%,transparent),transparent 70%),var(--bg);color:var(--ink);
  font:14px/1.55 -apple-system,BlinkMacSystemFont,"Inter","Segoe UI",system-ui,sans-serif;
  font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
.ban{background:linear-gradient(90deg,#fef3c7,#fffbeb);color:#92400e;font-size:12px;padding:7px 24px;border-bottom:1px solid #fde68a}
@media (prefers-color-scheme: dark){.ban{background:linear-gradient(90deg,#2a2410,#1d1a0d);color:#fcd34d;border-bottom-color:#3a3416}}
.tabs{position:sticky;top:0;z-index:9;backdrop-filter:blur(14px);background:color-mix(in srgb,var(--card) 82%,transparent);border-bottom:1px solid var(--line);transition:box-shadow .2s}
.tabs.scrolled{box-shadow:0 8px 24px rgba(16,24,40,.07)}
@media (prefers-color-scheme: dark){.tabs.scrolled{box-shadow:0 8px 24px rgba(0,0,0,.45)}}
.tabs .inner{max-width:1180px;margin:0 auto;padding:10px 24px;display:flex;gap:6px;align-items:center}
.seg{position:relative;display:inline-flex;gap:2px;padding:4px;border-radius:999px;background:var(--line2)}
.seg .ind{position:absolute;top:4px;left:0;height:calc(100% - 8px);width:0;border-radius:999px;background:var(--card);box-shadow:var(--shadow);transition:transform .28s cubic-bezier(.4,0,.2,1),width .28s cubic-bezier(.4,0,.2,1)}
.seg button{position:relative;z-index:1;font:inherit;font-size:13px;font-weight:500;padding:7px 14px;border:none;background:transparent;color:var(--mut);border-radius:999px;cursor:pointer;transition:color .18s;white-space:nowrap}
.seg button:hover{color:var(--ink)}
.seg button.on{color:var(--ink);font-weight:600}
.bd{font-style:normal;font-size:10px;font-weight:600;margin-left:6px;padding:1px 6px;border-radius:999px;background:color-mix(in srgb,var(--ink) 7%,transparent);color:var(--mut2)}
.seg button.on .bd{background:color-mix(in srgb,var(--c1) 14%,transparent);color:var(--c1)}
main{max-width:1180px;margin:0 auto;padding:24px 24px 80px}
header.top{position:relative;overflow:hidden;background:linear-gradient(180deg,color-mix(in srgb,var(--c1) 8%,var(--card)),var(--card) 72%);border-bottom:1px solid var(--line)}
header.top::before{content:"";position:absolute;inset:0;background-image:radial-gradient(color-mix(in srgb,var(--ink) 16%,transparent) 1px,transparent 1px);background-size:16px 16px;opacity:.32;-webkit-mask-image:linear-gradient(180deg,#000,transparent 88%);mask-image:linear-gradient(180deg,#000,transparent 88%)}
header.top .inner{position:relative;max-width:1180px;margin:0 auto;padding:22px 24px 18px;display:flex;justify-content:space-between;align-items:flex-end;gap:20px}
h1{font-size:30px;line-height:1.15;margin:0;letter-spacing:-.03em;font-weight:700}
.grad{background:linear-gradient(100deg,var(--c1),var(--c4) 92%);-webkit-background-clip:text;background-clip:text;color:transparent}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
.chip{font-size:11.5px;color:var(--mut);border:1px solid var(--line);background:color-mix(in srgb,var(--card) 78%,transparent);padding:3px 10px;border-radius:999px}
.meta{color:var(--mut);font-size:12px;text-align:right;line-height:1.7;white-space:nowrap}
.meta b{color:var(--ink);font-weight:600}
section.tab{display:none;animation:fade .18s ease-out}section.tab.on{display:block}
@keyframes fade{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}
.box,.panel,.goal,.kpi{background:var(--card);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow)}
.box{padding:16px 20px;margin-bottom:16px}
.box.notice{border-left:3px solid var(--c2);background:color-mix(in srgb,var(--c2) 6%,var(--card))}
.box h2{font-size:14px;margin:0 0 8px;letter-spacing:-.01em}
.box p{margin:5px 0;font-size:13px;color:var(--ink)}
.terms{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:12px 0 0;font-size:12.5px}
.term{background:var(--line2);border-radius:var(--r2);padding:9px 12px}
.term b{display:block;color:var(--ink);font-weight:650;margin-bottom:2px}
.term span{color:var(--mut);line-height:1.5}
.intro{display:grid;grid-template-columns:1.12fr .88fr;gap:16px;align-items:start}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:12px}
.step{background:var(--line2);border-radius:var(--r2);padding:10px 12px;font-size:12px;color:var(--mut);line-height:1.5}
.step b{display:block;color:var(--ink);font-size:12.5px;font-weight:650;margin-bottom:3px}
.step i{font-style:normal;display:flex;width:18px;height:18px;border-radius:50%;background:linear-gradient(135deg,var(--c1),var(--c4));color:#fff;font-size:10.5px;font-weight:700;align-items:center;justify-content:center;margin-bottom:7px}
.box h2.h2b{margin-top:18px}
.legend{display:flex;gap:16px;flex-wrap:wrap;align-items:center;margin-top:12px;padding-top:12px;border-top:1px solid var(--line2);font-size:12px;color:var(--mut)}
.legend i{display:inline-block;width:10px;height:10px;border-radius:3px;vertical-align:-1px;margin-right:5px}
.b{display:inline-block;font-size:10.5px;font-weight:500;padding:2px 8px;border-radius:999px;margin:1px 3px 1px 0;white-space:nowrap;cursor:help}
.b-today{background:#fef3c7;color:#92400e}.b-run{background:#ffedd5;color:#9a3412}.b-null{background:var(--line2);color:var(--mut)}
.b-miss{background:#fee2e2;color:#991b1b}.b-gh{background:#ede9fe;color:#5b21b6}
@media (prefers-color-scheme: dark){.b-today{background:#3a3416;color:#fcd34d}.b-run{background:#3b2a12;color:#fdba74}.b-null{background:#242832;color:#98a2b3}.b-miss{background:#3b1d1d;color:#fca5a5}.b-gh{background:#2a2340;color:#c4b5fd}}
.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:8px}
.kpi{padding:14px 16px;position:relative;overflow:hidden;transition:transform .18s,box-shadow .18s}
.kpi::before{content:"";position:absolute;inset:0 auto 0 0;width:3px;background:var(--c1);opacity:.85}
.kpi.kw::before{background:var(--c3)}
.kt{font-size:11.5px;color:var(--mut);font-weight:500;text-transform:uppercase;letter-spacing:.03em}
.kv{font-size:27px;font-weight:700;letter-spacing:-.025em;margin:6px 0 2px;background:linear-gradient(135deg,var(--ink),color-mix(in srgb,var(--c1) 60%,var(--ink)));-webkit-background-clip:text;background-clip:text;color:transparent}
.kpi.kw .kv{background:linear-gradient(135deg,var(--ink),color-mix(in srgb,var(--c3) 65%,var(--ink)));-webkit-background-clip:text;background-clip:text;color:transparent}
.kpi:hover{transform:translateY(-1px);box-shadow:var(--shadow2)}
.ks{font-size:11.5px;color:var(--mut)}
.grp{margin:30px 0 14px;display:flex;align-items:center;gap:12px}
.grp .num{width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#fff;background:linear-gradient(135deg,var(--c1),var(--c4));box-shadow:var(--shadow);flex:none}
.grp h3{font-size:16px;margin:0;letter-spacing:-.015em;font-weight:680}
.grp .gd{font-size:12px;color:var(--mut)}
.panel{padding:16px 18px;margin-bottom:16px;position:relative;overflow:hidden;transition:transform .18s,box-shadow .18s}
.panel::before{content:"";position:absolute;top:0;left:0;right:0;height:2px;background:linear-gradient(90deg,var(--c1),var(--c4));opacity:.8}
.panel:hover{transform:translateY(-1px);box-shadow:var(--shadow2)}
.panel h3{font-size:14px;margin:0 0 12px;letter-spacing:-.015em;font-weight:650}
.panel h3::before{content:"";display:inline-block;width:7px;height:7px;border-radius:2px;background:linear-gradient(135deg,var(--c1),var(--c4));margin-right:8px;vertical-align:1px}
.bs{float:right;font-size:10.5px;font-weight:500;color:var(--mut2);letter-spacing:0}
.panel h4{font-size:12.5px;margin:16px 0 8px;font-weight:600;color:var(--mut)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.hbars{display:flex;flex-direction:column;gap:7px}
.hbrow{display:grid;grid-template-columns:150px 1fr 52px 96px;align-items:center;gap:10px;font-size:12.5px}
.hl{color:var(--ink)}
.hb{background:var(--line2);border-radius:6px;height:10px;overflow:hidden}
.hb i{display:block;height:100%;border-radius:6px}
.hv{text-align:right;font-weight:650}
.hn2{font-size:11px;color:var(--mut);font-style:normal}
.note{font-size:11.5px;color:var(--mut);margin-top:6px;line-height:1.5}
.pd{font-size:13px;margin:6px 0 0}
.pd b{font-weight:650}
.sbar{display:flex;height:26px;border-radius:8px;overflow:hidden;box-shadow:inset 0 0 0 1px var(--line)}
.sbar i{display:block;height:100%}
.sleg{display:flex;gap:18px;font-size:12.5px;margin-top:9px;flex-wrap:wrap;color:var(--mut)}
.sleg b{color:var(--ink);font-weight:650}
.sleg i{display:inline-block;width:10px;height:10px;border-radius:3px;vertical-align:-1px;margin-right:5px}
.dnw{display:flex;align-items:center;gap:22px}
.donut{width:152px;height:152px;border-radius:50%;position:relative;flex:none;box-shadow:var(--shadow)}
.donut-svg{display:block}
.dh{position:absolute;inset:36px;background:var(--card);border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center}
.dh b{font-size:17px;letter-spacing:-.02em}.dh span{font-size:10px;color:var(--mut)}
.dleg{display:flex;flex-direction:column;gap:8px;font-size:12.5px}
.dleg i{display:inline-block;width:10px;height:10px;border-radius:3px;vertical-align:-1px;margin-right:6px}
.dleg b{font-weight:650}.dleg em{font-style:normal;color:var(--mut);font-size:11px;margin-left:4px}
.pipe{display:flex;align-items:stretch;flex-wrap:wrap;gap:14px}
.pn{flex:1;min-width:128px;background:var(--line2);border:1px solid var(--line);border-radius:var(--r2);padding:9px 12px;position:relative}
.pn.bad{background:color-mix(in srgb,var(--c3) 8%,var(--card));border-color:color-mix(in srgb,var(--c3) 35%,var(--line))}
.pn.wr{background:color-mix(in srgb,var(--c2) 10%,var(--card))}
.pt{font-size:12.5px;font-weight:600}
.pv{font-size:11px;margin-top:4px;display:flex;flex-direction:column;gap:3px}
.f{color:var(--c3);font-weight:650}.ok2{color:var(--c4)}
.rt{color:var(--c2);background:color-mix(in srgb,var(--c2) 15%,transparent);border-radius:999px;padding:1px 7px;width:fit-content;font-size:10.5px}
.arr{position:absolute;right:-13px;top:50%;transform:translateY(-50%);color:var(--mut2);font-size:12px;z-index:1}
.fun{display:flex;flex-direction:column;gap:9px}
.fst{display:flex;align-items:center}
.fw{height:32px;border-radius:8px;display:flex;align-items:center;padding:0 12px;color:#fff;font-size:12.5px;white-space:nowrap;box-shadow:var(--shadow)}
.fw span b{font-weight:700}
.chart{width:100%;height:auto;display:block}
.chart .axis{stroke:var(--line)}
.chart .grid{stroke:var(--line2)}
.chart .ax{font-size:10px;fill:var(--mut2)}
.chart .tot{font-size:10.5px;fill:var(--mut);font-weight:600}
.chart .par{stroke:var(--mut);stroke-width:1.2;stroke-dasharray:4 3;fill-opacity:.55}
.legend i.parl{background:none;border:1px dashed var(--mut)}
.goal{margin-bottom:14px;overflow:hidden}
.cirow{display:grid;grid-template-columns:130px 1fr;gap:10px;padding:6px 0;border-top:1px solid var(--line2);font-size:12.5px}
.cil{color:var(--mut)}
.civ{overflow-wrap:anywhere}
.ciser{display:block;margin-top:4px}
.gh{padding:13px 18px;border-bottom:1px solid var(--line2);background:color-mix(in srgb,var(--bg) 60%,var(--card))}
.gh h3{font-size:13.5px;margin:0;font-weight:650;letter-spacing:-.01em}
.gh .q{font-size:13px;margin-top:3px;color:var(--mut)}
.m2{display:grid;grid-template-columns:1fr 170px 160px 1fr;gap:14px;align-items:center;padding:11px 18px;border-top:1px solid var(--line2)}
.m2.is-partial{border-left:3px dashed var(--c2);background:color-mix(in srgb,var(--c2) 3%,var(--card))}
.gh + .m2{border-top:none}
.v{font-size:18px;font-weight:650;letter-spacing:-.02em}.u{color:var(--mut);font-size:11.5px;margin-left:2px}
.spark{display:block}
.trend-txt{font-size:10.5px;color:var(--mut);margin-top:2px}
.thead{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin:6px 0 20px;padding-bottom:14px;border-bottom:1px solid var(--line)}
.tt{font-size:23px;margin:0;letter-spacing:-.025em;font-weight:700}
.tt::after{content:"";display:block;width:36px;height:3px;border-radius:2px;background:linear-gradient(90deg,var(--c1),var(--c4));margin-top:8px}
.tq{margin:7px 0 0;font-size:12.5px;color:var(--mut);max-width:60ch}
.tm{display:flex;gap:6px;flex-wrap:wrap;flex:none;align-items:center}
code{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--line2);padding:1px 5px;border-radius:5px;color:var(--mut)}
@media (max-width:900px){header.top .inner{flex-direction:column;align-items:flex-start;gap:8px}.meta{text-align:left}.thead{flex-direction:column;align-items:flex-start}h1{font-size:24px}.intro,.two,.steps,.terms,.m2{grid-template-columns:1fr}.kpis{grid-template-columns:repeat(2,1fr)}.hbrow{grid-template-columns:120px 1fr 44px 70px}}`;

export function generateDashboard({ bank = BANK, reportData = null, offline = false, now = Date.now(), outputPath = null, prImpacts = null } = {}) {
  const report = reportData ?? fetchAuditReport({ bank, offline });
  const curate = readCurateCache(bank, now);
  const views = buildMeasureViews(report, now);
  const impacts = prImpacts ?? fetchPrImpacts({ bank });
  const byTopic = Object.fromEntries(TOPICS.map(t => [t.id, views.filter(v => v.row.startsWith(`${t.id} /`))]));
  const tabBadgeCount = id => REGISTERED_TAB_COUNTS[id] ?? byTopic[id].length;
  const nowDate = new Date(now);
  const runAt = `${today(nowDate)} ${clock(nowDate)}`;
  const weekNum = isoWeek(nowDate).split('-W')[1];
  const monthLabel = `${today(nowDate).slice(5, 7)}/${nowDate.getFullYear()}`;
  const goalCount = new Set(views.map(v => v.row)).size;
  const offlineBan = offline || (report.skipped ?? []).length > 0
    ? `<div class="ban">Chế độ <code>--offline</code>: bỏ qua ${(report.skipped ?? []).length} measure lấy từ GitHub (${esc((report.skipped ?? []).join(', '))}).</div>`
    : '';

  const html = `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Audit measures dashboard - ${esc(today(nowDate))}</title><style>${CSS}</style></head>
<body>
${offlineBan}<header class="top"><div class="inner">
  <div><h1>Audit: bank và các agent <span class="grad">đang làm tốt đến đâu</span></h1>
  <div class="chips"><span class="chip">luna-bank-framework</span><span class="chip">${TOPICS.length} phần</span><span class="chip">${goalCount} goal</span><span class="chip">${views.length} measure</span></div></div>
  <div class="meta">Báo cáo chạy <b>${esc(runAt)}</b><br>Tuần <b>W${esc(weekNum)}</b> · tháng <b>${esc(monthLabel)}</b></div>
</div></header>
<div class="tabs" id="tabs"><div class="inner">
  <div class="seg" id="seg"><span class="ind" id="ind"></span>
    <button data-t="intro">Giới thiệu</button>
    <button data-t="curate">curate<i class="bd" title="${tabBadgeCount('curate')} measure">${tabBadgeCount('curate')}</i></button>
    <button data-t="orchestrate">orchestrate<i class="bd" title="${tabBadgeCount('orchestrate')} measure">${tabBadgeCount('orchestrate')}</i></button>
    <button data-t="bank-memory">bank-memory<i class="bd" title="${tabBadgeCount('bank-memory')} measure">${tabBadgeCount('bank-memory')}</i></button>
  </div>
</div></div>
<main>
<section class="tab" id="intro">
  <div class="intro">
    <div class="box">
      <h2>Trang này là gì</h2>
      <p>Hệ thống có 3 phần (curate, orchestrate, bank-memory), mỗi phần có các <b>mục tiêu (goal)</b> và các <b>measure</b> đọc trực tiếp từ <code>bank audit report --all --json</code>.</p>
      <p><b>Mỗi topic một tab.</b> Tab curate chia 4 nhóm từ cache curate plus phần measure chính thức. Tab orchestrate có panel <b>change impact</b> (PR merge gần nhất: change type, item, CLI, measure trước/sau kỳ merge, cost - đọc từ <code>bank audit report --pr</code>) kèm 8 measure.</p>
      <p><b>Trang chỉ hiện số, không phán tốt xấu:</b> chưa đặt ngưỡng (bar) cho goal nào.</p>
      <h2 class="h2b">Cách đọc trang</h2>
      <div class="steps">
        <div class="step"><i>1</i><b>Xem số</b>Con số lớn là giá trị mới nhất; đường xu hướng chỉ tính trên kỳ đã kết thúc.</div>
        <div class="step"><i>2</i><b>Đọc nhãn</b>Nhãn báo kỳ chưa hết (period not ended), đo lúc này (today), hoặc thiếu nguồn.</div>
        <div class="step"><i>3</i><b>Đọc cơ sở số</b>Góc phải mỗi panel ghi tổng bao nhiêu run hoặc lần gọi làm cơ sở.</div>
      </div>
      <h2 class="h2b">Thuật ngữ</h2>
      <div class="terms">
        <div class="term"><b>Bank</b><span>Nơi lưu trí nhớ chung của các agent: rule, skill, note và log.</span></div>
        <div class="term"><b>Session</b><span>Một lần làm việc với coding agent.</span></div>
        <div class="term"><b>Platform</b><span>Claude Code, opencode (pi lịch sử trước W48).</span></div>
        <div class="term"><b>Rule / Skill / Note</b><span>Rule: luôn áp dụng. Skill: nạp đúng tình huống. Note: sự thật đã kiểm chứng.</span></div>
        <div class="term"><b>Run (curate)</b><span>Một lần curate đọc session và ghi vào bank, qua 6 bước: preflight, extract, draft, validate, verify, write.</span></div>
        <div class="term"><b>n</b><span>Số mẫu dưới con số. n nhỏ thì số kém chắc.</span></div>
      </div>
    </div>
    <div>
      <div class="box"><h2>Nguồn số</h2>
        <p>Measure chính đọc <code>bank audit report --all --json</code>. Số chi tiết curate tính tại thời điểm tạo trang từ <code>~/bank/.cache/curate/</code> (không lưu số trung gian).</p>
      </div>
      <div class="box"><h2>Nhãn trên số</h2>
        <div class="legend">
          <span><span class="b b-run" title="period not ended">kỳ chưa hết</span></span>
          <span><span class="b b-today" title="today">đo lúc này</span></span>
          <span><span class="b b-null">chưa có số</span></span>
          <span><span class="b b-miss">thiếu: &lt;nguồn&gt;</span></span>
          <span><span class="b b-gh">lấy từ GitHub</span></span>
        </div>
      </div>
    </div>
  </div>
</section>
${renderCurateTab(curate, byTopic.curate)}
${renderOrchestrateTab(byTopic.orchestrate, impacts)}
${renderBankMemoryTab(byTopic['bank-memory'])}
</main>
<script>
const tabs = [...document.querySelectorAll('.seg button[data-t]')];
const ind = document.getElementById('ind');
function moveInd(b) { if (!b) return; ind.style.width = b.offsetWidth + 'px'; ind.style.transform = 'translateX(' + b.offsetLeft + 'px)'; }
function show(t) {
  document.querySelectorAll('section.tab').forEach(s => s.classList.toggle('on', s.id === t));
  tabs.forEach(b => b.classList.toggle('on', b.dataset.t === t));
  moveInd(tabs.find(b => b.dataset.t === t));
}
tabs.forEach(b => b.onclick = () => { location.hash = b.dataset.t; show(b.dataset.t); });
const h = location.hash.slice(1);
show(['intro','curate','orchestrate','bank-memory'].includes(h) ? h : 'intro');
window.addEventListener('resize', () => moveInd(document.querySelector('.seg button.on')));
const bar = document.getElementById('tabs');
window.addEventListener('scroll', () => bar.classList.toggle('scrolled', window.scrollY > 4), { passive: true });
</script>
</body></html>\n`;

  const resolvedOut = outputPath ? resolve(outputPath) : defaultOutputPath(bank, now);
  return { html: plain(html), outputPath: resolvedOut, summary: { totalMeasures: views.length, curateRuns: curate.totalRuns, impactPrs: impacts.length, skipped: report.skipped ?? [] } };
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
    const m2v = body.match(/<div class="m2v">([\s\S]*?)<\/div>\s*<div class="m2b">/)?.[1] ?? '';
    const shownValRaw = m2v.match(/<span class="v">([^<]*)<\/span>/)?.[1];
    const shownVal = shownValRaw !== undefined ? decodeAttr(shownValRaw) : null;
    const nMatch = m2v.match(/<div class="note">n=(\d+)(?:\s*·\s*kỳ\s+([^<]+))?<\/div>/);
    const shownN = nMatch ? Number(nMatch[1]) : null;
    const shownPeriod = nMatch?.[2] ? decodeAttr(nMatch[2].trim()) : null;
    const trendRaw = body.match(/<div class="m2t">([\s\S]*?)<\/div>\s*<div class="m2v">/)?.[1] ?? '';
    const trendTxtRaw = trendRaw.match(/<div class="trend-txt">([\s\S]*?)<\/div>/)?.[1];
    const shownTrend = trendTxtRaw !== undefined ? decodeAttr(trendTxtRaw.replace(/<[^>]+>/g, '')) : null;
    return { attrs, shownVal, shownN, shownPeriod, shownTrend };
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
  const checked = [];

  for (const cell of cells) {
    const c = cell.attrs;
    const id = c['data-measure-id'];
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

    const expShownVal = plain(formatVal(expView.display.value, expView.meta));
    if (cell.shownVal !== expShownVal) {
      errors.push(`${id}: displayed value mismatch (shown=${cell.shownVal}, expected=${expShownVal})`);
    }
    if (cell.shownN !== expView.display.n) {
      errors.push(`${id}: displayed n mismatch (shown=${cell.shownN}, expected=${expView.display.n})`);
    }
    if (expView.latestPeriod && expView.latestPeriod !== 'all' && !expView.latestPeriod.startsWith('days-')) {
      if (cell.shownPeriod !== expView.latestPeriod) {
        errors.push(`${id}: displayed period mismatch (shown=${cell.shownPeriod}, expected=${expView.latestPeriod})`);
      }
    }
    const expTrendHtml = renderSparkSvg(expView.endedSeries ?? [], expView.meta);
    const expTrendRaw = expTrendHtml.match(/<div class="trend-txt">([\s\S]*?)<\/div>/)?.[1] ?? '';
    const expTrend = decodeAttr(plain(expTrendRaw.replace(/<[^>]+>/g, '')));
    if (cell.shownTrend !== expTrend) {
      errors.push(`${id}: displayed trend mismatch (shown=${cell.shownTrend}, expected=${expTrend})`);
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

  for (const reqWin of ['week', 'month', 'days']) {
    if (!windowsChecked.has(reqWin)) errors.push(`missing verified measure of window type '${reqWin}'`);
  }

  return { ok: errors.length === 0, checked, windowsChecked: [...windowsChecked], errors };
}

function parseCliArgs(argv) {
  const opts = { offline: false, verify: false, bank: BANK, now: Date.now(), reportJson: null, outputPath: null, prImpactsJson: null };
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
    else if (a === '--pr-impacts-json') opts.prImpactsJson = argv[++i];
    else if (!a.startsWith('--') && !opts.outputPath) opts.outputPath = a;
    else throw new Error(`unknown arg: ${a}`);
  }
  return opts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const opts = parseCliArgs(process.argv.slice(2));
  const reportData = opts.reportJson ? JSON.parse(readFileSync(resolve(opts.reportJson), 'utf8')) : fetchAuditReport({ bank: opts.bank, offline: opts.offline });
  const prImpacts = opts.prImpactsJson ? JSON.parse(readFileSync(resolve(opts.prImpactsJson), 'utf8')) : null;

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

  const { html, outputPath, summary } = generateDashboard({ bank: opts.bank, reportData, offline: opts.offline, now: opts.now, outputPath: opts.outputPath, prImpacts });
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, html);
  process.stdout.write(`${outputPath}\n${JSON.stringify(summary)}\n`);
}
