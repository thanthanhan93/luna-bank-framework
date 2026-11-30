// Judge prompt loader: parses J1-J10 Appendix prompts and the shared output rule from docs/spec/audit/instruments.md.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../infra/roots.mjs';

export const SPEC_PATH = join(ROOT, 'docs', 'spec', 'audit', 'instruments.md');

export function loadJudgePrompts(specPath = SPEC_PATH) {
  const text = readFileSync(specPath, 'utf8');
  const appIdx = text.indexOf('## Appendix: judge prompts');
  if (appIdx < 0) throw new Error(`missing Appendix: judge prompts in ${specPath}`);
  const app = text.slice(appIdx);
  const firstJudge = app.search(/^### J\d+\b/m);
  const preamble = firstJudge >= 0 ? app.slice(0, firstJudge) : app;
  const outputRule = preamble
    .split(/\r?\n/)
    .filter(l => l.startsWith('>'))
    .map(l => l.replace(/^>\s?/, ''))
    .join('\n')
    .trim();
  if (!outputRule) throw new Error(`missing shared output rule in ${specPath}`);

  const prompts = new Map();
  const sections = app.split(/^### (J\d+)\b/m);
  for (let i = 1; i < sections.length; i += 2) {
    const id = sections[i];
    const lines = sections[i + 1].split(/\r?\n/);
    const heading = (lines[0] || '').trim();
    const template = lines
      .slice(1)
      .filter(l => l.startsWith('>'))
      .map(l => l.replace(/^>\s?/, ''))
      .join('\n')
      .trim();
    if (template) prompts.set(id, { id, heading, template });
  }
  return { outputRule, prompts };
}

/** @param {string} template @param {string} outputRule @param {Record<string, string>} [vars] @param {string} [extraContext] */
export function renderJudgePrompt(template, outputRule, vars = {}, extraContext = '') {
  const body = template.replace(/\{([a-zA-Z0-9_]+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return [body, extraContext.trim(), outputRule].filter(Boolean).join('\n\n');
}
