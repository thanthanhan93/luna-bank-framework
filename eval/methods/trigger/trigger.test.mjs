import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { didLoadSkill, evaluateTriggerPass, parseFrontmatterField, runTrigger, swapDescription } from './trigger.mjs';

test('didLoadSkill checks for Skill tool_use matching skill name', () => {
  assert.equal(didLoadSkill([{ name: 'Skill', input: { skill: 'evaluate-prompt-change' } }], 'evaluate-prompt-change'), true);
  assert.equal(didLoadSkill([{ name: 'Skill', input: { skill: 'other' } }], 'evaluate-prompt-change'), false);
  assert.equal(didLoadSkill([{ name: 'Read', input: { path: 'x' } }], 'evaluate-prompt-change'), false);
});

test('parseFrontmatterField and swapDescription update description cleanly', () => {
  const md = '---\nname: foo\ndescription: "old desc"\n---\nbody\n';
  assert.equal(parseFrontmatterField(md, 'name'), 'foo');
  assert.equal(parseFrontmatterField(md, 'description'), 'old desc');
  assert.equal(parseFrontmatterField(swapDescription(md, 'new desc'), 'description'), 'new desc');
});

test('evaluateTriggerPass enforces new-skill and edited-description rules', () => {
  const cases = [
    { id: 't1', should_load: true },
    { id: 't2', should_load: false },
  ];
  assert.equal(
    evaluateTriggerPass(cases, [
      { id: 't1', variant: 'new', loaded: true, pass: true },
      { id: 't2', variant: 'new', loaded: false, pass: true },
    ]),
    true,
  );
  assert.equal(
    evaluateTriggerPass(cases, [
      { id: 't1', variant: 'new', loaded: true, pass: true },
      { id: 't2', variant: 'new', loaded: true, pass: false },
    ]),
    false,
  );
  assert.equal(
    evaluateTriggerPass(cases, [
      { id: 't1', variant: 'old', loaded: false, pass: false },
      { id: 't2', variant: 'old', loaded: false, pass: true },
      { id: 't1', variant: 'new', loaded: true, pass: true },
      { id: 't2', variant: 'new', loaded: false, pass: true },
    ], { hasOld: true }),
    true,
  );
  assert.equal(
    evaluateTriggerPass(cases, [
      { id: 't1', variant: 'new', loaded: true, pass: false, isError: true },
      { id: 't2', variant: 'new', loaded: false, pass: true, isError: false },
    ]),
    false,
  );
  assert.equal(
    evaluateTriggerPass(cases, [
      { id: 't1', variant: 'old', loaded: false, pass: false },
      { id: 't1', variant: 'new', loaded: true, pass: true },
    ], { hasOld: true, stoppedByCap: true }),
    false,
  );
  assert.equal(
    evaluateTriggerPass(cases, [
      { id: 't1', variant: 'old', loaded: false, pass: false },
      { id: 't2', variant: 'old', loaded: false, pass: true },
      { id: 't1', variant: 'new', loaded: true, pass: true },
    ], { hasOld: true }),
    false,
  );
});

/** @param {(prompt: string) => { events: object[], code: number }} streamFor */
function fakeClaudeSpawn(streamFor) {
  return (/** @type {string} */ _cmd, /** @type {string[]} */ args) => {
    const child = /** @type {EventEmitter & { stdout: EventEmitter, stderr: EventEmitter, kill: () => void }} */ (new EventEmitter());
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    const { events, code } = streamFor(args[args.indexOf('-p') + 1]);
    queueMicrotask(() => {
      child.stdout.emit('data', events.map((e) => `${JSON.stringify(e)}\n`).join(''));
      child.emit('close', code);
    });
    return child;
  };
}

const toolUse = (/** @type {string} */ name, /** @type {object} */ input) =>({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
const turnCapResult = { type: 'result', subtype: 'error_max_turns', is_error: true, total_cost_usd: 0.01, errors: ['Reached maximum number of turns (3)'] };

test('runTrigger grades a turn-cap stop by whether the skill loaded, not as an error', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'trigger-test-'));
  const casesPath = join(dir, 'trigger.jsonl');
  writeFileSync(casesPath, [
    { id: 'cue', prompt: 'cue prompt', should_load: true },
    { id: 'miss', prompt: 'near miss prompt', should_load: false },
    { id: 'crash', prompt: 'crash prompt', should_load: false },
  ].map((r) => JSON.stringify(r)).join('\n'));
  /** @type {Record<string, { events: object[], code: number }>} */
  const streams = {
    'cue prompt': { events: [toolUse('Skill', { skill: 'evaluate-prompt-change' }), turnCapResult], code: 1 },
    'near miss prompt': { events: [toolUse('Read', { file_path: 'x' }), turnCapResult], code: 1 },
    'crash prompt': { events: [], code: 1 },
  };
  const spawn = /** @type {typeof import('node:child_process').spawn} */ (/** @type {unknown} */ (fakeClaudeSpawn((p) => streams[p])));
  try {
    const res = await runTrigger({ argv: ['--cases', casesPath, '--jobs', '1'], userSkillsDir: join(dir, 'none'), spawn });
    const byId = Object.fromEntries(res.results.map((r) => [r.id, r]));
    assert.deepEqual(
      { loaded: byId.cue.loaded, isError: byId.cue.isError, pass: byId.cue.pass },
      { loaded: true, isError: false, pass: true },
    );
    assert.deepEqual(
      { loaded: byId.miss.loaded, isError: byId.miss.isError, pass: byId.miss.pass },
      { loaded: false, isError: false, pass: true },
    );
    assert.deepEqual(
      { loaded: byId.crash.loaded, isError: byId.crash.isError, pass: byId.crash.pass },
      { loaded: false, isError: true, pass: false },
    );
    assert.equal(res.ok, false);
    rmSync(dirname(res.reportFile), { recursive: true, force: true });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runTrigger --dry exits ok and never calls spawn', async () => {
  const throwingSpawn = () => { throw new Error('spawn must not be called in --dry'); };
  const res = await runTrigger({
    argv: ['--dry', '--skill', 'prompts/skills/evaluation/evaluate-prompt-change', '--cases', 'eval/suites/skills/evaluate-prompt-change/trigger.jsonl'],
    spawn: throwingSpawn,
  });
  assert.equal(res.ok, true);
});
