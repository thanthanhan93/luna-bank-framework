// Background-curate agent runner: spawns `claude -p --agent <role>` with path-scoped tools. Domain module; imports node: builtins, paths.mjs, util.mjs.
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { HOME } from './paths.mjs';
import { bgEnv } from './util.mjs';

export const BG_MODEL = 'haiku';

// Task 1 Ruling: budgets and timeouts per role (writer/drafter cost unmeasured).
export const ROLES = {
  extractor: { agent: 'curate-extractor', budgetUsd: 0.5, timeoutMs: 300000 },
  writer: { agent: 'curate-writer', budgetUsd: 1.0, timeoutMs: 600000 },
  drafter: { agent: 'curate-drafter', budgetUsd: 1.0, timeoutMs: 600000 },
};

const real = p => { try { return realpathSync(p); } catch { return p; } };
// Task 1 Ruling: `//abs` form from realpath; plain `$R/**` is denied when a parent is a symlink (macOS /var).
const scope = (tool, p) => `${tool}(/${real(p)}/**)`;

export function agentArgs({ role, runDir, bank, prompt }) {
  const r = ROLES[role];
  return ['-p', prompt, '--agent', r.agent, '--model', BG_MODEL, '--max-budget-usd', String(r.budgetUsd),
    '--permission-mode', 'dontAsk', '--tools', 'Read,Edit,Write', '--disallowedTools', 'Bash', '--output-format', 'json', '--no-session-persistence',
    '--allowedTools',
    scope('Read', bank), scope('Read', join(HOME, '.claude', 'projects')), scope('Read', join(HOME, '.pi', 'agent', 'sessions')),
    scope('Edit', runDir), scope('Write', runDir)];
}

const tail = (s, n = 500) => s.length > n ? s.slice(-n) : s;

export function runAgent({ role, runDir, bank, prompt, timeoutMs = ROLES[role].timeoutMs }) {
  return new Promise(resolve => {
    let out = '', err = '', timedOut = false, done = false, timer;
    const fin = v => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    let c;
    try {
      // detached: own process group, so the timeout can SIGKILL the whole tree (-pid)
      c = spawn('claude', agentArgs({ role, runDir, bank, prompt }), { cwd: runDir, env: bgEnv(), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    } catch (e) { return fin({ ok: false, code: null, error: e.message }); }
    timer = setTimeout(() => {
      timedOut = true;
      try { process.kill(-c.pid, 'SIGKILL'); } catch { try { c.kill('SIGKILL'); } catch {} }
    }, timeoutMs);
    c.stdout.on('data', d => { out += d; });
    c.stderr.on('data', d => { err = tail(err + d); });
    c.on('error', e => fin({ ok: false, code: null, error: e.message }));
    c.on('close', code => {
      if (timedOut) return fin({ ok: false, code, error: 'timeout' });
      const res = { ok: code === 0, code };
      if (code !== 0) res.error = tail(err.trim()) || `exit ${code}`;
      try {
        const j = JSON.parse(out);
        if (typeof j.total_cost_usd === 'number') res.costUsd = j.total_cost_usd;
        if (j.is_error === true || (typeof j.subtype === 'string' && j.subtype.startsWith('error'))) {
          res.ok = false;
          res.error = res.error || String(j.subtype || 'is_error');
        }
      } catch {}
      fin(res);
    });
  });
}
