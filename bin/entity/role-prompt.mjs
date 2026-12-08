// Role prompt slicing for curate extractor, writer and drafter.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sliceMarkdownSections } from '../infra/sections.mjs';

/** @type {Record<string, Array<{ file: string, headings: string[] }>>} */
export const ROLE_SECTIONS = {
  extractor: [
    { file: 'prompts/protocol/log.md', headings: ['Failures', 'Lessons', 'Facts'] },
    { file: 'prompts/protocol/glossary.md', headings: ['Scope', 'Lesson', 'Pointer', 'Fact'] }
  ],
  writer: [
    { file: 'prompts/protocol/knowledge.md', headings: ['Note format', 'The knowledge test', 'Where behaviour facts live'] },
    { file: 'prompts/protocol/glossary.md', headings: ['Knowledge note', 'Explaining fact', 'Pointer', 'INDEX', 'Invalidate', 'Slug', '`summary:`', 'Scope'] }
  ],
  drafter: [
    { file: 'prompts/protocol/protocol.md', headings: ['Rules'] },
    { file: 'prompts/protocol/rule-skill.md', headings: ['Frontmatter', 'Name', 'Body', 'Description', 'File boundaries'] },
    { file: 'prompts/protocol/glossary.md', headings: ['Lesson', 'Learned skill', 'Skill: outside the bank', '`source:` on a rule'] }
  ]
};

/**
 * @param {string} role
 * @param {string} frameworkDir
 */
export function buildRolePrompt(role, frameworkDir) {
  const entries = ROLE_SECTIONS[role];
  if (!entries) {
    throw new Error(`unknown role: ${role}`);
  }

  const parts = [];
  for (const entry of entries) {
    const filePath = join(frameworkDir, entry.file);
    const content = readFileSync(filePath, 'utf8');
    const sliced = sliceMarkdownSections(content, entry.headings);
    parts.push(`<!-- ${entry.file} -->\n${sliced}`);
  }

  return parts.join('\n\n');
}
