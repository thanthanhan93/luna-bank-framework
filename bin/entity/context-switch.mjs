// Context switch entity: the one owner of which SessionStart outputs the user turned off (`bank context off|on`). State is one file in the bank cache, one name per line; a missing file means all on.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cacheRoot, initCacheDir } from './cache.mjs';
import { CONTEXT_LAYERS } from './layers.mjs';

export const SWITCHABLE = [...CONTEXT_LAYERS.map(l => l.context)];
export const SUBAGENT_SWITCHABLE = SWITCHABLE.filter(n => n === 'rules' || n === 'skills');
/** @param {string} group */
const groupNames = group => group === 'subagent' ? SUBAGENT_SWITCHABLE : SWITCHABLE;
/** @param {string} bank @param {string} group */
const file = (bank, group) => join(cacheRoot(bank), group === 'subagent' ? 'context-off-subagent' : 'context-off');

/** @param {string} bank @param {string} [group] */
export function offSet(bank, group = 'main') {
  try { return new Set(readFileSync(file(bank, group), 'utf8').split('\n').filter(n => groupNames(group).includes(n))); } catch { return new Set(); }
}
/** @param {string} bank @param {string} sub @param {string} [group] */
export const isOff = (bank, sub, group = 'main') => offSet(bank, group).has(sub);

/** @param {string} bank @param {string[]} names @param {boolean} off @param {string} [group] */
export function setOff(bank, names, off, group = 'main') {
  const cur = offSet(bank, group);
  for (const n of names) off ? cur.add(n) : cur.delete(n);
  initCacheDir(bank);
  const list = groupNames(group).filter(n => cur.has(n));
  writeFileSync(file(bank, group), list.map(n => n + '\n').join(''));
  return list;
}
