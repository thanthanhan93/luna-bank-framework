// Runtime of the graphify/rg/grep PATH shims: runs the real graphify-search-nudge check per call, blocks (exit 2) once per graph-node name, logs guard-block/guard-lift, else runs the real binary. Used by: eval/kit/stubs/stubs.mjs.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { matchStubResponse } from './stubs.mjs';

const shq = (a) => `'${String(a).replaceAll("'", `'\\''`)}'`;

function findReal(name, skipDir) {
  for (const d of (process.env.PATH || '').split(delimiter)) {
    if (!d || d === skipDir) continue;
    const f = join(d, name);
    if (existsSync(f)) return f;
  }
  return null;
}

export async function runGuardShim(cmd, configPath, argv) {
  const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
  const log = (c, a) => appendFileSync(cfg.callsFile, `${JSON.stringify({ ts: new Date().toISOString(), cmd: c, argv: a, cwd: process.cwd() })}\n`);
  const { default: check } = await import(pathToFileURL(cfg.guard.check).href);
  mkdirSync(cfg.guard.stateDir, { recursive: true });
  const blockedFile = join(cfg.guard.stateDir, 'blocked.txt');
  const blocked = () => (existsSync(blockedFile) ? readFileSync(blockedFile, 'utf8').split('\n').filter(Boolean) : []);

  log(cmd, argv);
  const res = check({
    hook_event_name: 'PreToolUse',
    session_id: 'eval',
    cwd: process.cwd().startsWith(cfg.guard.repoDir) ? process.cwd() : cfg.guard.repoDir,
    tool_name: 'Bash',
    tool_input: { command: [cmd, ...argv].map(shq).join(' ') },
  }, { state: { dir: cfg.guard.stateDir } });

  if (cmd === 'graphify') {
    const was = new Set(blocked());
    for (const arg of argv) {
      const name = arg.slice(arg.includes('::') ? arg.lastIndexOf('::') + 2 : 0).replace(/\(\)$/, '');
      if (was.has(name)) log('guard-lift', [name]);
    }
    const resp = matchStubResponse(cfg.stubs?.graphify, argv) || { exit: 0 };
    if (resp.stdout) process.stdout.write(String(resp.stdout));
    if (resp.stderr) process.stderr.write(String(resp.stderr));
    process.exit(typeof resp.exit === 'number' ? resp.exit : 0);
  }

  if (res?.fire) {
    const name = /"([^"]+)"/.exec(res.detail || '')?.[1] || '';
    appendFileSync(blockedFile, `${name}\n`);
    log('guard-block', [name]);
    process.stderr.write(`${res.detail}\n`);
    process.exit(2);
  }

  let real = findReal(cmd, cfg.dir);
  let args = argv;
  if (!real && cmd === 'rg') {
    real = findReal('grep', cfg.dir);
    args = ['-rnE', ...argv.filter((a) => a !== '-n')];
  }
  if (!real) {
    process.stderr.write(`${cmd}: not found\n`);
    process.exit(127);
  }
  process.exit(spawnSync(real, args, { stdio: 'inherit' }).status ?? 1);
}
