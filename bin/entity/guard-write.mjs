// Owns how a guard folder is written and what a declaration must satisfy to be written; add and edit share it. Used by: bin/feature/guard-add.mjs.
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, renameSync, rmSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { SECRETS } from '../infra/secrets.mjs';
import { today } from '../infra/time.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { cacheRoot, ensureCache } from './cache.mjs';
import { GUARD_FILE, CHECK_FILE, GUARD_ID_RE, GUARD_ID_MAX, readGuards, declVersion, guardsDir } from './guard.mjs';
import { guardProblems } from './guard-lint.mjs';

const SCOPE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const FIXTURE_RE = /^[a-z\d][a-z\d-]*$/;
const CTRL = /[\u0000-\u001f\u007f]/;
const QUOTED = /^(["']).*\1$/s;
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (code, message, extra = {}) => Object.assign(new Error(message), { code }, extra);

function checkWitnessLine(line) {
  const s = String(line ?? '').trim();
  if (!s) return 'empty';
  if (/CORRECTS/.test(s)) return 'corrects';
  if (/^user order\b/i.test(s)) return 'ok';
  if (/^(Lessons|Failures):/.test(s) && /["“]/.test(s)) return 'ok';
  return 'not-witness';
}

// '' = ok, else the problem text. source is a string or a list of lines.
export function witnessProblem(source) {
  if (Array.isArray(source)) {
    if (!source.length) return 'source is empty';
    const joined = source.map(x => String(x ?? '')).join(' ').trim();
    if (!joined) return 'source is empty';
    const verdicts = source.map(checkWitnessLine);
    if (verdicts.includes('corrects')) return 'a CORRECTS line is not a witness';
    if (verdicts.includes('ok')) return '';
    return witnessProblem(joined);
  }
  const s = String(source ?? '').trim();
  if (!s) return 'source is empty';
  if (/^user order\b/i.test(s)) return '';
  if (/CORRECTS/.test(s)) return 'a CORRECTS line is not a witness';
  if (/^(Lessons|Failures):/.test(s) && /["“]/.test(s)) return '';
  return 'source must be a user order or a Lessons:/Failures: line with a user quote';
}

// One scalar value as the text that `parse` reads back unchanged; { bad } names the reason, never the value.
function scalar(v) {
  const s = String(v);
  if (CTRL.test(s)) return { bad: 'control character (newline, tab) in a value' };
  if (s !== s.trim()) return { bad: 'surrounding whitespace' };
  if (/^["']/.test(s) && s.includes('"') && s.includes("'")) return { bad: 'starts with a quote and holds both quote kinds' };
  if (QUOTED.test(s)) return { text: s[0] === '"' ? `'${s}'` : `"${s}"` };
  if (/^\[.*\]$/.test(s)) {
    if (!s.includes('"')) return { text: `"${s}"` };
    if (!s.includes("'")) return { text: `'${s}'` };
    return { bad: 'looks like a list and holds both quote kinds' };
  }
  return { text: s };
}

function listText(items) {
  const out = [];
  for (const it of items) {
    if (!['string', 'number', 'boolean'].includes(typeof it)) return { bad: 'list item is not a string' };
    const s = String(it);
    if (CTRL.test(s)) return { bad: 'control character in a list item' };
    if (!s || s !== s.trim()) return { bad: 'list item is empty or has surrounding whitespace' };
    if (s.includes(',')) return { bad: 'list item holds a comma' };
    if (QUOTED.test(s)) return { bad: 'list item starts and ends with a quote' };
    out.push(s);
  }
  return { text: `[${out.join(', ')}]` };
}

// fm (flat object) -> lines without the --- fences; bad entries read `fm.<key>: <reason>`, never the value.
export function renderFm(fm) {
  const lines = [], bad = [];
  for (const [k, v] of Object.entries(fm ?? {})) {
    if (!/^[\w-]+$/.test(k)) { bad.push(`fm.${k}: key must be letters, digits, _ or -`); continue; }
    let r;
    if (Array.isArray(v)) r = listText(v);
    else if (['string', 'number', 'boolean'].includes(typeof v)) r = scalar(v);
    else r = { bad: 'value must be a string, number, boolean or list' };
    if (r.bad) bad.push(`fm.${k}: ${r.bad}`); else lines.push(`${k}: ${r.text}`);
  }
  return { text: lines.join('\n'), bad };
}

export const guardText = decl => `---\n${renderFm(decl.fm).text}\n---\n${String(decl.body ?? '').replace(/\s+$/, '')}\n`;

// created defaults to today; one helper so the text and the checks see the same object. Never mutates the caller's.
const withDefaults = decl => {
  const fm = isObj(decl.fm) ? { ...decl.fm } : decl.fm;
  if (isObj(fm)) fm.created ??= today();
  return { ...decl, fm };
};

// Pure check of a declaration: bad refuses the write, warn is shown. Includes the lint of guard-lint.mjs.
export function declProblems(input) {
  const decl = withDefaults(input), bad = [], warn = [];
  const { id, scope, fm, body, fixtures } = decl;
  let pathOk = true;
  if (typeof id !== 'string' || !GUARD_ID_RE.test(id) || id.length > GUARD_ID_MAX) { bad.push(`id must be a slug (lowercase letters, digits, single hyphens) of at most ${GUARD_ID_MAX} characters`); pathOk = false; }
  if (typeof scope !== 'string' || !SCOPE_RE.test(scope)) { bad.push('scope must be letters, digits, ., _ or -, starting with a letter or digit'); pathOk = false; }
  if (!isObj(fm)) return { bad: [...bad, 'fm must be an object'], warn };
  const w = witnessProblem(fm.source);
  if (w) bad.push(`source: ${w}`);
  bad.push(...renderFm(fm).bad);
  if (typeof body !== 'string' || !body.trim()) bad.push('body is empty: the message is required');
  if (decl.check != null && typeof decl.check !== 'string') bad.push('check must be a string');

  if (!Array.isArray(fixtures)) bad.push('fixtures must be a list');
  else {
    const seen = new Set();
    let fires = 0, passes = 0;
    fixtures.forEach((f, i) => {
      if (!isObj(f)) { bad.push(`fixture #${i + 1} must be an object`); return; }
      const name = typeof f.name === 'string' && FIXTURE_RE.test(f.name) ? f.name : '';
      if (!name) bad.push(`fixture #${i + 1}: name must match ${FIXTURE_RE}`);
      else if (seen.has(name)) bad.push(`fixture ${name}: duplicate name`);
      else seen.add(name);
      const tag = name ? `fixture ${name}` : `fixture #${i + 1}`;
      if (f.expect === 'fire') fires++; else if (f.expect === 'pass') passes++; else bad.push(`${tag}: expect must be fire or pass`);
      if (f.env !== undefined) {
        if (!isObj(f.env) || Object.values(f.env).some(v => typeof v !== 'string')) {
          bad.push(`${tag}: env must be an object of string values`);
        }
      }
      if (!isObj(f.event)) { bad.push(`${tag}: event must be an object`); return; }
      const text = JSON.stringify(f.event);
      const texts = [text, text.replace(/\\"/g, '"')];
      for (const [label, re] of SECRETS) if (texts.some(t => re.test(t))) bad.push(`${tag}: secret-shaped value (${label}); use a placeholder`);
    });
    if (!fires) bad.push('fixtures need one with expect fire');
    if (!passes) bad.push('fixtures need one with expect pass');
  }

  if (pathOk) {
    const hasCheck = typeof decl.check === 'string' && decl.check.trim() !== '';
    const lint = guardProblems(`guards/${scope}/${id}`, fm, body, hasCheck);
    bad.push(...lint.bad); warn.push(...lint.warn);
  }
  return { bad, warn };
}

const DEFAULT_LOCK_MS = 10 * 60 * 1000;
const lockStaleMs = () => Number(process.env.BANK_GUARD_LOCK_MS) || DEFAULT_LOCK_MS;

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code !== 'ESRCH';
  }
}

function acquireGuardLock(bank, id) {
  const locksDir = join(guardsDir(bank), '.locks');
  mkdirSync(locksDir, { recursive: true });
  const lockPath = join(locksDir, id);
  const pidFile = join(lockPath, 'pid');
  const staleMs = lockStaleMs();
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      mkdirSync(lockPath);
      try { writeFileSync(pidFile, String(process.pid)); } catch {}
      return lockPath;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try {
        let dead = false;
        try {
          const ownerPid = parseInt(readFileSync(pidFile, 'utf8').trim(), 10);
          if (Number.isInteger(ownerPid) && !isPidAlive(ownerPid)) dead = true;
        } catch {}
        const age = Date.now() - statSync(lockPath).mtimeMs;
        if (dead || age > staleMs) {
          rmSync(lockPath, { recursive: true, force: true });
          continue;
        }
      } catch {
        continue;
      }
      return null;
    }
  }
  return null;
}

export async function writeGuard(input, { bank = BANK, exclusive, verify } = {}) {
  const decl = withDefaults(input);
  if (declProblems(decl).bad.length) throw fail('EFM', 'declaration has problems');
  const { id, scope } = decl;
  const final = join(guardsDir(bank), scope, id);
  if (!exclusive && !existsSync(final)) throw fail('ENOENT', `no guard ${id} in ${scope}`);

  let lockPath = null;
  if (exclusive) {
    lockPath = acquireGuardLock(bank, id);
    if (!lockPath) throw fail('EEXIST', `${id} exists`);
  }

  try {
    if (exclusive) {
      if (readGuards(bank).some(g => g.id === id) || existsSync(final)) throw fail('EEXIST', `${id} exists`);
    }
    ensureCache(bank);
    const staging = join(cacheRoot(bank), 'guard-staging');
    mkdirSync(staging, { recursive: true });
    const stage = mkdtempSync(join(staging, id + '.'));
    try {
      const text = guardText(decl), version = declVersion(text);
      writeFileSync(join(stage, GUARD_FILE), text);
      if (typeof decl.check === 'string' && decl.check.trim() !== '') writeFileSync(join(stage, CHECK_FILE), decl.check);
      mkdirSync(join(stage, 'fixtures'));
      for (const f of decl.fixtures) {
        const fxData = { expect: f.expect, event: f.event, ...(f.env ? { env: f.env } : {}) };
        writeFileSync(join(stage, 'fixtures', `${f.name}.json`), JSON.stringify(fxData, null, 1) + '\n');
      }
      const parsed = parse(text);
      const problems = (await verify?.({ id, scope, dir: stage, fm: parsed.fm, body: parsed.body, version })) ?? [];
      if (problems.length) throw fail('EVERIFY', 'verify failed', { problems });
      mkdirSync(dirname(final), { recursive: true });
      if (exclusive) {
        // A directory rename onto a non-empty directory fails: the loser of a race ends here.
        try { renameSync(stage, final); }
        catch (e) { throw ['ENOTEMPTY', 'EEXIST'].includes(e?.code) ? Object.assign(e, { code: 'EEXIST' }) : e; }
      } else {
        const old = stage + '.old';
        renameSync(final, old);
        try { renameSync(stage, final); } catch (e) { renameSync(old, final); throw e; }
        rmSync(old, { recursive: true, force: true });
      }
      return { dir: final, version };
    } catch (e) {
      rmSync(stage, { recursive: true, force: true });
      throw e;
    }
  } finally {
    if (lockPath) {
      rmSync(lockPath, { recursive: true, force: true });
    }
  }
}

// Gate for writeGuard's verify: [] when the fixtures pass, else one line per failed fixture.
export const gateOf = runFixtures => async guard => {
  try {
    const r = await runFixtures(guard);
    return r.pass ? [] : r.failed.map(n => `fixture ${n} failed`);
  } catch (e) { return [`fixtures could not run: ${e?.message ?? e}`]; }
};

export function storedParts(dir) {
  const checkFile = join(dir, CHECK_FILE);
  const check = existsSync(checkFile) ? readFileSync(checkFile, 'utf8') : undefined;
  const fdir = join(dir, 'fixtures');
  const names = existsSync(fdir) ? readdirSync(fdir).filter(n => n.endsWith('.json')).sort() : [];
  const fixtures = names.map(n => {
    const { expect, event, env } = JSON.parse(readFileSync(join(fdir, n), 'utf8'));
    return { name: n.slice(0, -5), expect, event, ...(env ? { env } : {}) };
  });
  return { check, fixtures };
}

const DECL_KEYS = ['scope', 'id', 'fm', 'body', 'fixtures', 'check', 'registration', 'restore'];

export function readDeclFile(path, { edit = false } = {}) {
  let decl;
  try { decl = JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, '')); }
  catch (e) { return { error: `${path}: cannot read declaration (${e.code || 'invalid JSON'})` }; }
  if (!isObj(decl)) return { error: `${path}: declaration must be a JSON object` };
  const extra = Object.keys(decl).filter(k => !DECL_KEYS.includes(k));
  if (extra.length) return { error: `${path}: unknown key ${extra.join(', ')}` };
  for (const k of ['scope', 'id', 'fm', 'body', ...(edit ? [] : ['fixtures'])]) if (decl[k] === undefined) return { error: `${path}: missing key ${k}` };
  if (decl.check === null && !edit) return { error: `${path}: check must be a string` };
  return { decl };
}
