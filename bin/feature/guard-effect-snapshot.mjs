// Guard snapshot effect: copies matched files outside the bank before an action. Used by: bin/feature/guard-dispatch.mjs.
import { mkdirSync, statSync, lstatSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { cp, readdir, lstat, stat } from 'node:fs/promises';
import { join, isAbsolute, resolve } from 'node:path';
import { HOME } from '../infra/roots.mjs';

export const SNAPSHOT_RETENTION_DAYS = 14;
const DAY_MS = 864e5;
const validName = s => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(s);

const posInt = (name, dflt) => { const n = Number(process.env[name]); return Number.isInteger(n) && n > 0 ? n : dflt; };
export const maxSnapshotBytes = () => posInt('BANK_GUARD_SNAPSHOT_MAX_BYTES', 50 * 1024 * 1024);
export const maxSnapshotFiles = () => posInt('BANK_GUARD_SNAPSHOT_MAX_FILES', 2000);

export const snapshotRoot = () => process.env.BANK_GUARD_SNAPSHOT_DIR || join(HOME, '.cache', 'luna-bank', 'guard-snapshots');

async function measureSource(p, caps, acc = { files: 0, bytes: 0 }) {
  const st = await stat(p);
  if (st.isDirectory()) {
    const entries = await readdir(p);
    for (const e of entries) {
      await measureSource(join(p, e), caps, acc);
    }
  } else {
    acc.files += 1;
    acc.bytes += st.size;
    if (acc.files > caps.maxFiles) throw Object.assign(new Error('max files exceeded'), { code: 'ECAP_FILES' });
    if (acc.bytes > caps.maxBytes) throw Object.assign(new Error('max bytes exceeded'), { code: 'ECAP_BYTES' });
  }
  return acc;
}

function walkSize(p) {
  const st = lstatSync(p);
  if (st.isDirectory()) {
    let files = 0, bytes = 0;
    for (const e of readdirSync(p)) { const r = walkSize(join(p, e)); files += r.files; bytes += r.bytes; }
    return { files, bytes };
  }
  return { files: 1, bytes: st.size };
}

function makeStampDir(parent, now) {
  const base = (now instanceof Date ? now : new Date(now ?? Date.now())).toISOString().replace(/[:.]/g, '-');
  mkdirSync(parent, { recursive: true });
  for (let i = 0; ; i++) {
    const dir = join(parent, i === 0 ? base : `${base}-${i}`);
    try { mkdirSync(dir); return dir; }
    catch (e) { if (e && e.code === 'EEXIST') continue; throw e; }
  }
}

export function pruneSnapshots(now = new Date(), root = snapshotRoot()) {
  if (!existsSync(root)) return 0;
  const cutoff = (now instanceof Date ? now.getTime() : Number(now)) - SNAPSHOT_RETENTION_DAYS * DAY_MS;
  let removed = 0;
  for (const idEnt of readdirSync(root, { withFileTypes: true })) {
    if (!idEnt.isDirectory()) continue;
    const idDir = join(root, idEnt.name);
    for (const sidEnt of readdirSync(idDir, { withFileTypes: true })) {
      if (!sidEnt.isDirectory()) continue;
      const sidDir = join(idDir, sidEnt.name);
      if (statSync(sidDir).mtimeMs < cutoff) {
        rmSync(sidDir, { recursive: true, force: true });
        removed++;
      }
    }
    if (readdirSync(idDir).length === 0) rmSync(idDir, { recursive: true, force: true });
  }
  return removed;
}

export default async function perform(fire, ctx = {}) {
  const id = fire?.id, sid = ctx?.sid;
  if (!validName(id) || !validName(sid)) return { result: 'failed', dir: '', detail: 'bad-id' };
  const raw = fire?.paths;
  if (!Array.isArray(raw) || raw.length === 0) return { result: 'failed', dir: '', detail: 'no-paths' };
  const cwd = ctx.cwd || process.cwd();
  const sources = [];
  let missing = 0;
  for (const p of raw) {
    if (typeof p !== 'string' || !p) { missing++; continue; }
    const abs = isAbsolute(p) ? p : resolve(cwd, p);
    try { statSync(abs); sources.push(abs); }
    catch { missing++; }
  }
  if (sources.length === 0) return { result: 'failed', dir: '', detail: 'no-source' };
  const caps = { maxBytes: maxSnapshotBytes(), maxFiles: maxSnapshotFiles() };
  try {
    const acc = { files: 0, bytes: 0 };
    for (const src of sources) await measureSource(src, caps, acc);
  } catch (e) {
    if (e?.code === 'ECAP_BYTES') return { result: 'failed', dir: '', detail: 'cap:bytes' };
    if (e?.code === 'ECAP_FILES') return { result: 'failed', dir: '', detail: 'cap:files' };
    return { result: 'failed', dir: '', detail: 'measure' };
  }
  const root = snapshotRoot();
  let stampDir = '';
  try {
    stampDir = makeStampDir(join(root, id, sid), ctx.now);
    let files = 0, bytes = 0;
    for (const src of sources) {
      const dest = join(stampDir, src.replace(/^[\\/]+/, ''));
      mkdirSync(join(dest, '..'), { recursive: true });
      await cp(src, dest, { recursive: true, dereference: true });
      const s = walkSize(dest);
      files += s.files; bytes += s.bytes;
    }
    try { pruneSnapshots(ctx.now, root); } catch {}
    const out = { result: 'changed', dir: stampDir, files, bytes };
    if (missing > 0) out.detail = `missing:${missing}`;
    return out;
  } catch {
    return { result: 'failed', dir: '', detail: 'copy' };
  }
}
