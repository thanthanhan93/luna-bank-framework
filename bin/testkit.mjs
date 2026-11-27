// Shared test helpers. Not a *.test.mjs file and not under test/, so `node --test` does not run it.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, utimesSync, readdirSync, statSync, lstatSync, rmSync, existsSync, copyFileSync, readlinkSync, symlinkSync, chmodSync, accessSync, constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { after } from 'node:test';
import { today } from './infra/time.mjs';
import { runFiles } from './entity/run.mjs';

export const SCRIPT = new URL('./bank.mjs', import.meta.url).pathname;
export const PSTACK_PIN = readFileSync(new URL('../prompts/pstack/version', import.meta.url), 'utf8').trim();
// Raise infra/git.mjs git() timeout (default 2000ms) so tests do not flake under load.
process.env.BANK_GIT_TIMEOUT_MS ??= '60000';
// Same for the opencode adapter's bank() spawn (default 5s): node startup under CPU load must not time out the system prompt tests.
process.env.BANK_ADAPTER_TIMEOUT_MS ??= '60000';
// Same for guard fixture runs (default 2s): node start under load must not read as a timeout.
process.env.BANK_GUARD_CHECK_TIMEOUT_MS ??= '60000';
// Runtime check.mjs runs get 75% of the dispatch deadline (default 4000ms), not the fixture timeout above: raise it too.
process.env.BANK_GUARD_DISPATCH_TIMEOUT_MS ??= '60000';
// Deadline for a test that must see a check.mjs timeout land before the dispatch deadline; the check gets 75% of it.
export const GUARD_DEADLINE_MS = process.env.BANK_TEST_GUARD_DEADLINE_MS ?? '4000';
// No test reads or writes the user's real bank, opencode or agy store: default to missing paths; a test that needs a store passes its own.
process.env.MEMORY_BANK = '/nonexistent/bank-test-memory-bank';
process.env.BANK_OPENCODE_DB ??= '/nonexistent/bank-test-opencode.db';
process.env.BANK_AGY_DIR ??= '/nonexistent/bank-test-agy';
// Tests assert the default context warn threshold (185k); a user's shell may raise it to silence the hook.
delete process.env.BANK_CTX_WARN_TOKENS;
// Tests running inside an Orca worker terminal must not inherit the outer session's handle or launch marker unless a test sets them explicitly.
delete process.env.ORCA_TERMINAL_HANDLE;
delete process.env.ORCA_AGENT_LAUNCH;
// Teardown: every tmp() dir is removed after the importing test file's run.
const made = [];
export const tmp = (prefix = 'bank-t-') => { const d = realpathSync(mkdtempSync(join(tmpdir(), prefix))); made.push(d); return d; };
after(() => { for (const d of made) try { rmSync(d, { recursive: true, force: true }); } catch {} });
// mkput(age): put() writes a file and sets its mtime to `age` seconds ago (default per factory); put(..., age) overrides.
export const mkput = defAge => (root, rel, s, age = defAge) => { const f = join(root, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, s); const t = Date.now() / 1000 - age; utimesSync(f, t, t); };
export const put = mkput(2 * 3600);
export const g = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' });
import { runInProc } from '../tools/inproc.mjs';
export const run = (bank, cwd, ...a) => spawnBank(a, { env: { ...process.env, MEMORY_BANK: bank }, cwd });
export const runT = (bank, ...a) => run(bank, tmp(), ...a); // cwd = fresh tmp dir
// spawnBank(args, opts): drop-in for `spawnSync('node', [SCRIPT, ...args], opts)` with opts { env, cwd, input }: runs in a worker (see tools/inproc.mjs) unless BANK_TEST_SPAWN is set; same result shape (status, stdout, stderr).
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
// setup/uninstall tests: run bank.mjs with a controlled HOME/PATH (no MEMORY_BANK); `extra` env wins.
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
// guard fixtures: guardMd renders a GUARD.md; putGuard writes guards/<scope>/<id>/ by hand; putSignals (async) appends through the real signal writer.
const guardMd = (fm = {}, body = 'msg') => '---\n' + Object.entries(fm).map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.join(', ')}]` : v}\n`).join('') + '---\n' + body + '\n';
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
// Loads the writer lazily: entity/guard-signal.mjs imports infra/roots.mjs, which pins BANK from MEMORY_BANK at first import, and tests set that env after importing testkit.
export const putSignals = async (bank, project, recs, { sid = 'abcdef12', now = new Date() } = {}) => { const { appendSignal } = await import('./entity/guard-signal.mjs'); for (const r of recs) appendSignal(r, { bank, project, sid, now }); };

export const LOG = (extra = '') => `---\nsession: ${extra}\n---\nDone:\nx hello\nFailures:\nLessons:\nFacts:\n- a fact\nOpen:\n`;
export const stub = (sid, turns = 3, tools = 2) => `# Log stub (SessionEnd): session left no log\n\nsession: ${sid}\ntranscript: /tmp/missing-${sid}.jsonl\ncwd: /tmp\nbranch: main\nuser turns: ${turns}\ntool uses: ${tools}\nuser:\n- L1: hello\nCurator: triage\n`;
// Newest run dir for proj, by dir mtime. Run ids are `<stamp>-<proj>` or `<stamp>-<proj>-<n>`
// (uniquified in prep), so match both shapes; mtime order beats unsorted readdir's first match.
export const runDir = (bank, proj) => { const d = join(bank, '.cache/curate'), re = new RegExp(`-${proj.replace(/[.\\]/g, '\\$&')}(?:-\\d+)?$`), hits = readdirSync(d).filter(x => re.test(x)).sort((a, b) => statSync(join(d, b)).mtimeMs - statSync(join(d, a)).mtimeMs); return join(d, hits[0]); };
export const runId = out => out.match(/^run (\S+) /m)[1];

// transcript builders
export const jl = (...o) => o.map(x => JSON.stringify(x)).join('\n') + '\n';
export const uMsg = (text, extra = {}) => ({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: typeof text === 'string' ? [{ type: 'text', text }] : text }, ...extra });
export const tUse = (name, input, id) => ({ type: 'assistant', timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id, name, input }] } });
export const tRes = (id, text) => ({ type: 'user', timestamp: '2026-01-01T00:00:01Z', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: text }] } });
export const stubIn = (bank, cwd, h) => spawnBank(['log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), input: JSON.stringify({ cwd, ...h }) });

// curate fixtures
let prepBankTmpl = '';
export function prepBank() {
  if (!prepBankTmpl) {
    const b = mkbank(), L = 'work/p/log/';
    put(b, L + '2026-01-01-0100-a.md', LOG('sess-a1'));
    put(b, L + '2026-01-01-0101-stub-aaaa1111.md', stub('sess-a1'));
    put(b, L + '2026-01-01-0200-b.md', LOG('sess-b2'));
    put(b, L + '2026-01-01-0300-c.md', LOG('cccc3333-ffff-0000'));
    put(b, L + '2026-01-01-0400-stub-dddd4444.md', stub('sess-d4', 1, 0));          // noise
    put(b, L + 'archive/2026-01-01-0500-done.md', `Done:\n`);
    put(b, L + '2026-01-01-0600-fresh.md', LOG('sess-f6'), 60);                      // fresh: skipped
    g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
    prepBankTmpl = b;
  }
  const b = tmp();
  copyTree(prepBankTmpl, b);
  return b;
}

export const putIn = (f, c) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, c); }; // write a file, creating its step folder
export const KN = (s = 'a note') => `---\nsource: src/a.ts\ncreated: 2026-01-01\nsummary: ${s}\n---\nbody\n`;

// writer report, single manifest or entry; override fields via o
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
  const entry = { target: 'p/note-one', status: 'new', summary: 'adds note one', claims, ...o };
  let entries = [];
  if (existsSync(mf)) {
    try {
      entries = JSON.parse(readFileSync(mf, 'utf8'));
    } catch {}
  }
  // Update or append by report name (if provided) or target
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
export function flow(pre, factLine) { // prep + valid batch (fact, lesson, drop) -> validated run; pre(b) runs before prep (baseline state); factLine[log] = line of that log's fact when it is not 9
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
export const commitC = (b, id) => runT(b, 'curate', 'commit', '--run', id);
