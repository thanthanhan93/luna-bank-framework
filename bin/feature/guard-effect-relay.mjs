// Guard relay effect: holds a guard message in a per-session queue until the next prompt. Used by: bin/feature/guard-dispatch.mjs.
import { appendFileSync, renameSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { appendSignal, sidSafe } from '../entity/guard-signal.mjs';

export const RELAY_MESSAGE_MAX = 2000;
export const relayFile = sid => join(tmpdir(), 'bank-guard-relay-' + sidSafe(sid));

const clip = s => { const c = s.slice(0, RELAY_MESSAGE_MAX); return /[\ud800-\udbff]$/.test(c) ? c.slice(0, -1) : c; };
const isText = s => typeof s === 'string' && s.trim() !== '';
let n = 0;

export default async function perform(fire, ctx) {
  if (!fire || typeof fire !== 'object') return { result: 'failed', detail: 'bad-fire' };
  if (!isText(fire.id)) return { result: 'failed', detail: 'no-id' };
  if (!isText(fire.message)) return { result: 'failed', detail: 'no-message' };
  const sid = ctx?.sid;
  if (!sidSafe(sid)) return { result: 'failed', detail: 'no-sid' };
  const version = String(fire.version ?? '');
  try {
    appendFileSync(relayFile(sid), JSON.stringify({ id: fire.id, message: clip(fire.message), version }) + '\n', { mode: 0o600 });
  } catch { return { result: 'failed', detail: 'write' }; }
  if (ctx.bank) appendSignal({ guard: fire.id, version, kind: 'pending', effect: 'relay' }, { bank: ctx.bank, project: ctx.project, sid, now: ctx.now });
  return { result: 'pending' };
}

export function drain(sid, { bank, project, now = new Date() } = {}) {
  if (!sidSafe(sid)) return [];
  const file = relayFile(sid);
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
  if (bank) for (const e of entries.values()) appendSignal({ guard: e.id, version: e.version, kind: 'delivered', effect: 'relay' }, { bank, project, sid, now });
  return [...entries.values()].map(({ id, message }) => ({ id, message }));
}
