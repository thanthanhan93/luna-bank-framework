// Count correction lines per log month.
import { perLogMonth } from '../measure-kit.mjs';

export default {
  id: 'corrects-lines-per-month', combine: 'recompute', row: 'bank-memory / Not misled',
  inputs: { kinds: {}, forever: ['bank-tree'] }, window: { days: [0, 0] }, unit: 'lines', current: true,
  /** @param {Record<string, unknown>} _rows @param {{ forever: Record<string, any> }} ctx */
  compute: (_rows, { forever }) => perLogMonth(forever['bank-tree'], (/** @type {string} */ text) => text.split('\n').filter(line => line.startsWith('- CORRECTS ')).length, 'lines', ['harm']),
  cases: [{ now: 0, rows: {}, forever: { 'bank-tree': { logs: [{ name: 'a.md', date: '2026-11-01', platform: 'unknown', text: '- CORRECTS knowledge/p/a.md: wrong\n' }, { name: 'b.md', date: '2026-12-01', platform: 'opencode', text: '- CORRECTS knowledge/p/b.md: wrong\n' }], stubs: [{ platform: 'opencode', writes: ['a.md'] }] } }, expected: [{ id: 'corrects-lines-per-month.2026-11', period: 'days-0-0', value: 1, n: 1, unit: 'lines', missing: ['harm', 'pi'] }, { id: 'corrects-lines-per-month.2026-12', period: 'days-0-0', value: 1, n: 1, unit: 'lines', missing: ['harm'] }, { id: 'corrects-lines-per-month.2026-11.opencode', period: 'days-0-0', value: 1, n: 1, unit: 'lines', missing: ['harm', 'pi'] }, { id: 'corrects-lines-per-month.2026-12.opencode', period: 'days-0-0', value: 1, n: 1, unit: 'lines', missing: ['harm'] }] }],
};
