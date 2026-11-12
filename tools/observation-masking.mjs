#!/usr/bin/env node
// Rule-based observation masking probe for Claude Code transcripts. Zero deps.
// Masks tool_result blocks older than the last N calls exceeding 200 chars.
import fs from 'node:fs';
import readline from 'node:readline';

export const USAGE = 'usage: node tools/observation-masking.mjs <transcript.jsonl>... [--keep N]';

export function charLength(s) {
  if (typeof s !== 'string') return 0;
  return Array.from(s).length;
}

export function extractToolResultText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map(b => (typeof b === 'string' ? b : (b?.text || ''))).join('');
  }
  return '';
}

export function extractShortArg(input) {
  if (!input || typeof input !== 'object') return '';
  const val = input.file_path ?? input.command ?? '';
  if (typeof val === 'string' && val.length > 0) {
    return Array.from(val).slice(0, 60).join('');
  }
  return '';
}

export function extractMessageText(m, oType) {
  if (!m) return { textChars: 0, toolResults: [] };
  let textChars = 0;
  const toolResults = [];

  if (typeof m.content === 'string') {
    textChars += charLength(m.content);
  } else if (Array.isArray(m.content)) {
    for (const b of m.content) {
      if (!b || typeof b !== 'object') continue;
      if (b.type === 'tool_result') {
        const text = extractToolResultText(b.content);
        const chars = charLength(text);
        textChars += chars;
        toolResults.push({
          tool_use_id: b.tool_use_id,
          chars,
          text,
        });
      } else if (b.type === 'text' && typeof b.text === 'string') {
        textChars += charLength(b.text);
      } else if (b.type === 'thinking' && typeof b.thinking === 'string') {
        textChars += charLength(b.thinking);
      } else if (b.type === 'tool_use') {
        textChars += charLength(JSON.stringify(b.input ?? {}));
      }
    }
  }

  return { textChars, toolResults };
}

export function maskTranscript(filePath, options = {}) {
  const keep = Number.isInteger(options.keep) ? options.keep : 10;
  const fileContent = fs.readFileSync(filePath, 'utf8');
  const lines = fileContent.split('\n');

  let malformedLines = 0;
  let totalTextChars = 0;
  const toolUses = new Map(); // id -> { name, input }
  const toolResults = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    let o;
    try {
      o = JSON.parse(rawLine);
    } catch {
      malformedLines++;
      continue;
    }
    // Main-thread only: skip isSidechain subagent records
    if (o.isSidechain) continue;

    const m = o.message;
    if (!m) continue;

    // Collect tool_use definitions
    if (Array.isArray(m.content)) {
      for (const b of m.content) {
        if (b && typeof b === 'object' && b.type === 'tool_use' && b.id) {
          toolUses.set(b.id, {
            name: b.name || 'unknown',
            input: b.input,
          });
        }
      }
    }

    const { textChars, toolResults: resList } = extractMessageText(m, o.type);
    totalTextChars += textChars;
    for (const tr of resList) {
      toolResults.push(tr);
    }
  }

  const toolResultsTotal = toolResults.length;
  const maskThreshold = Math.max(0, toolResultsTotal - keep);

  let beforeChars = 0;
  let afterChars = 0;
  let toolResultsMasked = 0;

  for (let i = 0; i < toolResults.length; i++) {
    const tr = toolResults[i];
    beforeChars += tr.chars;

    if (i < maskThreshold && tr.chars > 200) {
      toolResultsMasked++;
      const tu = toolUses.get(tr.tool_use_id);
      const name = tu?.name || 'unknown';
      const shortArg = extractShortArg(tu?.input);
      const target = shortArg ? `${name} ${shortArg}` : name;
      const placeholder = `[masked: ${target}, ${tr.chars} chars; re-run the tool to restore]`;
      afterChars += charLength(placeholder);
    } else {
      afterChars += tr.chars;
    }
  }

  const reductionPct = beforeChars > 0 ? ((beforeChars - afterChars) / beforeChars) * 100 : 0;
  const toolSharePct = totalTextChars > 0 ? (beforeChars / totalTextChars) * 100 : 0;
  const estTokensBefore = Math.round(beforeChars / 4);
  const estTokensAfter = Math.round(afterChars / 4);
  const estTokensSaved = estTokensBefore - estTokensAfter;

  return {
    filePath,
    toolResultsTotal,
    toolResultsMasked,
    beforeChars,
    afterChars,
    reductionPct: Math.round(reductionPct * 10) / 10,
    totalTextChars,
    toolSharePct: Math.round(toolSharePct * 10) / 10,
    estTokensBefore,
    estTokensAfter,
    estTokensSaved,
    malformedLines,
  };
}

function parseArgs(argv) {
  const files = [];
  let keep = 10;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--keep') {
      keep = Number(argv[++i]);
      if (!Number.isInteger(keep) || keep < 0) {
        process.stderr.write(`bad --keep: ${argv[i]}\n${USAGE}\n`);
        process.exit(1);
      }
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write(USAGE + '\n');
      process.exit(0);
    } else if (arg.startsWith('--')) {
      process.stderr.write(`unknown option: ${arg}\n${USAGE}\n`);
      process.exit(1);
    } else {
      files.push(arg);
    }
  }
  if (!files.length) {
    process.stderr.write(USAGE + '\n');
    process.exit(1);
  }
  return { files, keep };
}

function formatRow(cols, widths) {
  return cols.map((c, i) => String(c).padEnd(widths[i])).join('  ');
}

export function runCLI(argv) {
  const { files, keep } = parseArgs(argv);
  const results = [];

  for (const f of files) {
    if (!fs.existsSync(f)) {
      process.stderr.write(`file not found: ${f}\n`);
      process.exit(1);
    }
    results.push(maskTranscript(f, { keep }));
  }

  const headers = [
    'Transcript',
    'Results',
    'Masked',
    'Before (chars)',
    'After (chars)',
    'Reduction',
    'Est. Tok Saved',
    'Ceiling (Tool Share)',
  ];

  const rows = results.map(r => [
    r.filePath.replace(/.*\//, '').slice(0, 20),
    `${r.toolResultsTotal}`,
    `${r.toolResultsMasked}`,
    `${r.beforeChars.toLocaleString()}`,
    `${r.afterChars.toLocaleString()}`,
    `${r.reductionPct.toFixed(1)}%`,
    `${r.estTokensSaved.toLocaleString()}`,
    `${r.toolSharePct.toFixed(1)}%`,
  ]);

  let totalResults = 0;
  let totalMasked = 0;
  let totalBefore = 0;
  let totalAfter = 0;
  let totalText = 0;

  for (const r of results) {
    totalResults += r.toolResultsTotal;
    totalMasked += r.toolResultsMasked;
    totalBefore += r.beforeChars;
    totalAfter += r.afterChars;
    totalText += r.totalTextChars;
  }

  const totalReduction = totalBefore > 0 ? ((totalBefore - totalAfter) / totalBefore) * 100 : 0;
  const totalToolShare = totalText > 0 ? (totalBefore / totalText) * 100 : 0;
  const totalTokSaved = Math.round(totalBefore / 4) - Math.round(totalAfter / 4);

  const totalRow = [
    'TOTAL',
    `${totalResults}`,
    `${totalMasked}`,
    `${totalBefore.toLocaleString()}`,
    `${totalAfter.toLocaleString()}`,
    `${totalReduction.toFixed(1)}%`,
    `${totalTokSaved.toLocaleString()}`,
    `${totalToolShare.toFixed(1)}%`,
  ];

  const allRows = [headers, ...rows, totalRow];
  const widths = headers.map((_, col) => Math.max(...allRows.map(r => r[col].length)));

  process.stdout.write(`Observation Masking Probe (keep=${keep}, >200 chars masked; tokens estimate = chars / 4)\n\n`);
  process.stdout.write(formatRow(headers, widths) + '\n');
  process.stdout.write(widths.map(w => '-'.repeat(w)).join('  ') + '\n');
  for (const row of rows) {
    process.stdout.write(formatRow(row, widths) + '\n');
  }
  process.stdout.write(widths.map(w => '-'.repeat(w)).join('  ') + '\n');
  process.stdout.write(formatRow(totalRow, widths) + '\n\n');
  process.stdout.write(`Note: Token estimate = chars / 4. Ceiling = share of tool-result characters in total transcript text.\n`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/.*\//, ''))) {
  runCLI(process.argv.slice(2));
}
