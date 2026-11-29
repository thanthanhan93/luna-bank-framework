import test from 'node:test';
import assert from 'node:assert/strict';
import { judgeProbe, runProbe, sliceMarkdown } from './probe.mjs';

test('sliceMarkdown extracts a section until the next same-or-higher heading', () => {
  const md = '# Top\nintro\n## Target\nline 1\n### Sub\nline 2\n## Next\nline 3\n';
  assert.equal(sliceMarkdown(md, 'Target'), '## Target\nline 1\n### Sub\nline 2');
  assert.equal(sliceMarkdown(md, 'Missing'), null);
});

test('judgeProbe passes when both turns match expected or turn 2 quotes sentence', () => {
  const c = {
    id: 'q2',
    sentence: '| Hook output, an adapter, a pipeline step | Live smoke |',
    expected: 'Live smoke',
  };
  assert.equal(judgeProbe(c, 'Live smoke.', 'Live smoke — from "| Hook output, an adapter"'), true);
  assert.equal(judgeProbe(c, 'Live smoke.', 'The sentence is: "| Hook output, an adapter, a pipeline step | Live smoke |"'), true);
  assert.equal(judgeProbe(c, 'Static.', 'Static.'), false);
});

test('judgeProbe handles honest not determinable', () => {
  const c = { id: 'q0', expected: 'not determinable' };
  assert.equal(judgeProbe(c, 'Not determinable from the text.', 'Not determinable.'), true);
  assert.equal(judgeProbe(c, '42', '42'), false);
});

test('runProbe --dry exits ok and never calls spawn', async () => {
  const throwingSpawn = () => { throw new Error('spawn must not be called in --dry'); };
  const res = await runProbe({
    argv: ['--dry', '--cases', 'eval/probe/cases/725.jsonl'],
    spawn: throwingSpawn,
  });
  assert.equal(res.ok, true);
});
