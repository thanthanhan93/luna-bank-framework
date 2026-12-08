// Node test reporter yielding one JSON line per leaf test or file-level crash. Used by: tools/test-run/test-run.mjs.
import { relative } from 'node:path';

/** @param {string | undefined} file */
function relFile(file) {
  if (!file) return '';
  const rel = relative(process.cwd(), file);
  return rel.startsWith('..') ? file : rel;
}

/** @param {AsyncIterable<{ type: string, data?: Record<string, any> }>} source */
export default async function* testResultsReporter(source) {
  /** @type {Array<{ nesting: number, hasChild: boolean }>} */
  const stack = [];
  for await (const { type, data = {} } of source) {
    if (type === 'test:start') {
      const nesting = typeof data.nesting === 'number' ? data.nesting : 0;
      if (stack.length > 0 && nesting > stack[stack.length - 1].nesting) {
        stack[stack.length - 1].hasChild = true;
      }
      stack.push({ nesting, hasChild: false });
      continue;
    }
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const nesting = typeof data.nesting === 'number' ? data.nesting : 0;
    let hasChild = false;
    while (stack.length > 0 && stack[stack.length - 1].nesting >= nesting) {
      const top = stack.pop();
      if (top && top.nesting === nesting) hasChild = top.hasChild;
    }
    const isFileCrash = type === 'test:fail' && data.name === data.file && data.details?.error?.failureType !== 'subtestsFailed';
    const isLeaf = data.details?.type !== 'suite' && data.name !== data.file && data.details?.error?.failureType !== 'subtestsFailed' && !hasChild;
    if (!isFileCrash && !isLeaf) continue;
    const file = relFile(data.file);
    const name = isFileCrash ? file : String(data.name ?? '');
    const ms = typeof data.details?.duration_ms === 'number' ? data.details.duration_ms : 0;
    yield `${JSON.stringify({ file, name, ok: type === 'test:pass', ms })}\n`;
  }
}
