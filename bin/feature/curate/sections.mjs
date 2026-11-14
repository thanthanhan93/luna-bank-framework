// Log and markdown section slicing and unit formatting.

export const numbered = t => t.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');

// ---- pure helpers (exported for tests) ----

// Labels that end a section even with text after them (`Failures: none`, the stub's `Curator: ...` hint): the log
// headings of protocol/log.md and the stub's `signals:` and closing hint. Any other `Word:` ends a section only when
// it stands alone on its line, so an inline `Note: ...` bullet text stays in its section.
const INLINE_LABELS = new Set(['Done', 'Failures', 'Lessons', 'Facts', 'Open', 'signals', 'Curator']);
// A label starts with a letter and may hold digits, spaces, hyphens, slashes and parentheses (`Follow-ups`, `Open (2)`, `Phase 2`).
const LABEL = '[A-Za-z][\\w ()/-]*?';
const MD_HEADING = new RegExp(`^#{1,6}\\s+(${LABEL}):?\\s*$`);
const PLAIN_HEADING = new RegExp(`^(${LABEL}):(\\s|$)`);
// `Lessons:`, `Lessons: none`, `## Lessons` or `## Lessons:` -> {name: 'Lessons', rest}; rest is the text after the label; null for a non-heading line.
function headingParts(line) {
  const md = line.match(MD_HEADING);
  if (md) return { name: md[1], rest: '' };
  const m = line.match(PLAIN_HEADING);
  if (!m) return null;
  const rest = line.slice(m[0].length).trim();
  return INLINE_LABELS.has(m[1]) || !rest ? { name: m[1], rest } : null;
}
const headingOf = line => headingParts(line)?.name ?? null;

// Slices text into lines belonging to allowed sections.
// Returns [{ section, line, text }] where line is 1-based original line number.
export function sliceSections(text, allowedSections) {
  const allowed = new Set(allowedSections);
  const lines = text.split('\n');
  const result = [];
  let currentSection = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const headingName = headingOf(line);
    if (headingName) {
      currentSection = allowed.has(headingName) ? headingName : null;
      if (currentSection) {
        result.push({ section: currentSection, line: i + 1, text: line });
      }
      continue;
    }

    if (currentSection && line.trim().length > 0) {
      result.push({ section: currentSection, line: i + 1, text: line });
    }
  }

  return result;
}

// True when the allowed sections hold at least one real line: heading lines and `- none` placeholders
// (case-insensitive, optional trailing period, as protocol/log.md writes them) do not count.
const NONE_LINE = /^(?:-\s*)?none\.?$/i;
// Line numbers (1-based) of those real lines: each one the extractor must turn into a candidate.
export function curatableLines(text, allowedSections) {
  return sliceSections(text, allowedSections).filter(({ text: t }) => {
    const body = (headingParts(t)?.rest ?? t).trim();
    return body.length > 0 && !NONE_LINE.test(body);
  }).map(x => x.line);
}
export const hasCuratable = (text, allowedSections) => curatableLines(text, allowedSections).length > 0;

// Slices markdown content under matching headings (levels 1-6) outside fenced blocks.
export function sliceMarkdownSections(content, headings) {
  const lines = content.split('\n');
  const sections = new Map();
  let inFence = false;
  const stack = [];

  const flushToLevel = (level) => {
    while (stack.length > 0 && stack[stack.length - 1].level >= level) {
      const top = stack.pop();
      while (top.lines.length > 0 && top.lines[top.lines.length - 1].trim() === '') {
        top.lines.pop();
      }
      if (!sections.has(top.name)) {
        sections.set(top.name, top.lines.join('\n'));
      }
    }
  };

  for (const line of lines) {
    if (line.startsWith('```')) {
      inFence = !inFence;
      for (const item of stack) {
        item.lines.push(line);
      }
      continue;
    }

    if (!inFence) {
      const headingMatch = line.match(/^(#{1,6}) (.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const name = headingMatch[2].trim();
        flushToLevel(level);
        for (const item of stack) {
          item.lines.push(line);
        }
        stack.push({ level, name, lines: [line] });
        continue;
      }
    }

    for (const item of stack) {
      item.lines.push(line);
    }
  }

  flushToLevel(1);

  const collected = [];
  for (const heading of headings) {
    if (sections.has(heading)) {
      collected.push(sections.get(heading));
    }
  }

  return collected.join('\n\n');
}

// Pair each log with the stub of the same session:; stubs left over are orphans. logs/stubs: [{f, session}].
export function pairUnits(logs, stubs) {
  const used = new Set(), units = [];
  for (const l of logs) {
    const st = l.session ? stubs.find(s => s.session === l.session && !used.has(s.f)) : null;
    if (st) used.add(st.f);
    units.push({ log: l.f, stub: st?.f || null });
  }
  return { units, orphans: stubs.filter(s => !used.has(s.f)).map(s => s.f) };
}

// Default max characters of unit text per extractor batch (about 10k tokens); `curate prep --budget N` overrides.
export const BATCH_BUDGET = 40000;
export const EXTRACT_SECTIONS = { log: ['Lessons', 'Failures', 'Facts'], stub: ['signals'] };

const renderSliced = (text, sections) => {
  const items = sliceSections(text, sections);
  return items.length ? items.map(it => `${it.line}: ${it.text}`).join('\n') + '\n' : '';
};

// Unit text as the extractor reads it, sliced to EXTRACT_SECTIONS.
export const unitText = (u, logText, stubText) => {
  const logSections = u.orphan ? EXTRACT_SECTIONS.stub : EXTRACT_SECTIONS.log;
  return `=== UNIT ${u.log} ===\n--- log ${u.log} (line-numbered) ---\n${renderSliced(logText, logSections)}` +
    (u.stub ? `--- stub ${u.stub} (line-numbered) ---\n${renderSliced(stubText, EXTRACT_SECTIONS.stub)}` : '');
};
