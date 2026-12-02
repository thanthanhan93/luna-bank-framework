import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as registry from '../registry.mjs';
import { findInvalid as scan } from './prompt-commands.mjs';

/** @param {{ path: string, text: string }[]} files */
const findInvalid = files => scan(files, registry);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * @param {string} dir
 * @param {{ path: string, text: string }[]} out
 * @returns {{ path: string, text: string }[]}
 */
function collectMarkdown(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectMarkdown(full, out);
    else if (entry.name.endsWith('.md')) out.push({ path: full, text: readFileSync(full, 'utf8') });
  }
  return out;
}

test('findInvalid reports no invalid bank commands in prompts/', () => {
  const files = collectMarkdown(join(ROOT, 'prompts'));
  assert.ok(files.length > 0);
  assert.deepEqual(findInvalid(files), []);
});

test('findInvalid flags unknown command and unknown subcommand in fixtures', () => {
  const findings = findInvalid([
    {
      path: 'fixture.md',
      text: 'Run node "${BANK_BIN}" frobnicate x\nAlso `bank backlog nosuchsub` here\n',
    },
  ]);
  assert.equal(findings.length, 2);
  assert.equal(findings[0].path, 'fixture.md');
  assert.equal(findings[0].line, 1);
  assert.match(findings[0].invocation, /frobnicate/);
  assert.equal(findings[1].path, 'fixture.md');
  assert.equal(findings[1].line, 2);
  assert.match(findings[1].invocation, /backlog nosuchsub/);
});

test('findInvalid accepts valid commands, descriptor-only subs, and non-subcommand args', () => {
  const findings = findInvalid([
    {
      path: 'valid.md',
      text: [
        'Use `bank curate drive` to run curate.',
        'Run node "${BANK_BIN}" handoff add <log-path>',
        'Search with `bank search foo` or `bank check`.',
        'Help: node "${BANK_BIN}" --help',
      ].join('\n'),
    },
  ]);
  assert.deepEqual(findings, []);
});

test('findInvalid ignores prose mentioning bank', () => {
  const findings = findInvalid([
    {
      path: 'prose.md',
      text: 'Read the bank rules and follow the bank and its conventions.\n',
    },
  ]);
  assert.deepEqual(findings, []);
});
