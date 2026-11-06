// Guard inject effect: holds a guard message in a per-session queue until the next prompt. Absorbs the former relay effect (proposal §5.3). Used by: bin/feature/guard-dispatch.mjs.
import { appendFileSync, renameSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { appendSignal, sidSafe } from '../entity/guard-signal.mjs';

export const INJECT_MESSAGE_MAX = 2000;
export const injectFile = sid => join(tmpdir(), 'bank-guard-inject-' + sidSafe(sid));

const clip = s => { const c = s.slice(0, INJECT_MESSAGE_MAX); return /[\ud800-\udbff]$/.test(c) ? c.slice(0, -1) : c; };
const isText = s => typeof s === 'string' && s.trim() !== '';
let n = 0;

export default async function enqueue(fire, ctx) {
  if (!fire || typeof fire !== 'object') return { result: 'failed', detail: 'bad-fire' };
  if (!isText(fire.id)) return { result: 'failed', detail: 'no-id' };
  if (!isText(fire.message)) return { result: 'failed', detail: 'no-message' };
  const sid = ctx?.sid;
  if (!sidSafe(sid)) return { result: 'failed', detail: 'no-sid' };
  const version = String(fire.version ?? '');
  try {
    appendFileSync(injectFile(sid), JSON.stringify({ id: fire.id, message: clip(fire.message), version }) + '\n', { mode: 0o600 });
  } catch { return { result: 'failed', detail: 'write' }; }
  if (ctx.bank) appendSignal({ guard: fire.id, version, kind: 'pending', effect: 'inject' }, { bank: ctx.bank, project: ctx.project, sid, now: ctx.now });
  return { result: 'pending' };
}

export function drain(sid, { bank, project, now = new Date() } = {}) {
  if (!sidSafe(sid)) return [];
  const file = injectFile(sid);
  const moved = `${file}.${process.pid}.${++n}`;
  try { renameSync(file, moved); } catch { return []; }
  const entries = new Map();
  try {
    for (const line of readFileSync(moved, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      if (!o || typeof o !== 'object' || Array.isArray(o) || !isText(o.id) || !isText(o.message)) continue;
      entries.set(o.id, { id: o.id, message: o.message, version: String(o.version ?? '') });
    }
  } catch { return []; } finally { rmSync(moved, { force: true }); }
  if (bank) for (const e of entries.values()) appendSignal({ guard: e.id, version: e.version, kind: 'delivered', effect: 'inject' }, { bank, project, sid, now });
  return [...entries.values()].map(({ id, message }) => ({ id, message }));
}
