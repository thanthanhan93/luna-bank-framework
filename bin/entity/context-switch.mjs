// Context switch entity: the one owner of which SessionStart outputs the user turned off (`bank context off|on`). State is one file in the bank cache, one name per line; a missing file means all on.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cacheRoot, ensureCache } from './cache.mjs';
import { CONTEXT_LAYERS } from './layers.mjs';

export const SWITCHABLE = [...CONTEXT_LAYERS.map(l => l.context), 'works']; // rules, index, skills, works; glossary and protocol stay always on
const file = bank => join(cacheRoot(bank), 'context-off');

export function offSet(bank) {
  try { return new Set(readFileSync(file(bank), 'utf8').split('\n').filter(n => SWITCHABLE.includes(n))); } catch { return new Set(); }
}
export const isOff = (bank, sub) => offSet(bank).has(sub);

// Turn names off (off = true) or on; returns the new off list in SWITCHABLE order.
export function setOff(bank, names, off) {
  const cur = offSet(bank);
  for (const n of names) off ? cur.add(n) : cur.delete(n);
  ensureCache(bank);
  const list = SWITCHABLE.filter(n => cur.has(n));
  writeFileSync(file(bank), list.map(n => n + '\n').join(''));
  return list;
}
