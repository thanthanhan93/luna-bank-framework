// Count recorded failures and lessons per log month.
import { section } from '../../../entity/log.mjs';
import { perLogMonth } from '../measure-kit.mjs';

/** @param {string} text */
const mistakes = text => ['Failures', 'Lessons'].flatMap(h => section(text, h).split('\n')).filter(line => /^- /.test(line) && !/^- none\b/i.test(line.trim())).length;

export default {
  id: 'recorded-mistakes', combine: 'recompute', row: 'bank-memory / No repeated mistakes',
  inputs: { kinds: {}, forever: ['bank-tree'] }, window: { days: [0, 0] }, unit: 'count', current: true,
  /** @param {Record<string, unknown>} _rows @param {{ forever: Record<string, any> }} ctx */
  compute: (_rows, { forever }) => perLogMonth(forever['bank-tree'], mistakes, 'count', ['recurrence']),
  cases: [{ now: 0, rows: {}, forever: { 'bank-tree': { logs: [{ name: 'a.md', date: '2026-11-01', platform: 'unknown', text: 'Failures:\n- broke\n- none\nLessons:\n- learned\n' }, { name: 'b.md', date: '2026-12-01', platform: 'opencode', text: 'Failures:\n- broke\n' }], stubs: [{ platform: 'opencode', writes: ['a.md'] }] } }, expected: [{ id: 'recorded-mistakes.2026-11', period: 'days-0-0', value: 2, n: 1, unit: 'count', missing: ['recurrence', 'pi'] }, { id: 'recorded-mistakes.2026-12', period: 'days-0-0', value: 1, n: 1, unit: 'count', missing: ['recurrence'] }, { id: 'recorded-mistakes.2026-11.opencode', period: 'days-0-0', value: 2, n: 1, unit: 'count', missing: ['recurrence', 'pi'] }, { id: 'recorded-mistakes.2026-12.opencode', period: 'days-0-0', value: 1, n: 1, unit: 'count', missing: ['recurrence'] }] }],
};
