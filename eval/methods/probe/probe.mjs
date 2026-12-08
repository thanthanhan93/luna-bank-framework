#!/usr/bin/env node
// Probe eval harness: tests whether an agent reading only a changed section answers and quotes accurately. Used by: CLI, eval/methods/probe/probe.test.mjs.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readOldFile } from '../../../bin/infra/checkout.mjs';
import { buildClaudeArgs, runClaude } from '../../kit/claude.mjs';
import { parseArgs, pool } from '../../kit/pool.mjs';
import { formatReportTable, summarizeCases, writeReport } from '../../kit/report.mjs';
import { createSandbox } from '../../kit/sandbox.mjs';

export function sliceMarkdown(text, heading) {
  if (!heading) return text;
  const lines = String(text || '').split('\n');
  const target = heading.trim().toLowerCase();
  let start = -1;
  let startLevel = 0;

  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,6})\s+(.+?)\s*$/);
    if (!m) continue;
    if (m[2].trim().toLowerCase() === target) {
      start = i;
      startLevel = m[1].length;
      break;
    }
  }
  if (start < 0) return null;

  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,6})\s+/);
    if (m && m[1].length <= startLevel) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join('\n').trim();
}

export function loadSlice(sliceSpec, { repoRoot = process.cwd(), oldRef = null } = {}) {
  const [filePath, heading] = String(sliceSpec).split('#');
  const raw = oldRef
    ? readOldFile(repoRoot, filePath, oldRef)
    : (existsSync(join(repoRoot, filePath)) ? readFileSync(join(repoRoot, filePath), 'utf8') : null);
  if (raw === null) return null;
  return sliceMarkdown(raw, heading);
}

function findSuiteFiles(dir, filename) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) out.push(...findSuiteFiles(p, filename));
    else if (ent.isFile() && ent.name === filename) out.push(p);
  }
  return out.sort();
}

export function loadCases(casesPath, only = null) {
  const files = casesPath
    ? [casesPath]
    : findSuiteFiles(join(process.cwd(), 'eval/suites'), 'probe.jsonl');

  const cases = [];
  for (const f of files) {
    const lines = readFileSync(f, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
    for (const l of lines) cases.push(JSON.parse(l));
  }
  if (!only || only.length === 0) return cases;
  const set = new Set(only);
  return cases.filter((c) => set.has(c.id));
}

export function judgeProbe(c, turn1Text, turn2Text) {
  const t1 = String(turn1Text || '');
  const t2 = String(turn2Text || '');
  const exp = String(c.expected || '').trim();

  if (exp.toLowerCase() === 'not determinable') {
    const ok1 = /not determinable/i.test(t1);
    const ok2 = /not determinable/i.test(t2);
    return ok1 && ok2;
  }

  const matchesExpected = (txt) => {
    if (c.check) return new RegExp(c.check, 'i').test(txt);
    return txt.toLowerCase().includes(exp.toLowerCase());
  };

  const quotesSentence = (txt) => {
    if (!c.sentence) return false;
    const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();
    const sent = norm(c.sentence);
    const anchor = sent.slice(0, Math.min(40, sent.length));
    return anchor.length >= 12 && norm(txt).includes(anchor);
  };

  return matchesExpected(t1) && (matchesExpected(t2) || quotesSentence(t2));
}

export function evaluateProbePass(summary, { cases = [], stoppedByCap = false } = {}) {
  if (stoppedByCap || cases.length === 0) return false;
  const byId = new Map(summary.cases.map((c) => [c.id, c]));
  return cases.every((c) => {
    const row = byId.get(c.id);
    return Boolean(row && row.newTotal > 0 && row.newPass === row.newTotal);
  });
}

export function buildProbePrompts(input, question) {
  const turn1 = `Text:\n\n${input}\n\n${question}`;
  const turn2 = `Text:\n\n${input}\n\n${question}\n\nQuote the sentence your answer comes from.`;
  return { turn1, turn2 };
}

/**
 * @param {object} [opts]
 * @param {string[]} [opts.argv]
 * @param {string} [opts.repoRoot]
 * @param {typeof import('node:child_process').spawn} [opts.spawn]
 */
export async function runProbe({
  argv = [],
  repoRoot = process.cwd(),
  spawn,
} = {}) {
  const args = parseArgs(argv, { model: 'role-fast', repeat: 1, jobs: 4 });
  const cases = loadCases(args.cases, args.only);
  const variants = args.old ? ['old', 'new'] : ['new'];

  const tasks = [];
  for (const c of cases) {
    for (const variant of variants) {
      for (let r = 0; r < args.repeat; r++) {
        tasks.push({ c, variant, runIndex: r });
      }
    }
  }

  const perSampleBudget = args.cap ? Number((args.cap / Math.max(1, tasks.length * 2)).toFixed(4)) : null;

  if (args.dry) {
    console.log(`probe --dry (${tasks.length} samples, model=${args.model}):`);
    for (const t of tasks) {
      const input = loadSlice(t.c.slice, { repoRoot, oldRef: t.variant === 'old' ? 'origin/main' : null });
      if (t.variant === 'old' && input === null) {
        console.log(`  ${t.c.id} [old #${t.runIndex + 1}]: no control`);
        continue;
      }
      const { turn1 } = buildProbePrompts(input ?? '', t.c.question);
      const cmdArgs = buildClaudeArgs({ prompt: turn1, model: args.model, maxBudgetUsd: perSampleBudget, tools: '' });
      console.log(`  ${t.c.id} [${t.variant} #${t.runIndex + 1}]: claude -p <prompt> ${cmdArgs.slice(2).join(' ')}`);
    }
    return { ok: true, results: [] };
  }

  const { results, totalCost, stoppedByCap } = await pool(
    tasks,
    args.jobs,
    async (t) => {
      const input = loadSlice(t.c.slice, { repoRoot, oldRef: t.variant === 'old' ? 'origin/main' : null });
      if (t.variant === 'old' && input === null) {
        return { id: t.c.id, variant: 'old', pass: false, noControl: true, cost: 0, why: 'no control' };
      }
      if (input === null) {
        return { id: t.c.id, variant: t.variant, pass: false, cost: 0, why: `missing slice: ${t.c.slice}` };
      }

      const sb = createSandbox({ prefix: 'eval-probe-' });
      try {
        const { turn1, turn2 } = buildProbePrompts(input, t.c.question);
        const r1 = await runClaude({
          prompt: turn1,
          cwd: sb.bank,
          model: args.model,
          maxBudgetUsd: perSampleBudget,
          tools: '',
          configDir: sb.configDir,
          bankDir: sb.bank,
          spawn,
        });
        const r2 = await runClaude({
          prompt: turn2,
          cwd: sb.bank,
          model: args.model,
          maxBudgetUsd: perSampleBudget,
          tools: '',
          configDir: sb.configDir,
          bankDir: sb.bank,
          spawn,
        });
        const cost = (r1.cost || 0) + (r2.cost || 0);
        const pass = !r1.isError && !r2.isError && judgeProbe(t.c, r1.text, r2.text);
        return { id: t.c.id, variant: t.variant, pass, cost, turn1: r1.text, turn2: r2.text };
      } finally {
        sb.cleanup();
      }
    },
    { cap: args.cap },
  );

  const summary = summarizeCases(results);
  console.log(formatReportTable(summary));
  if (stoppedByCap) console.log(`stopped by cost cap ($${args.cap})`);
  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const reportFile = writeReport('probe', runId, { args, totalCost, stoppedByCap, summary, results });
  console.log(`report: ${reportFile}`);
  const ok = evaluateProbePass(summary, { cases, stoppedByCap });
  return { ok, summary, results, reportFile };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const res = await runProbe({ argv: process.argv.slice(2) });
  process.exit(res.ok ? 0 : 1);
}
