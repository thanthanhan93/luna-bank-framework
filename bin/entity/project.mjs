// Project entity: the one owner of the project-name format (work/<p>/, knowledge/<p>/, --project <p>) and of which projects exist.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { notesRoot } from './note.mjs';

export const isProjectName = name => /^\w[\w.-]*$/.test(name);

const dirs = d => { try { return readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch { return []; } };

// Existing projects of the bank (a folder under knowledge/ or work/), sorted; `global` is a scope, not a project.
export const projectList = bank => [...new Set([...dirs(notesRoot(bank)), ...dirs(join(bank, 'work'))])]
  .filter(n => n !== 'global' && isProjectName(n)).sort();
