import test from 'node:test';
import assert from 'node:assert/strict';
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

test('runTrigger --dry exits ok and never calls spawn', async () => {
  const throwingSpawn = () => { throw new Error('spawn must not be called in --dry'); };
  const res = await runTrigger({
    argv: ['--dry', '--skill', 'prompts/skills/evaluation/evaluate-prompt-change', '--cases', 'eval/suites/skills/evaluate-prompt-change/trigger.jsonl'],
    spawn: throwingSpawn,
  });
  assert.equal(res.ok, true);
});
