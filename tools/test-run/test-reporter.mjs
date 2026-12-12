import { relative } from 'node:path';
import { cfg } from '../../bin/infra/config.mjs';

const DOT_WRAP = 80;

function formatError(err) {
  if (!err) return 'unknown error';
  if (typeof err === 'string') return err;
  const cause = err.cause ?? err;
  return cause.stack || cause.message || String(cause);
}

function formatFileLabel(file) {
  const rel = relative(process.cwd(), file);
  return rel.startsWith('..') ? file : rel;
}

export default async function* testReporter(source) {
  let col = 0;
  const failures = [];
  const fileComplete = new Map();
  const fileFallback = new Map();
  /** @type {Array<{ nesting: number, hasChild: boolean }>} */
  const stack = [];
  const stderrByFile = new Map();
  const diagByFile = new Map();

  for await (const event of source) {
    const { type, data } = event;
    if (type === 'test:stderr' && data?.message) {
      const f = data.entryFile || data.file;
      if (f) stderrByFile.set(f, (stderrByFile.get(f) ?? '') + data.message);
      continue;
    }
    if (type === 'test:diagnostic' && data?.message) {
      const f = data.entryFile || data.file;
      if (f) {
        const list = diagByFile.get(f) ?? [];
        list.push(data.message);
        diagByFile.set(f, list);
      }
      continue;
    }
    if (type === 'test:complete' && data?.nesting === 0 && data?.file && data?.name === data?.file) {
      fileComplete.set(data.file, data.details?.duration_ms ?? 0);
      continue;
    }
    if (type === 'test:start') {
      const nesting = data.nesting ?? 0;
      if (stack.length > 0 && nesting > stack[stack.length - 1].nesting) stack[stack.length - 1].hasChild = true;
      stack.push({ nesting, hasChild: false });
      continue;
    }
    if (type === 'test:pass' || type === 'test:fail') {
      const nesting = data.nesting ?? 0;
      let hasChild = false;
      while (stack.length > 0 && stack[stack.length - 1].nesting >= nesting) {
        const top = stack.pop();
        if (top && top.nesting === nesting) hasChild = top.hasChild;
      }
      if (data.nesting === 0 && data.file) {
        if (data.name === data.file) fileComplete.set(data.file, data.details?.duration_ms ?? 0);
        else fileFallback.set(data.file, (fileFallback.get(data.file) ?? 0) + (data.details?.duration_ms ?? 0));
      }
      const isFileCrash = type === 'test:fail' && data.name === data.file && data.details?.error?.failureType !== 'subtestsFailed';
      if ((data.details?.type !== 'suite' && data.name !== data.file && !hasChild) || isFileCrash) {
        yield type === 'test:pass' ? '.' : 'X';
        if (++col % DOT_WRAP === 0) yield '\n';
      }
      if (type === 'test:fail' && data.details?.error && data.details.error.failureType !== 'subtestsFailed') {
        if (data.name === data.file) {
          const hasRealError = data.details.error.cause && typeof data.details.error.cause !== 'string';
          const stderr = stderrByFile.get(data.file)?.trim();
          const diag = diagByFile.get(data.file)?.join('\n').trim();
          const detail = [stderr, diag].filter(Boolean).join('\n');
          failures.push({
            name: formatFileLabel(data.file),
            file: data.file,
            line: data.line,
            error: hasRealError ? data.details.error : (detail || data.details.error),
          });
        } else {
          failures.push({ name: data.name, file: data.file, line: data.line, error: data.details.error });
        }
      }
    }
  }

  if (col > 0 && col % DOT_WRAP !== 0) yield '\n';

  if (failures.length > 0) {
    yield '\nFailed tests:\n\n';
    for (const f of failures) {
      const loc = f.file ? ` (${formatFileLabel(f.file)}:${f.line ?? 1})` : '';
      yield `✖ ${f.name}${loc}\n  ${formatError(f.error).replace(/\n/g, '\n  ')}\n\n`;
    }
  }

  const fileTimes = [...fileComplete.entries()];
  for (const [file, ms] of fileFallback) if (!fileComplete.has(file)) fileTimes.push([file, ms]);
  if (fileTimes.length > 0) {
    const topN = cfg('test.reporter_top_files');
    const sorted = fileTimes.map(([file, ms]) => ({ file, ms })).sort((a, b) => b.ms - a.ms);
    const totalMs = sorted.reduce((sum, x) => sum + x.ms, 0);
    const shown = sorted.slice(0, topN);
    yield `\nFile timings (top ${shown.length} of ${sorted.length}, slowest first):\n`;
    for (const { file, ms } of shown) {
      yield `  ${String(Math.round(ms)).padStart(6)}ms  ${formatFileLabel(file)}\n`;
    }
    yield `Total: ${Math.round(totalMs)}ms (${sorted.length} files)\n`;
  }
}
