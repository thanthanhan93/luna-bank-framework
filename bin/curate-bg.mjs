// `bank curate --bg` entry: gate, then a detached self-spawn that runs the driver. Domain module; imports node: builtins, paths.mjs, util.mjs, curate-runs.mjs, curate-bg-run.mjs.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { BANK, ROOT, project as cwdProject } from './paths.mjs';
import { isBg, BG_ENV } from './util.mjs';
import { gate, releaseLock } from './curate-runs.mjs';
import { runBg } from './curate-bg-run.mjs';

const hhmm = ms => new Date(ms).toTimeString().slice(0, 5);
const REASON = {
  unreviewed: () => 'a run is waiting for review; run /curate review',
  cooldown: g => `a recent run failed (${g.step || 'unknown step'}); retry after ${hhmm(g.until)}`,
};

export async function curateBg(args) {
  const quiet = args.includes('--quiet'), pi = args.indexOf('--project');
  const project = (pi >= 0 && args[pi + 1]) || cwdProject();
  if (!project) {
    if (!quiet) console.error('bank: curate --bg: no project (use --project <p> or run inside a repo)');
    return quiet ? 0 : 2;
  }
  if (args.includes('--bg-run')) return await runBg({ project }); // before the nested guard: the detached child runs with BANK_BG=1
  if (isBg()) return 0;
  const cacheDir = join(BANK, '.cache', 'curate');
  const g = gate({ project, cacheDir });
  if (!g.ok) {
    if (quiet) return 0;
    console.error(`bank: curate --bg: ${REASON[g.reason]?.(g) || g.reason}`);
    return 1;
  }
  let err = '';
  try {
    const c = spawn(process.execPath, [join(ROOT, 'bin', 'bank.mjs'), 'curate', '--bg', '--bg-run', '--project', project], { detached: true, stdio: 'ignore', env: { ...process.env, [BG_ENV]: '1' } });
    c.on('error', e => { err = e.message; releaseLock(cacheDir); });
    c.unref();
  } catch (e) { err = e.message; }
  await new Promise(r => setTimeout(r, 50));
  if (err) {
    releaseLock(cacheDir);
    if (!quiet) console.error(`bank: curate --bg: ${err}`);
    return quiet ? 0 : 1;
  }
  return 0;
}
