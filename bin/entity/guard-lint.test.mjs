import test from 'node:test';
import assert from 'node:assert/strict';
import { EVENTS, EFFECTS, CLIS } from './guard.mjs';
import { guardProblems, effectPath } from './guard-lint.mjs';
import { today } from '../infra/time.mjs';

const R = 'guards/global/no-force-push';
const ok = (o = {}) => ({ id: 'no-force-push', behaviour: 'no force push', fact: 'push command', parent: 'bug', source: 'user order', created: today(), event: 'before-tool', effect: 'block', 'match-command': 'git push .*--force', ...o });
const P = (fm, body = 'Do not force push.\n', hasCheck = false) => guardProblems(R, fm, body, hasCheck);
const noMatch = o => { const fm = ok(o); delete fm['match-command']; return fm; };

test('guardProblems: a complete block guard has no bad and no warn', () => {
  assert.deepEqual(P(ok()), { bad: [], warn: [] });
});

test('guardProblems: no frontmatter is one problem and nothing else', () => {
  assert.deepEqual(P(null), { bad: [`${R}: missing frontmatter`], warn: [] });
});

test('guardProblems: each missing field is named in table order', () => {
  const fields = ['id', 'behaviour', 'fact', 'parent', 'source', 'created', 'event', 'effect'];
  assert.deepEqual(P({}).bad.slice(0, 8), fields.map(f => `${R}: missing frontmatter field '${f}'`));
});

test('guardProblems: id must equal the folder name, be a slug and fit the length cap', () => {
  assert.deepEqual(P(ok({ id: 'other' })).bad, [`${R}: id 'other' must equal the folder name 'no-force-push'`]);
  const up = 'guards/global/No_Force';
  assert.deepEqual(guardProblems(up, ok({ id: 'No_Force' }), 'x\n').bad, [`${up}: id 'No_Force' must be a slug (lowercase letters, digits, single hyphens)`]);
  const long = `guards/global/${'a'.repeat(61)}`;
  assert.deepEqual(guardProblems(long, ok({ id: 'a'.repeat(61) }), 'x\n').bad, [`${long}: id is longer than 60 characters`]);
});

test('guardProblems: created must be YYYY-MM-DD', () => {
  for (const created of ['02/11/2026', '2026-13-45x']) {
    assert.deepEqual(P(ok({ created })).bad, [`${R}: created '${created}' must be YYYY-MM-DD`]);
  }
});

test('guardProblems: unknown event, effect and cli values are named', () => {
  assert.deepEqual(P(ok({ event: 'startup' })).bad, [`${R}: unknown event 'startup'`]);
  assert.deepEqual(P(ok({ effect: 'explode' })).bad, [`${R}: unknown effect 'explode'`]);
  assert.deepEqual(P(ok({ cli: 'vim' })).bad, [`${R}: unknown cli 'vim'`]);
});

test('guardProblems: empty event, effect or cli list is a problem', () => {
  assert.deepEqual(P(ok({ event: [] })).bad, [`${R}: event list is empty`]);
  assert.deepEqual(P(ok({ effect: [] })).bad, [`${R}: effect list is empty`]);
  assert.deepEqual(P(ok({ cli: [] })).bad, [`${R}: cli list is empty`]);
});

test('guardProblems: event and effect lists are accepted', () => {
  const r = P(ok({ event: ['before-tool', 'after-tool'], effect: ['block'] }), 'x\n', true);
  assert.deepEqual(r.bad, []);
  assert.ok(r.warn.includes(`${R}: after-tool block arrives after the action, cannot prevent it (claude)`));
});

test('guardProblems: neither match nor check.mjs is rejected, either one alone passes', () => {
  assert.deepEqual(P(noMatch()).bad, [`${R}: neither a match key nor check.mjs`]);
  assert.deepEqual(P(noMatch(), 'x\n', true).bad, []);
  assert.deepEqual(P(noMatch({ 'match-path': 'src/**/*.ts' })).bad, []);
});

test('guardProblems: match-command and match-content must compile', () => {
  assert.deepEqual(P(ok({ 'match-command': '(' })).bad, [`${R}: match-command is not a valid regex`]);
  assert.deepEqual(P(ok({ 'match-content': '[a-' })).bad, [`${R}: match-content is not a valid regex`]);
  assert.deepEqual(P(ok({ 'match-command': 'say "x"', 'match-content': 'é"x"' })).bad, []);
});

test('guardProblems: a key starting match that is not a match key is rejected', () => {
  assert.deepEqual(P(ok({ match: 'x' })).bad, [`${R}: unknown match key 'match'`]);
  assert.deepEqual(P(ok({ 'match-foo': 'x' })).bad, [`${R}: unknown match key 'match-foo'`]);
});

test('guardProblems: fix without command is rejected', () => {
  const fix = o => ok({ effect: 'fix', event: 'after-tool', cli: ['claude'], 'match-path': 'src/**', ...o });
  assert.deepEqual(P(fix()).bad, [`${R}: fix needs a command`]);
  assert.deepEqual(P(fix({ command: 'npm run fmt' })).bad, []);
});

test('guardProblems: pair with no path on any targeted CLI is bad', () => {
  const r = P(ok({ event: 'turn-end', effect: 'continue', cli: ['opencode'] }));
  assert.deepEqual(r.bad, [`${R}: turn-end continue has no path on any targeted CLI (opencode)`]);
  assert.deepEqual(r.warn, []);
});

test('guardProblems: pair that only some targeted CLIs lack is a warn per CLI', () => {
  const r = P(ok({ event: 'turn-end', effect: 'continue' }));
  assert.deepEqual(r.bad, []);
  assert.deepEqual(r.warn, [`${R}: turn-end continue has no path on opencode; the guard does not run there`]);
});

test('guardProblems: opencode after-tool replace warns it has no path; opencode before-tool block does not', () => {
  const r = P(ok({ event: 'after-tool', effect: 'replace' }));
  assert.deepEqual(r.bad, []);
  assert.ok(r.warn.includes(`${R}: after-tool replace has no path on opencode; the guard does not run there`), r.warn.join('\n'));
  assert.deepEqual(P(ok({ cli: ['opencode'] })), { bad: [], warn: [] });
  assert.deepEqual(P(ok({ event: 'after-tool', effect: 'replace', cli: ['opencode'] })).bad, [`${R}: after-tool replace has no path on any targeted CLI (opencode)`]);
});

test('guardProblems: before-tool inject warns it arrives after the action', () => {
  const r = P(ok({ effect: 'inject' }));
  assert.deepEqual(r.bad, []);
  assert.deepEqual(r.warn, [
    `${R}: before-tool inject arrives after the action, cannot prevent it (claude)`,
    `${R}: before-tool inject has no path on opencode; the guard does not run there`,
    `${R}: before-tool inject has no path on pi; the guard does not run there`,
  ]);
});

test('guardProblems: after-tool block warns it arrives after the action', () => {
  const r = P(ok({ event: 'after-tool', cli: ['claude'] }));
  assert.deepEqual(r, { bad: [], warn: [`${R}: after-tool block arrives after the action, cannot prevent it (claude)`] });
});

test('guardProblems: ask warns that it may not reach a user headless', () => {
  const r = P(ok({ effect: 'ask' }));
  assert.deepEqual(r, { bad: [], warn: [`${R}: ask may not reach a user in headless runs or bypass mode`] });
});

test('guardProblems: rewrite or fix without match-path warns may overlap, with match-path it does not', () => {
  const fix = o => ok({ event: 'after-tool', effect: 'fix', command: 'x', cli: ['claude'], ...o });
  assert.deepEqual(P(fix()), { bad: [], warn: [`${R}: rewrite or fix without match-path may overlap another rewrite or fix on one file`] });
  assert.deepEqual(P(fix({ 'match-path': 'src/**/*.ts' })), { bad: [], warn: [] });
});

test('guardProblems: empty or blank message is a problem', () => {
  for (const body of ['', '  \n']) {
    assert.deepEqual(P(ok(), body).bad, [`${R}: message body is empty`]);
  }
});

test('guardProblems: message with quotes, newlines and unicode is accepted', () => {
  assert.deepEqual(P(ok(), 'Say "no" - don\'t.\n\nÀ é ü 日本\n'), { bad: [], warn: [] });
});

test('guardProblems: problem order is stable', () => {
  const r = P(noMatch({ created: 'x', cli: 'vim' }), '');
  assert.deepEqual(r.bad, [
    `${R}: created 'x' must be YYYY-MM-DD`,
    `${R}: unknown cli 'vim'`,
    `${R}: neither a match key nor check.mjs`,
    `${R}: message body is empty`,
  ]);
});

// Independent copy of guards.md Moment by effect: 'effect' is ok, 'effect:late' arrives after the action.
const TABLE = {
  claude: {
    'prompt-submit': 'block inject',
    'before-tool': 'block ask snapshot relay inject:late',
    'after-tool': 'inject replace fix relay block:late',
    'turn-end': 'continue relay',
    'pre-compact': 'block',
  },
  // adapters/opencode/bank.js routes only before-tool: block (throw) and ask; no relay channel.
  opencode: {
    'prompt-submit': '',
    'before-tool': 'block ask',
    'after-tool': '',
    'turn-end': '',
    'pre-compact': '',
  },
  pi: {
    'prompt-submit': 'block inject',
    'before-tool': 'block ask relay',
    'after-tool': 'inject relay',
    'turn-end': 'continue relay',
    'pre-compact': 'block',
  },
};

test('effectPath: every cell of the table', () => {
  for (const [cli, moments] of Object.entries(TABLE)) {
    for (const [event, cell] of Object.entries(moments)) {
      const want = Object.fromEntries(cell.split(' ').map(e => e.split(':')).map(([n, late]) => [n, late ? 'late' : 'ok']));
      for (const effect of EFFECTS) {
        assert.equal(effectPath(event, effect, cli), want[effect] ?? 'none', `${cli} ${event} ${effect}`);
      }
    }
  }
});

test('effectPath: claude rewrite is none on every moment', () => {
  for (const event of EVENTS) assert.equal(effectPath(event, 'rewrite', 'claude'), 'none');
});

test('effectPath: inject routes per CLI', () => {
  // pi routes inject at prompt-submit (input transform) and after-tool (tool_result text block); not at before-tool or turn-end.
  assert.equal(effectPath('prompt-submit', 'inject', 'pi'), 'ok');
  assert.equal(effectPath('after-tool', 'inject', 'pi'), 'ok');
  assert.equal(effectPath('before-tool', 'inject', 'pi'), 'none');
  assert.equal(effectPath('turn-end', 'inject', 'pi'), 'none');
  // opencode has no inject route at any moment.
  for (const event of EVENTS) assert.equal(effectPath(event, 'inject', 'opencode'), 'none', `opencode ${event} inject`);
  // turn-end never gets inject on any CLI.
  for (const cli of ['claude', 'opencode', 'pi']) assert.equal(effectPath('turn-end', 'inject', cli), 'none', `${cli} turn-end inject`);
});

test('effectPath: unknown event, effect or cli is none', () => {
  const odd = ['x', '', undefined, '__proto__', 'constructor', 'toString'];
  assert.equal(effectPath('x', 'block', 'claude'), 'none');
  assert.equal(effectPath('before-tool', 'x', 'claude'), 'none');
  assert.equal(effectPath('before-tool', 'block', 'vim'), 'none');
  for (const v of odd) {
    assert.equal(effectPath(v, 'block', 'claude'), 'none', `event ${v}`);
    assert.equal(effectPath('before-tool', v, 'claude'), 'none', `effect ${v}`);
    assert.equal(effectPath('before-tool', 'block', v), 'none', `cli ${v}`);
  }
});

test('effectPath: every event, effect and cli name returns a known value', () => {
  const seen = { cli: new Set(), event: new Set() };
  for (const event of EVENTS) for (const effect of EFFECTS) for (const cli of CLIS) {
    const v = effectPath(event, effect, cli);
    assert.ok(['ok', 'late', 'none'].includes(v), `${cli} ${event} ${effect}: ${v}`);
    if (v === 'ok') { seen.cli.add(cli); seen.event.add(event); }
  }
  assert.deepEqual([...seen.cli].sort(), [...CLIS].sort());
  assert.deepEqual([...seen.event].sort(), [...EVENTS].sort());
});
