import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, utimesSync, readdirSync, statSync, lstatSync, rmSync, existsSync, copyFileSync, readlinkSync, symlinkSync, chmodSync, accessSync, constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { after } from 'node:test';
import { today } from './infra/time.mjs';
import { runFiles } from './entity/run.mjs';
import { applyDeadlineProfile, TEST_DEADLINE_MS } from './infra/test-deadline-profile.mjs';

export const SCRIPT = new URL('./bank.mjs', import.meta.url).pathname;
export const PSTACK_PIN = readFileSync(new URL('../prompts/pstack/version', import.meta.url), 'utf8').trim();
applyDeadlineProfile(process.env);
export const GUARD_DEADLINE_MS = process.env.BANK_TEST_GUARD_DEADLINE_MS ?? TEST_DEADLINE_MS;
process.env.MEMORY_BANK = '/nonexistent/bank-test-memory-bank';
process.env.BANK_OPENCODE_DB ??= '/nonexistent/bank-test-opencode.db';
process.env.BANK_AGY_DIR ??= '/nonexistent/bank-test-agy';
process.env.GIT_AUTHOR_NAME ??= 't';
process.env.GIT_AUTHOR_EMAIL ??= 't@t';
process.env.GIT_COMMITTER_NAME ??= 't';
process.env.GIT_COMMITTER_EMAIL ??= 't@t';
delete process.env.BANK_CTX_WARN_TOKENS;
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.ORCA_TERMINAL_HANDLE;
delete process.env.ORCA_AGENT_LAUNCH;
const made = [];
export const tmp = (prefix = 'bank-t-') => { const d = realpathSync(mkdtempSync(join(tmpdir(), prefix))); made.push(d); return d; };
after(() => { for (const d of made) try { rmSync(d, { recursive: true, force: true }); } catch {} });
export const mkput = defAge => (root, rel, s, age = defAge) => { const f = join(root, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, s); const t = Date.now() / 1000 - age; utimesSync(f, t, t); };
export const put = mkput(2 * 3600);
export const g = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'maintenance.auto=false', '-c', 'gc.auto=0', ...a], { cwd, encoding: 'utf8' });
import { runInProc } from './testkit/inproc.mjs';
export const run = (bank, cwd, ...a) => spawnBank(a, { env: { ...process.env, MEMORY_BANK: bank }, cwd });
export const runT = (bank, ...a) => run(bank, tmp(), ...a);
export const spawnBank = (args, { env = process.env, cwd = process.cwd(), input = '' } = {}) => process.env.BANK_TEST_SPAWN ? spawnSync('node', [SCRIPT, ...args], { env, cwd, input, encoding: 'utf8' }) : runInProc(SCRIPT, args, { env, cwd, input });
// Copy a directory tree without fs.cpSync (intermittent ENOENT on .git/objects under Node 26). Preserves symlinks, modes, and mtimes.
export function copyTree(src, dst) {
  mkdirSync(dst, { recursive: true });
  for (const e of readdirSync(src, { withFileTypes: true })) {
    const s = join(src, e.name), d = join(dst, e.name);
    if (e.isDirectory()) copyTree(s, d);
    else if (e.isSymbolicLink()) symlinkSync(readlinkSync(s), d);
    else {
      copyFileSync(s, d, constants.COPYFILE_FICLONE);
      const st = lstatSync(s);
      utimesSync(d, st.atime, st.mtime);
      chmodSync(d, st.mode & 0o7777);
    }
  }
  const st = lstatSync(src);
  utimesSync(dst, st.atime, st.mtime);
  chmodSync(dst, st.mode & 0o7777);
}
const repoTmpls = new Map();
export const mkrepo = (name, branch) => {
  const key = branch ?? '';
  let tmpl = repoTmpls.get(key);
  if (!tmpl) {
    tmpl = tmp('repo-tmpl-');
    g(tmpl, 'init', '-q', ...(branch ? ['-b', branch] : []));
    g(tmpl, 'commit', '-q', '--allow-empty', '-m', 'i');
    repoTmpls.set(key, tmpl);
  }
  const r = join(tmp(), name);
  copyTree(tmpl, r);
  return r;
};
export const bin = n => {
  if (n === 'node') return dirname(process.execPath);
  for (const d of (process.env.PATH || '').split(':')) {
    if (!d) continue;
    const p = join(d, n);
    try { accessSync(p, constants.X_OK); if (statSync(p).isFile()) return d; } catch {}
  }
  return '';
};
export const BASE = [...new Set([bin('node'), bin('git'), '/usr/bin', '/bin'].filter(Boolean))].join(':');
let pstackGitDir = '';
export function pstackGitFixture(ver = PSTACK_PIN, scriptBody = [
  'import { existsSync, readdirSync, readFileSync } from "node:fs";',
  'import { join } from "node:path";',
  'const dir = join(process.argv[2] || ".", ".agents/playbooks");',
  'if (!existsSync(dir)) { console.error("missing playbooks dir"); process.exit(1); }',
  'const files = readdirSync(dir).filter(f => f.endsWith(".md"));',
  'if (!files.length) { console.error("no playbooks"); process.exit(1); }',
  'for (const f of files) {',
  '  const t = readFileSync(join(dir, f), "utf8");',
  '  const m = t.match(/^---\\n([\\s\\S]*?)\\n---\\n/);',
  '  if (!m || !/^extends:\\s*\\S+/m.test(m[1]) || !/^when:\\s*\\S+/m.test(m[1])) { console.error(f + ": bad frontmatter"); process.exit(1); }',
  '}',
  'console.log("ok");',
].join('\n')) {
  if (pstackGitDir && ver === PSTACK_PIN && scriptBody.endsWith('console.log("ok");')) return pstackGitDir;
  const repo = tmp('pstack-git-');
  const pdir = join(repo, 'plugins/pstack');
  mkdirSync(join(pdir, '.antigravity-plugin'), { recursive: true });
  mkdirSync(join(pdir, '.claude-plugin'), { recursive: true });
  mkdirSync(join(pdir, 'skills/poteto-mode/scripts'), { recursive: true });
  writeFileSync(join(repo, 'VERSION'), `${ver}\n`);
  writeFileSync(join(pdir, '.antigravity-plugin/plugin.json'), JSON.stringify({ name: 'pstack', version: ver }));
  writeFileSync(join(pdir, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'pstack', version: ver }));
  writeFileSync(join(pdir, 'skills/poteto-mode/scripts/check-playbooks.mjs'), scriptBody);
  g(repo, 'init', '-q', '-b', 'main');
  g(repo, 'add', '-A');
  g(repo, 'commit', '-q', '-m', `v${ver}`);
  g(repo, 'tag', `v${ver}`);
  if (ver === PSTACK_PIN && scriptBody.endsWith('console.log("ok");')) pstackGitDir = repo;
  return repo;
}
export const mkEnv = (home, extra = {}, path = BASE) => {
  const fixture = pstackGitFixture();
  /** @type {NodeJS.ProcessEnv} */
  const env = {
    ...process.env,
    HOME: home,
    PATH: path,
    BANK_GIT_HOOKS_DIR: join(home, '.git-hooks'),
    BANK_DEPENDENCY_FETCH: 'off',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.${fixture}.insteadOf`,
    GIT_CONFIG_VALUE_0: 'https://github.com/michael-denyer/pstack-claude.git',
    ...extra,
  };
  delete env.MEMORY_BANK;
  delete env.CLAUDE_CONFIG_DIR;
  return { ...env, ...extra };
};
export const runEnv = (env, ...a) => spawnBank(a, { env });
let bankTmpl = '';
export const mkbank = () => {
  if (!bankTmpl) {
    bankTmpl = tmp('bank-tmpl-');
    g(bankTmpl, 'init', '-q');
    g(bankTmpl, 'commit', '-q', '--allow-empty', '-m', 'i');
  }
  const b = tmp();
  copyTree(bankTmpl, b);
  return b;
};
export const note = (s, extra = '') => `---\nsource: src/a.ts\ncreated: 2026-01-01\nsummary: ${s}\n${extra}---\nbody\n`;
const guardMd = (fm = {}, body = 'msg') => '---\n' + Object.entries(fm).map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.join(', ')}]` : v}\n`).join('') + '---\n' + body + '\n';
/** @param {string} bank @param {string} scope @param {string} id @param {{ fm?: Record<string, unknown>, body?: string, check?: string, fixtures?: Record<string, unknown> }} [opts] */
export const putGuard = (bank, scope, id, { fm = {}, body = 'msg', check, fixtures = {} } = {}) => {
  const dir = join(bank, 'guards', scope, id);
  mkdirSync(dir, { recursive: true });
  const decl = { id, behaviour: 'b of ' + id, effect: 'block', event: 'before-tool', source: 'user order', created: today(), 'match-tool': 'Bash', ...fm };
  writeFileSync(join(dir, 'GUARD.md'), guardMd(decl, body));
  if (check !== undefined) writeFileSync(join(dir, 'check.mjs'), check);
  for (const [name, obj] of Object.entries(fixtures)) {
    mkdirSync(join(dir, 'fixtures'), { recursive: true });
    writeFileSync(join(dir, 'fixtures', `${name}.json`), JSON.stringify(obj));
  }
  return dir;
};
export const putSignals = async (bank, project, recs, { sid = 'abcdef12', now = new Date() } = {}) => { const { appendSignal } = await import('./entity/guard-signal.mjs'); for (const r of recs) appendSignal(r, { bank, project, sid, now }); };

export const LOG = (extra = '') => `---\nsession: ${extra}\n---\nDone:\nx hello\nFailures:\nLessons:\nFacts:\n- a fact\nOpen:\n`;
export const stub = (sid, turns = 3, tools = 2) => `# Log stub (SessionEnd): session left no log\n\nsession: ${sid}\ntranscript: /tmp/missing-${sid}.jsonl\ncwd: /tmp\nbranch: main\nuser turns: ${turns}\ntool uses: ${tools}\nuser:\n- L1: hello\nCurator: triage\n`;
export const runDir = (bank, proj) => { const d = join(bank, '.cache/curate'), re = new RegExp(`-${proj.replace(/[.\\]/g, '\\$&')}(?:-\\d+)?$`), hits = readdirSync(d).filter(x => re.test(x)).sort((a, b) => statSync(join(d, b)).mtimeMs - statSync(join(d, a)).mtimeMs); return join(d, hits[0]); };
export const runId = out => out.match(/^run (\S+) /m)[1];

export const jl = (...o) => o.map(x => JSON.stringify(x)).join('\n') + '\n';
export const uMsg = (text, extra = {}) => ({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: typeof text === 'string' ? [{ type: 'text', text }] : text }, ...extra });
export const tUse = (name, input, id) => ({ type: 'assistant', timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id, name, input }] } });
export const tRes = (id, text) => ({ type: 'user', timestamp: '2026-01-01T00:00:01Z', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: text }] } });
export const stubIn = (bank, cwd, h) => spawnBank(['log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), input: JSON.stringify({ cwd, ...h }) });

let prepBankTmpl = '';
export function prepBank() {
  if (!prepBankTmpl) {
    const b = mkbank(), L = 'work/p/log/';
    put(b, L + '2026-01-01-0100-a.md', LOG('sess-a1'));
    put(b, L + '2026-01-01-0101-stub-aaaa1111.md', stub('sess-a1'));
    put(b, L + '2026-01-01-0200-b.md', LOG('sess-b2'));
    put(b, L + '2026-01-01-0300-c.md', LOG('cccc3333-ffff-0000'));
    put(b, L + '2026-01-01-0400-stub-dddd4444.md', stub('sess-d4', 1, 0));
    put(b, L + 'archive/2026-01-01-0500-done.md', `Done:\n`);
    put(b, L + '2026-01-01-0600-fresh.md', LOG('sess-f6'), 60);
    g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
    prepBankTmpl = b;
  }
  const b = tmp();
  copyTree(prepBankTmpl, b);
  return b;
}

export const putIn = (f, c) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, c); };
export const KN = (s = 'a note') => `---\nsource: src/a.ts\ncreated: 2026-01-01\nsummary: ${s}\n---\nbody\n`;

export const rep = (d, name, o = {}) => {
  const F = runFiles(d), mf = F.manifest;
  mkdirSync(dirname(mf), { recursive: true });
  let claims = o.claims;
  if (!claims) {
    const fIn = F.claimsGrepped;
    const fFact = F.claimsFact;
    const fDedupIn = join(d, 'dedup-in-fact.json');
    const src = existsSync(fIn) ? fIn : (existsSync(fFact) ? fFact : (existsSync(fDedupIn) ? fDedupIn : null));
    claims = src ? JSON.parse(readFileSync(src, 'utf8')).map(x => x.id) : [];
  }
  const entry = { target: 'p/note-one', status: 'updated', summary: 'adds note one', claims, ...o };
  let entries = [];
  if (existsSync(mf)) {
    try {
      entries = JSON.parse(readFileSync(mf, 'utf8'));
    } catch {}
  }
  const key = name || entry.target;
  const idx = entries.findIndex(e => e._name === key);
  const record = { ...entry, _name: key };
  if (idx >= 0) {
    entries[idx] = record;
  } else {
    entries.push(record);
  }
  writeFileSync(mf, JSON.stringify(entries, null, 1) + '\n');
};

let flowTmpl = null;
export function flow(pre, factLine) {
  const A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-c.md';
  if (!pre && (!factLine || !Object.keys(factLine).length)) {
    if (!flowTmpl) flowTmpl = buildFlow(() => {}, {});
    const b = tmp();
    copyTree(flowTmpl.b, b);
    return { b, id: flowTmpl.id, d: join(b, '.cache/curate', flowTmpl.id), A, B, C };
  }
  return buildFlow(pre ?? (() => {}), factLine ?? {});
}
function buildFlow(pre, factLine) {
  const b = prepBank(), A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-c.md';
  pre(b);
  const r = runT(b, 'curate', 'prep', '--project', 'p'), id = runId(r.stdout), d = runDir(b, 'p');
  putIn(runFiles(d).status, JSON.stringify({ state: 'ready', project: 'p', at: Date.now() }));
  const c = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'fact', scope: 'p', section: 's', ...o });
  mkdirSync(dirname(runFiles(d).extractOut(1)), { recursive: true });
  writeFileSync(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A), c(A, { line: factLine[A] ?? 9, scope: 'ghost' })], [B]: [c(B, { line: factLine[B] ?? 9, scope: 'ghost' })], [C]: [c(C, { line: factLine[C] ?? 9, scope: 'ghost' }), c(C, { label: 'lesson', scope: 'global' })] }));
  assert.equal(runT(b, 'curate', 'validate', '--run', id).status, 0);
  const lessons = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'));
  if (lessons.length) {
    mkdirSync(runFiles(d).draftDir, { recursive: true });
    writeFileSync(runFiles(d).drafts, JSON.stringify([
      { target: 'rules/global/c.md', skip: 'no-evidence', reason: 'lesson', decline_hint: 'rules/global/c.md', claims: lessons.map(x => x.id) }
    ], null, 1) + '\n');
  }
  return { b, id, d, A, B, C };
}

export const inHead = (b) => g(b, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n');

export const verify = (b, id) => runT(b, 'curate', 'verify', '--run', id);
export const commitC = (b, id) => {
  const ap = runFiles(join(b, '.cache/curate', id)).apply;
  if (!existsSync(ap)) {
    const mf = runFiles(join(b, '.cache/curate', id)).manifest;
    const notes = existsSync(mf) ? JSON.parse(readFileSync(mf, 'utf8')) : [];
    putIn(ap, JSON.stringify({ applied: notes.filter(e => e.status !== 'skip').map(e => ({ target: e.target, kind: 'note', status: e.status })), declined: [], vetoed: [] }));
  }
  return runT(b, 'curate', 'commit', '--run', id);
};

export const PROP_SEED = 1337;
export const PROP_ITERS = 200;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeRng(seed = PROP_SEED) {
  const next = mulberry32(seed);
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  const bool = (p = 0.5) => next() < p;
  const pick = arr => arr[int(0, arr.length - 1)];
  const str = (alphabet, minLen, maxLen) => {
    const len = int(minLen, maxLen);
    let out = '';
    for (let i = 0; i < len; i++) out += alphabet[int(0, alphabet.length - 1)];
    return out;
  };
  const shuffle = arr => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = int(0, i);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  return { seed, next, int, bool, pick, str, shuffle };
}

export function propMsg(seed, iter, input, detail) {
  return `SEED=${seed} iter=${iter} input=${JSON.stringify(input)} — ${detail}`;
}

const FM_KEY_HEAD = 'abcdefghijklmnopqrstuvwxyz';
const FM_KEY_TAIL = 'abcdefghijklmnopqrstuvwxyz0123456789-';
const FM_SAFE_EDGES = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.,:/';
const FM_SAFE_MID = FM_SAFE_EDGES + ' -+!?@#$%&*()áđé';

export function genFmKey(rng) {
  return rng.pick(FM_KEY_HEAD) + rng.str(FM_KEY_TAIL, 0, 10);
}

export function genFmScalar(rng) {
  if (rng.bool(0.1)) return '';
  const len = rng.int(1, 24);
  if (len === 1) return rng.pick(FM_SAFE_EDGES);
  return rng.pick(FM_SAFE_EDGES) + rng.str(FM_SAFE_MID, len - 2, len - 2) + rng.pick(FM_SAFE_EDGES);
}

export function genFmArray(rng) {
  const n = rng.int(1, 5);
  const itemAlpha = 'abcdefghijklmnopqrstuvwxyz0123456789-_';
  return Array.from({ length: n }, () => rng.str(itemAlpha, 1, 10));
}

export function genFmKv(rng, { minKeys = 1, maxKeys = 6 } = {}) {
  const n = rng.int(minKeys, maxKeys);
  const kv = {};
  while (Object.keys(kv).length < n) {
    kv[genFmKey(rng)] = genFmScalar(rng);
  }
  return kv;
}

export function genPlainBody(rng) {
  if (rng.bool(0.2)) return '';
  const lines = Array.from({ length: rng.int(1, 5) }, (_, i) => {
    const line = rng.str(FM_SAFE_MID, 0, 30);
    return i === 0 && line.startsWith('---') ? `x${line}` : line;
  });
  return lines.join('\n') + (rng.bool(0.5) ? '\n' : '');
}

const SHELL_WORD_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_./:-';
const SHELL_ARG_CHARS = SHELL_WORD_CHARS + " '\"\\$&|;<>?*\t";

/**
 * Quotes one argv element as a shell word, including `$'...'` ANSI-C quoting.
 */
export function quoteShellArg(rng, arg) {
  if (/^[A-Za-z0-9_./:-]+$/.test(arg) && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(arg) && !/^__HEREDOC_\d+__$/.test(arg)) {
    const mode = rng.int(0, 2);
    if (mode === 0) return arg;
    if (mode === 1) return `'${arg}'`;
    return `"${arg}"`;
  }
  if (!/['\n\r]/.test(arg) && rng.bool(0.5)) return `'${arg}'`;
  if (rng.bool(0.5)) {
    let out = "$'";
    for (const ch of arg) {
      if (ch === '\\') out += '\\\\';
      else if (ch === "'") out += "\\'";
      else if (ch === '\n') out += '\\n';
      else if (ch === '\r') out += '\\r';
      else if (ch === '\t') out += '\\t';
      else out += ch;
    }
    return `${out}'`;
  }
  let out = '"';
  for (const ch of arg) {
    if (ch === '\\' || ch === '"' || ch === '$' || ch === '`') out += `\\${ch}`;
    else out += ch;
  }
  return out + '"';
}

export function genShellArgv(rng, { minArgs = 1, maxArgs = 6 } = {}) {
  const cmd = rng.pick(['git', 'node', 'bank', 'echo', 'cat', 'rg']) + (rng.bool(0.3) ? rng.str('0123456789', 1, 2) : '');
  const n = rng.int(minArgs, maxArgs);
  const argv = [cmd];
  for (let i = 1; i < n; i++) {
    if (rng.bool(0.35)) {
      argv.push(`--${genFmKey(rng)}`);
    } else if (rng.bool(0.3)) {
      argv.push(`--${genFmKey(rng)}=${rng.str(SHELL_WORD_CHARS, 1, 10)}`);
    } else if (rng.bool(0.15)) {
      argv.push(`${rng.str(SHELL_WORD_CHARS, 0, 4)}'<<${rng.str('abcdefghijklmnopqrstuvwxyz', 1, 5)}`);
    } else {
      argv.push(rng.str(SHELL_ARG_CHARS, 1, 16));
    }
  }
  return argv;
}

export function genShellFlags(rng) {
  const n = rng.int(1, 4);
  const used = new Set();
  const flags = [];
  while (flags.length < n) {
    const name = `--${genFmKey(rng)}`;
    if (used.has(name)) continue;
    used.add(name);
    flags.push({
      name,
      value: rng.str(SHELL_WORD_CHARS, 1, 12),
      equalsStyle: rng.bool(0.5),
    });
  }
  return flags;
}

export function genShellHeredoc(rng) {
  const delim = `EOF_${rng.str('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 4, 8)}`;
  const stripTabs = rng.bool(0.3);
  const lineCount = rng.int(0, 5);
  const bodyLines = Array.from({ length: lineCount }, () => {
    const raw = rng.str(FM_SAFE_MID, 0, 28);
    return raw.trim() === delim ? `${raw}_x` : raw;
  });
  return {
    cmd: rng.pick(['cat', 'node', 'bank']),
    delim,
    stripTabs,
    body: bodyLines.join('\n'),
  };
}

export function genShellPipeline(rng) {
  const segCount = rng.int(1, 4);
  const ops = [';', '&&', '|', '||'];
  const segs = [];
  for (let i = 0; i < segCount; i++) {
    segs.push({
      argv: genShellArgv(rng, { minArgs: 1, maxArgs: 4 }),
      op: i === 0 ? '' : rng.pick(ops),
    });
  }
  return segs;
}

export function genProjectName(rng, { noTrailingDashNum = true } = {}) {
  const head = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_';
  const tail = head + '.-';
  let name = rng.pick(head) + rng.str(tail, 0, 14);
  if (noTrailingDashNum) name = name.replace(/-\d+$/, '-p');
  return name;
}

export function genTimestampDate(rng) {
  const minMs = Date.UTC(2000, 0, 1, 0, 0, 0);
  const maxMs = Date.UTC(2099, 11, 31, 23, 59, 59);
  return new Date(minMs + Math.floor(rng.next() * (maxMs - minMs)));
}

const SLUG_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -_.,!?/:#@áàảãạđĐêếôồơờ';

export function genSlugInput(rng) {
  if (rng.bool(0.1)) return '';
  if (rng.bool(0.1)) return rng.str('---___   !!!', 1, 12);
  return rng.str(SLUG_CHARS, 1, 90);
}

/** Polls `check` until it returns a truthy value; the ceiling is generous so a loaded host never fails a wait, a pass returns at once. @returns {Promise<any>} the truthy value, or the last falsy value at the ceiling */
export async function waitUntil(check, { timeoutMs = 30000, pollMs = 10 } = {}) {
  const end = Date.now() + timeoutMs;
  let v = await check();
  while (!v && Date.now() < end) {
    await new Promise(r => setTimeout(r, pollMs));
    v = await check();
  }
  return v;
}
