// Count recorded failures and lessons per log month.
import { section } from '../../../entity/log.mjs';
import { perLogMonth } from '../measure-kit.mjs';

const mistakes = text => ['Failures', 'Lessons'].flatMap(h => section(text, h).split('\n')).filter(line => /^- /.test(line) && !/^- none\b/i.test(line.trim())).length;

export default {
  id: 'recorded-mistakes', row: 'bank-memory / No repeated mistakes',
  inputs: { kinds: {}, forever: ['bank-tree'] }, window: { days: [0, 0] }, unit: 'count', current: true,
  compute: (_rows, { forever }) => perLogMonth(forever['bank-tree'], mistakes, 'count', ['recurrence', 'pi']),
  cases: [{ now: 0, rows: {}, forever: { 'bank-tree': { logs: [{ name: 'a.md', date: '2026-11-01', platform: 'unknown', text: 'Failures:\n- broke\n- none\nLessons:\n- learned\n' }], stubs: [{ platform: 'opencode', writes: ['a.md'] }] } }, expected: [{ id: 'recorded-mistakes.2026-11', period: 'days-0-0', value: 2, n: 1, unit: 'count', missing: ['recurrence', 'pi'] }, { id: 'recorded-mistakes.2026-11.opencode', period: 'days-0-0', value: 2, n: 1, unit: 'count', missing: ['recurrence', 'pi'] }] }],
};
