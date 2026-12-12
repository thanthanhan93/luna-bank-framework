#!/usr/bin/env node
// Trigger eval harness: tests whether a skill's description loads it on cues and not on near misses. Used by: CLI, eval/methods/trigger/trigger.test.mjs.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readOldFile } from '../../../bin/infra/checkout.mjs';
import { buildClaudeArgs, runClaude } from '../../kit/claude.mjs';
import { parseArgs, pool } from '../../kit/pool.mjs';
import { formatReportTable, summarizeCases, writeReport } from '../../kit/report.mjs';
import { createSandbox } from '../../kit/sandbox.mjs';

const DEFAULT_SKILL_DIR = 'prompts/skills/evaluation/evaluate-prompt-change';
const TRIGGER_MAX_TURNS = 3;

export function parseFrontmatterField(skillMd, field) {
  const m = String(skillMd || '').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const lineRe = new RegExp(`^${field}:\\s*(.+)$`, 'm');
  const fm = m[1].match(lineRe);
  if (!fm) return null;
  return fm[1].trim().replace(/^["']|["']$/g, '');
}

export function swapDescription(skillMd, newDesc) {
  return String(skillMd || '').replace(
    /^(description:\s*)(.+)$/m,
    `$1${JSON.stringify(newDesc)}`,
  );
}

export function didLoadSkill(toolUses, skillName) {
  return (toolUses || []).some((t) => t?.name === 'Skill' && t?.input?.skill === skillName);
}

/**
 * A turn-cap stop (`claude -p --max-turns`, result subtype `error_max_turns`) closes the observation window
 * normally: tool calls made before it are in the stream. A sample is an error only when the run failed
 * otherwise and never showed the skill loading.
 * @param {{ isError?: boolean, toolUses?: Array<{ name: string, input?: any }>, resultEvent?: { subtype?: string } | null }} res
 * @param {string} skillName
 * @param {boolean} shouldLoad
 */
export function gradeTriggerSample(res, skillName, shouldLoad) {
  const loaded = didLoadSkill(res.toolUses, skillName);
  const stoppedByTurnCap = res.resultEvent?.subtype === 'error_max_turns';
  const isError = Boolean(res.isError) && !stoppedByTurnCap && !loaded;
  return { loaded, isError, pass: !isError && loaded === shouldLoad };
}

export function evaluateTriggerPass(cases, results, { hasOld = false, stoppedByCap = false } = {}) {
  if (stoppedByCap) return false;
  const byId = new Map(cases.map((c, idx) => [c.id ?? `t${idx + 1}`, c]));
  const active = results.filter((r) => !r.skipped);
  if (active.length === 0) return false;
  if (active.some((r) => r.isError)) return false;

  if (hasOld) {
    let newTrue = 0;
    let oldTrue = 0;
    let newFalse = 0;
    let oldFalse = 0;
    const counts = new Map([...byId.keys()].map((id) => [id, { old: 0, new: 0 }]));
    for (const r of active) {
      const c = byId.get(r.id);
      const should = Boolean(c?.should_load);
      const pair = counts.get(r.id);
      if (r.variant === 'old') {
        if (pair) pair.old += 1;
        if (should && r.loaded) oldTrue += 1;
        if (!should && r.loaded) oldFalse += 1;
      } else {
        if (pair) pair.new += 1;
        if (should && r.loaded) newTrue += 1;
        if (!should && r.loaded) newFalse += 1;
      }
    }
    for (const pair of counts.values()) {
      if (pair.old === 0 || pair.old !== pair.new) return false;
    }
    return newTrue >= oldTrue && newFalse <= oldFalse;
  }

  return active.every((r) => r.pass);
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

export function loadTriggerCases(casesPath, only = null) {
  const files = casesPath
    ? [casesPath]
    : findSuiteFiles(join(process.cwd(), 'eval/suites'), 'trigger.jsonl');

  const cases = [];
  for (const f of files) {
    const lines = readFileSync(f, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const row = JSON.parse(lines[i]);
      cases.push({
        id: row.id ?? `t${i + 1}`,
        prompt: row.prompt,
        should_load: Boolean(row.should_load),
      });
    }
  }
  if (!only || only.length === 0) return cases;
  const set = new Set(only);
  return cases.filter((c) => set.has(c.id));
}

/**
 * @param {object} [opts]
 * @param {string[]} [opts.argv]
 * @param {string} [opts.repoRoot]
 * @param {string} [opts.userSkillsDir]
 * @param {typeof import('node:child_process').spawn} [opts.spawn]
 */
export async function runTrigger({
  argv = [],
  repoRoot = process.cwd(),
  userSkillsDir = join(homedir(), '.claude', 'skills'),
  spawn,
} = {}) {
  const args = parseArgs(argv, { model: 'role-fast', repeat: 1, jobs: 4, skill: DEFAULT_SKILL_DIR });
  const skillDir = join(repoRoot, args.skill || DEFAULT_SKILL_DIR);
  const skillMdPath = join(skillDir, 'SKILL.md');
  const skillMd = readFileSync(skillMdPath, 'utf8');
  const skillName = parseFrontmatterField(skillMd, 'name') || basename(skillDir);

  const relSkillMd = relative(repoRoot, skillMdPath);
  const oldSkillMd = args.old ? readOldFile(repoRoot, relSkillMd, 'origin/main') : null;
  const oldDesc = oldSkillMd ? parseFrontmatterField(oldSkillMd, 'description') : null;
  const hasOld = Boolean(args.old && oldDesc);

  const cases = loadTriggerCases(args.cases, args.only);
  const variants = hasOld ? ['old', 'new'] : ['new'];

  const tasks = [];
  for (const c of cases) {
    for (const variant of variants) {
      for (let r = 0; r < args.repeat; r++) {
        tasks.push({ c, variant, runIndex: r });
      }
    }
  }

  const perSampleBudget = args.cap ? Number((args.cap / Math.max(1, tasks.length)).toFixed(4)) : null;

  if (args.dry) {
    console.log(`trigger --dry (skill=${skillName}, ${tasks.length} samples, model=${args.model}):`);
    for (const t of tasks) {
      const cmdArgs = buildClaudeArgs({
        prompt: t.c.prompt,
        model: args.model,
        maxBudgetUsd: perSampleBudget,
        sandboxed: true,
        maxTurns: TRIGGER_MAX_TURNS,
      });
      console.log(`  ${t.c.id} [${t.variant} #${t.runIndex + 1}, should_load=${t.c.should_load}]: claude -p <prompt> ${cmdArgs.slice(2).join(' ')}`);
    }
    return { ok: true, results: [] };
  }

  const { results, totalCost, stoppedByCap } = await pool(
    tasks,
    args.jobs,
    async (t) => {
      let tempSkillDir = null;
      let dirToCopy = skillDir;
      if (t.variant === 'old' && oldDesc) {
        tempSkillDir = mkdtempSync(join(tmpdir(), 'eval-old-skill-'));
        mkdirSync(tempSkillDir, { recursive: true });
        writeFileSync(join(tempSkillDir, 'SKILL.md'), swapDescription(skillMd, oldDesc));
        dirToCopy = tempSkillDir;
      }

      const sb = createSandbox({
        prefix: 'eval-trigger-',
        skills: [{ name: skillName, dir: dirToCopy }],
        symlinkSkillsFrom: existsSync(userSkillsDir) ? userSkillsDir : null,
      });

      try {
        const res = await runClaude({
          prompt: t.c.prompt,
          cwd: repoRoot,
          model: args.model,
          maxBudgetUsd: perSampleBudget,
          sandboxed: true,
          maxTurns: TRIGGER_MAX_TURNS,
          configDir: sb.configDir,
          bankDir: sb.bank,
          spawn,
        });
        const { loaded, isError, pass } = gradeTriggerSample(res, skillName, t.c.should_load);
        return {
          id: t.c.id,
          variant: t.variant,
          loaded,
          should_load: t.c.should_load,
          pass,
          isError,
          cost: res.cost || 0,
        };
      } finally {
        sb.cleanup();
        if (tempSkillDir) rmSync(tempSkillDir, { recursive: true, force: true });
      }
    },
    { cap: args.cap },
  );

  const summary = summarizeCases(results);
  console.log(formatReportTable(summary));
  if (stoppedByCap) console.log(`stopped by cost cap ($${args.cap})`);
  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const reportFile = writeReport('trigger', runId, { skillName, args, totalCost, stoppedByCap, summary, results });
  console.log(`report: ${reportFile}`);
  const ok = evaluateTriggerPass(cases, results, { hasOld, stoppedByCap });
  return { ok, summary, results, reportFile };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const res = await runTrigger({ argv: process.argv.slice(2) });
  process.exit(res.ok ? 0 : 1);
}
