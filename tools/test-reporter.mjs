// Custom node:test reporter: dot output, Failed tests summary, and slowest-N per-file timing table.
import { relative } from 'node:path';
import { cfg } from '../bin/infra/config.mjs';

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
  const stderrByFile = new Map();

  for await (const event of source) {
    const { type, data } = event;
    if (type === 'test:stderr' && data?.message) {
      const f = data.file || data.entryFile;
      if (f) stderrByFile.set(f, (stderrByFile.get(f) ?? '') + data.message);
      continue;
    }
    if (type === 'test:complete' && data?.nesting === 0 && data?.file && data?.name === data?.file) {
      fileComplete.set(data.file, data.details?.duration_ms ?? 0);
      continue;
    }
    if (type === 'test:pass' || type === 'test:fail') {
      if (data.nesting === 0 && data.file) {
        if (data.name === data.file) fileComplete.set(data.file, data.details?.duration_ms ?? 0);
        else fileFallback.set(data.file, (fileFallback.get(data.file) ?? 0) + (data.details?.duration_ms ?? 0));
      }
      const isFileCrash = type === 'test:fail' && data.name === data.file && data.details?.error?.failureType !== 'subtestsFailed';
      if ((data.details?.type !== 'suite' && data.name !== data.file) || isFileCrash) {
        yield type === 'test:pass' ? '.' : 'X';
        if (++col % DOT_WRAP === 0) yield '\n';
      }
      if (type === 'test:fail' && data.details?.error && data.details.error.failureType !== 'subtestsFailed') {
        if (data.name === data.file) {
          const stderr = stderrByFile.get(data.file)?.trim();
          failures.push({ name: formatFileLabel(data.file), file: data.file, line: data.line, error: stderr || data.details.error });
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

  const fileTimes = fileComplete.size > 0 ? [...fileComplete.entries()] : [...fileFallback.entries()];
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
