#!/usr/bin/env node
// Checks project and user overrides of orchestrate's loop and playbooks: every quoted anchor must still be in the text it extends.
// usage: node check-overrides.mjs [repo-root]   (also checks ~/.agents/orchestrate/; exit 1 on a problem)
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const OVERRIDE_DIR = join('.agents', 'orchestrate');
const SKILL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VERB = /^\s*(?:[-*]|\d+\.)\s+\*\*(?:After|Before|Replace|In)\*\*/;
const CHANGE = /^\s*(?:[-*]|\d+\.)\s+\*\*(?:After|Before|Replace|In)\*\*\s+"([^"]+)"/;
const flat = s => s.replace(/\s+/g, ' ');
const scalar = v => v.trim().replace(/^(["'])(.*)\1$/, '$2').trim();

// Stem -> text: `loop` is SKILL.md, every other stem a file in references/playbooks/.
export function baseTexts(skillDir = SKILL_DIR) {
  const texts = new Map([['loop', readFileSync(join(skillDir, 'SKILL.md'), 'utf8')]]);
  const dir = join(skillDir, 'references', 'playbooks');
  for (const f of readdirSync(dir).filter(f => f.endsWith('.md'))) texts.set(f.slice(0, -3), readFileSync(join(dir, f), 'utf8'));
  return texts;
}

function checkFile(label, text, bases) {
  const problems = [];
  const front = text.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/)?.[1] ?? '';
  const field = name => front.match(new RegExp(`^${name}:[ \\t]*(.*)$`, 'm'))?.[1] ?? '';
  if (!scalar(field('when'))) problems.push(`${label}: its frontmatter needs a "when:" line`);
  const stems = field('extends').replace(/^\[(.*)\]$/, '$1').split(',').map(scalar).filter(Boolean);
  for (const s of stems) if (!bases.has(s)) problems.push(`${label}: extends \`${s}\`, which orchestrate has no playbook for (known: ${[...bases.keys()].join(', ')})`);
  const known = stems.filter(s => bases.has(s)).map(s => flat(bases.get(s)));
  for (const line of text.split('\n')) {
    if (VERB.test(line) && !CHANGE.test(line)) problems.push(`${label}: a change has no straight-quoted text to anchor on: ${line.trim().slice(0, 80)}`);
    const anchor = line.match(CHANGE)?.[1];
    if (anchor && !known.some(t => t.includes(flat(anchor)))) problems.push(`${label}: "${anchor}" is not in any text it extends`);
  }
  return problems;
}

// Problems in `<root>/.agents/orchestrate/*.md`, labelled by `prefix`; [] when the folder is absent.
export function checkOverrides(root, { bases = baseTexts(), prefix = '' } = {}) {
  const dir = join(root, OVERRIDE_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => f.endsWith('.md')).sort().flatMap(f => {
    const text = readFileSync(join(dir, f), 'utf8').replace(/^﻿/, '').replaceAll('\r\n', '\n');
    return checkFile(`${prefix}${OVERRIDE_DIR}/${f}`, text, bases);
  });
}

function invokedDirectly() {
  try { return !!process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1]); } catch { return false; }
}

if (invokedDirectly()) {
  const root = resolve(process.argv[2] ?? '.'), home = homedir();
  const problems = [...(root === resolve(home) ? [] : checkOverrides(home, { prefix: '~/' })), ...checkOverrides(root)];
  if (problems.length) { console.error(problems.join('\n')); process.exitCode = 1; }
  else console.log(existsSync(join(root, OVERRIDE_DIR)) || existsSync(join(home, OVERRIDE_DIR)) ? 'overrides ok' : 'no overrides');
}
