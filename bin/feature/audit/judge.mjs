// bank audit judge: samples up to 20 items per judge id (J1-J10) for an ended ISO week and labels them via headless agy.
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BANK, ROOT } from '../../infra/roots.mjs';
import { cfg } from '../../infra/config.mjs';
import { judgeDir, lastEndedWeek, shiftWeek, weekBounds } from '../../entity/audit-history.mjs';

const CONCURRENCY = 4;
const QUOTA_RE = /(?:429|quota|rate.?limit|usage limit)/i;
const USAGE = 'usage: bank.mjs audit judge [--week YYYY-Www] [--id J<n>] [--json]';

/**
 * @template {{ id: string, sessionIds?: string[] }} T
 * @param {T[]} items
 * @param {string} week
 * @param {number} n
 * @param {{ model?: string, modelsBySession?: Map<string, string> }} [opts]
 * @returns {T[]}
 */
export function selectSample(items, week, n, { model = '', modelsBySession = new Map() } = {}) {
  const eligible = items.filter(it => !(model && (it.sessionIds || []).some(sid => modelsBySession.get(sid) === model)));
  return eligible
    .map(it => ({ it, hash: createHash('sha256').update(`${week}|${it.id}`).digest('hex') }))
    .sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0))
    .slice(0, n)
    .map(x => x.it);
}

/** @param {string} file @param {string} content */
function writeAtomic(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = join(dirname(file), `.tmp-${process.pid}-${randomUUID()}`);
  writeFileSync(tmp, content);
  try { renameSync(tmp, file); } catch (e) { try { unlinkSync(tmp); } catch {} throw e; }
}

/**
 * @typedef {{ ok: boolean, response?: string, usage?: Record<string, any> | null, fatal?: boolean, error?: string }} AgyResult
 */

/**
 * @param {string} prompt
 * @param {{ bin?: string, model?: string, timeoutMs?: number, spawnFn?: typeof spawn }} [opts]
 * @returns {Promise<AgyResult>}
 */
export function runAgy(prompt, { bin = cfg('paths.agy_bin'), model = cfg('audit.judge_model'), timeoutMs = cfg('timeouts.agy_ms'), spawnFn = spawn } = {}) {
  if (cfg('audit.judge_enabled') !== 'on') {
    return Promise.resolve({ ok: false, fatal: true, error: 'LLM judge disabled (audit.judge_enabled is off)' });
  }
  return new Promise(resolve => {
    let child;
    try {
      child = spawnFn(bin, ['-p', prompt, '--model', model, '--output-format', 'json', '--disable-slash-commands', '--print-timeout', '120s'], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      const err = /** @type {NodeJS.ErrnoException} */ (e);
      resolve({ ok: false, fatal: err.code === 'ENOENT', error: err.message });
      return;
    }
    let stdout = '', stderr = '', settled = false;
    /** @param {AgyResult} res */
    const finish = res => { if (settled) return; settled = true; clearTimeout(timer); resolve(res); };
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} finish({ ok: false, fatal: false, error: `timeout after ${timeoutMs}ms` }); }, timeoutMs);
    child.stdout?.on('data', d => { stdout += d.toString(); });
    child.stderr?.on('data', d => { stderr += d.toString(); });
    child.on('error', (/** @type {NodeJS.ErrnoException} */ err) => finish({ ok: false, fatal: err.code === 'ENOENT', error: err.message }));
    child.on('close', code => {
      let parsed = null;
      try { parsed = JSON.parse(stdout.trim()); } catch {}
      if (code !== 0 || !parsed || parsed.status !== 'SUCCESS') {
        const detail = (stderr || stdout || `exit ${code}`).trim().slice(0, cfg('audit.judge_detail_chars'));
        finish({ ok: false, fatal: QUOTA_RE.test(detail), error: detail });
        return;
      }
      finish({ ok: true, response: typeof parsed.response === 'string' ? parsed.response : '', usage: parsed.usage && typeof parsed.usage === 'object' ? parsed.usage : null });
    });
  });
}

/**
 * @param {string} responseText
 * @param {string} itemId
 * @param {string[]} allowedLabels
 * @param {((id: string) => string[]) | null | undefined} expectedSubIds
 */
export function parseJudgeOutput(responseText, itemId, allowedLabels, expectedSubIds) {
  const normAllowed = new Map(allowedLabels.map(l => [l.toLowerCase(), l]));
  const parsed = new Map(), ordered = [];
  if (typeof responseText === 'string') {
    for (const raw of responseText.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('```')) continue;
      let obj;
      try { obj = JSON.parse(line); } catch { continue; }
      if (!obj || typeof obj.id !== 'string') continue;
      const id = obj.id.trim();
      const rawLabel = typeof obj.label === 'string' ? obj.label.trim().toLowerCase() : '';
      const label = normAllowed.get(rawLabel) ?? 'missing';
      const evidence = typeof obj.evidence === 'string' ? obj.evidence : '';
      const row = { id, label, evidence };
      parsed.set(id, row);
      ordered.push(row);
    }
  }
  if (!expectedSubIds) {
    return ordered.length ? ordered : [{ id: itemId, label: 'missing', evidence: 'PARSE_FAILURE' }];
  }
  const want = expectedSubIds(itemId);
  return want.map(id => parsed.get(id) ?? { id, label: 'missing', evidence: 'PARSE_FAILURE' });
}

/**
 * @template T, R
 * @param {T[]} items
 * @param {(item: T, idx: number) => Promise<R>} worker
 * @param {number} [concurrency]
 * @returns {Promise<R[]>}
 */
async function mapPool(items, worker, concurrency = CONCURRENCY) {
  const out = new Array(items.length);
  let next = 0;
  /** @type {string | null} */
  let abortErr = null;
  async function run() {
    while (next < items.length && !abortErr) {
      const i = next++;
      const r = /** @type {R & { fatalError?: string }} */ (await worker(items[i], i));
      if (r.fatalError) { abortErr = r.fatalError; return; }
      out[i] = r;
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, run));
  if (abortErr) throw new Error(abortErr);
  return out;
}

/**
 * @param {{ bank?: string, week?: string, ids?: string[] | null, repo?: string, now?: number, spawnFn?: typeof spawn }} [opts]
 */
export async function runJudge({ bank = BANK, week = lastEndedWeek(), ids = null, repo = ROOT, now = Date.now(), spawnFn = spawn } = {}) {
  if (!weekBounds(week)) return { ok: false, code: 2, error: `invalid ISO week ${week}` };
  if (cfg('audit.judge_enabled') !== 'on') {
    return { ok: true, code: 0, week, disabled: true, results: [] };
  }
  const model = cfg('audit.judge_model');
  if (!model || /^claude/i.test(model)) return { ok: false, code: 1, error: `refusing Claude model for judge: ${model}` };

  const [{ loadJudgePrompts, renderJudgePrompt }, { JUDGE_IDS, JUDGE_REGISTRY, sessionModelMap }] = await Promise.all([
    import('./judge-prompts.mjs'),
    import('./judge-populations.mjs'),
  ]);
  const targetIds = ids?.length ? ids : JUDGE_IDS;
  for (const id of targetIds) if (!JUDGE_IDS.includes(id)) return { ok: false, code: 2, error: `unknown judge id ${id}` };

  const { outputRule, prompts } = loadJudgePrompts();
  const sampleCount = cfg('audit.judge_sample_count');
  const modelsBySession = sessionModelMap(bank);
  const outDir = judgeDir(bank, week);
  const missingFile = join(outDir, '_missing.json');
  const results = [], failed = [];

  for (const jid of targetIds) {
    const outFile = join(outDir, `${jid}.jsonl`);
    if (existsSync(outFile)) {
      results.push({ id: jid, status: 'skipped', reason: 'already exists', file: outFile });
      continue;
    }
    const spec = /** @type {(typeof JUDGE_REGISTRY)[number]} */ (JUDGE_REGISTRY.find(j => j.id === jid));
    const popWeek = /** @type {string} */ (spec.weekOffset ? shiftWeek(week, spec.weekOffset) : week);
    const pop = spec.populate({ bank, week: popWeek, judgedWeek: week, repo, now });
    if (pop.status === 'no-population') {
      results.push({ id: jid, status: 'no-population', reason: pop.reason });
      continue;
    }
    if (pop.status === 'error') {
      failed.push(`${jid}: ${pop.error}`);
      results.push({ id: jid, status: 'error', error: pop.error });
      continue;
    }
    const promptMeta = prompts.get(jid);
    if (!promptMeta) {
      failed.push(`${jid}: prompt missing in spec`);
      results.push({ id: jid, status: 'error', error: 'prompt missing in spec' });
      continue;
    }
    const sample = selectSample(pop.items, week, sampleCount, { model, modelsBySession });
    if (!sample.length) {
      writeAtomic(outFile, '');
      results.push({ id: jid, status: 'ok', items: 0, lines: 0, file: outFile });
      continue;
    }
    let callOk = 0;
    /** @type {string[]} */
    const callErrs = [];
    /** @type {{ calls: number, inputTokens: number, outputTokens: number, cacheReadTokens: number, totalTokens: number, [k: string]: number }} */
    const usage = { calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, totalTokens: 0 };
    try {
      const itemRows = await mapPool(sample, async it => {
        const subIds = pop.expectedSubIds ? pop.expectedSubIds(it.id) : null;
        const idHint = subIds && subIds.length === 1 && subIds[0] === it.id ? `Output id: ${it.id}` : '';
        const extra = [it.extraContext || '', idHint].filter(Boolean).join('\n\n');
        const prompt = renderJudgePrompt(promptMeta.template, outputRule, it.vars, extra);
        const res = await runAgy(prompt, { model, spawnFn });
        if (!res.ok) {
          if (res.fatal) return { fatalError: res.error };
          callErrs.push(`${it.id}: ${res.error}`);
          return { ok: false, rows: parseJudgeOutput('', it.id, spec.labels, pop.expectedSubIds) };
        }
        callOk++;
        usage.calls++;
        for (const [key, field] of [['input_tokens', 'inputTokens'], ['output_tokens', 'outputTokens'], ['cache_read_tokens', 'cacheReadTokens'], ['total_tokens', 'totalTokens']]) {
          if (Number.isFinite(res.usage?.[key])) usage[field] += /** @type {Record<string, number>} */ (res.usage)[key];
        }
        return { ok: true, rows: parseJudgeOutput(/** @type {string} */ (res.response), it.id, spec.labels, pop.expectedSubIds) };
      });
      if (callOk === 0) {
        const msg = callErrs[0] || 'all items errored';
        failed.push(`${jid}: ${msg}`);
        results.push({ id: jid, status: 'error', error: msg });
        continue;
      }
      const lines = /** @type {Array<{ rows: Array<Record<string, unknown>> }>} */ (itemRows).flatMap(r => r.rows);
      writeAtomic(outFile, lines.map(r => JSON.stringify(r)).join('\n') + '\n');
      results.push({ id: jid, status: 'ok', items: sample.length, lines: lines.length, file: outFile, usage });
    } catch (e) {
      const err = /** @type {Error} */ (e);
      failed.push(`${jid}: ${err.message}`);
      results.push({ id: jid, status: 'error', error: err.message });
    }
  }

  if (failed.length) {
    const error = failed.join('; ');
    writeAtomic(missingFile, JSON.stringify({ week, model, at: new Date(now).toISOString(), error, failedIds: failed.map(f => f.split(':')[0]) }, null, 2) + '\n');
    return { ok: false, code: 1, week, model, results, error, missingFile };
  }
  if (existsSync(missingFile)) {
    let canClear = !ids?.length;
    if (!canClear) {
      try {
        const prior = JSON.parse(readFileSync(missingFile, 'utf8'));
        if (Array.isArray(prior?.failedIds) && prior.failedIds.length > 0) {
          canClear = prior.failedIds.every((/** @type {string} */ fid) => targetIds.includes(fid) || existsSync(join(outDir, `${fid}.jsonl`)));
        }
      } catch (e) {
        const err = /** @type {Error} */ (e);
        console.error(`bank: ${missingFile}: ${err.message}`);
      }
    }
    if (canClear) rmSync(missingFile, { force: true });
  }
  return { ok: true, code: 0, week, model, results };
}

/** @param {string[]} args */
function parseArgs(args) {
  let week = null, id = null, json = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') json = true;
    else if (a === '--week' && args[i + 1]) week = args[++i];
    else if (a.startsWith('--week=')) week = a.slice(7);
    else if (a === '--id' && args[i + 1]) id = args[++i];
    else if (a.startsWith('--id=')) id = a.slice(5);
    else return null;
  }
  return { week, id, json };
}

/** @param {string[]} args @param {string} [bank] */
export async function judgeMain(args, bank = BANK) {
  const opts = parseArgs(args);
  if (!opts) { console.error(USAGE); return 2; }
  if (!existsSync(bank)) { console.error(`bank: audit judge: no bank at ${bank}`); return 1; }
  const res = await runJudge({ bank, ...(opts.week ? { week: opts.week } : {}), ...(opts.id ? { ids: [opts.id] } : {}) });
  if (opts.json) console.log(JSON.stringify({ week: res.week, model: res.model, ...(res.disabled ? { disabled: true } : {}), results: res.results ?? [], ...(res.error ? { error: res.error } : {}) }, null, 2));
  else if (res.disabled) console.log('audit judge: disabled (audit.judge_enabled is off)');
  else if (res.ok) {
    for (const r of /** @type {Array<Record<string, any>>} */ (res.results)) {
      if (r.status === 'ok') console.log(`${r.id}: ${r.items} items -> ${r.lines} lines${r.usage ? `, ${r.usage.calls} agy calls, ${r.usage.totalTokens} tokens` : ''}`);
      else if (r.status === 'skipped') console.log(`${r.id}: skipped (${r.reason})`);
      else console.log(`${r.id}: ${r.status} (${r.reason})`);
    }
  }
  if (!res.ok) console.error(`bank: audit judge: ${res.error}`);
  return res.code;
}
