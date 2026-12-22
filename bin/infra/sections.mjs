// Log and markdown section slicing and unit formatting.

/** @param {string} t */
export const numbered = t => t.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');

const INLINE_LABELS = new Set(['Done', 'Failures', 'Lessons', 'Facts', 'Open', 'signals', 'Curator']);
const LABEL = '[A-Za-z][\\w ()/-]*?';
const MD_HEADING = new RegExp(`^#{1,6}\\s+(${LABEL}):?\\s*$`);
const PLAIN_HEADING = new RegExp(`^(${LABEL}):(\\s|$)`);
/** @param {string} line */
function headingParts(line) {
  const md = line.match(MD_HEADING);
  if (md) return { name: md[1], rest: '' };
  const m = line.match(PLAIN_HEADING);
  if (!m) return null;
  const rest = line.slice(m[0].length).trim();
  return INLINE_LABELS.has(m[1]) || !rest ? { name: m[1], rest } : null;
}
/** @param {string} line */
const headingOf = line => headingParts(line)?.name ?? null;

/**
 * @param {string} text
 * @param {string[]} allowedSections
 */
export function sliceSections(text, allowedSections) {
  const allowed = new Set(allowedSections);
  const lines = text.split('\n');
  /** @type {Array<{ section: string, line: number, text: string }>} */
  const result = [];
  /** @type {string | null} */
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

const NONE_LINE = /^(?:-\s*)?(?:\((?:self|user)\b.*\)\s*)?none\.?$/i;
/**
 * @param {string} text
 * @param {string[]} allowedSections
 */
export function curatableItems(text, allowedSections) {
  return sliceSections(text, allowedSections).filter(({ text: t }) => {
    const body = (headingParts(t)?.rest ?? t).trim();
    return body.length > 0 && !NONE_LINE.test(body);
  });
}
/**
 * @param {string} text
 * @param {string[]} allowedSections
 */
export const curatableLines = (text, allowedSections) => curatableItems(text, allowedSections).map(x => x.line);
/**
 * @param {string} text
 * @param {string[]} allowedSections
 */
export const hasCuratable = (text, allowedSections) => curatableLines(text, allowedSections).length > 0;

/**
 * @param {string} content
 * @param {string[]} headings
 */
export function sliceMarkdownSections(content, headings) {
  const lines = content.split('\n');
  /** @type {Map<string, string>} */
  const sections = new Map();
  let inFence = false;
  /** @type {Array<{ level: number, name: string, lines: string[] }>} */
  const stack = [];

  /** @param {number} level */
  const flushToLevel = (level) => {
    while (stack.length > 0 && stack[stack.length - 1].level >= level) {
      const top = /** @type {{ level: number, name: string, lines: string[] }} */ (stack.pop());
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

  /** @type {string[]} */
  const collected = [];
  for (const heading of headings) {
    if (sections.has(heading)) {
      collected.push(/** @type {string} */ (sections.get(heading)));
    }
  }

  return collected.join('\n\n');
}

/**
 * @param {Array<{ f: string, session?: string | null }>} logs
 * @param {Array<{ f: string, session?: string | null }>} stubs
 */
export function pairUnits(logs, stubs) {
  const used = new Set();
  /** @type {Array<{ log: string, stub: string | null }>} */
  const units = [];
  for (const l of logs) {
    const st = l.session ? stubs.find(s => s.session === l.session && !used.has(s.f)) : null;
    if (st) used.add(st.f);
    units.push({ log: l.f, stub: st?.f || null });
  }
  return { units, orphans: stubs.filter(s => !used.has(s.f)).map(s => s.f) };
}

export const EXTRACT_SECTIONS = ['Lessons', 'Failures'];

/**
 * @param {string} text
 * @param {string[]} sections
 */
const renderSliced = (text, sections) => {
  const items = sliceSections(text, sections);
  return items.length ? items.map(it => `${it.line}: ${it.text}`).join('\n') + '\n' : '';
};

/**
 * @param {{ log: string, stub?: string | null }} u
 * @param {string} logText
 */
export const unitText = (u, logText) =>
  `=== UNIT ${u.log} ===\n--- log ${u.log} (line-numbered) ---\n${renderSliced(logText, EXTRACT_SECTIONS)}`;
