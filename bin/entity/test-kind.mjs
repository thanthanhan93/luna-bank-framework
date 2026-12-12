// Test kind entity: the four kinds of a test file and the classifier that names one from the file text. Used by: bin/feature/audit/collect/test-run-week.mjs, bin/feature/audit/measure/*-tests-per-week.mjs and bin/feature/ui/core/audit-catalog.mjs.
export const PROCESS_KIND = 'process';
export const TEST_KINDS = [PROCESS_KIND, 'folder', 'unit', 'removed'];
export const TEST_KIND_LABELS = /** @type {Record<string, string>} */ ({ process: 'Real process', folder: 'Fake folder', unit: 'Unit', removed: 'File removed' });

const PROCESS_RE = /\b(?:spawn|spawnSync|fork|createHarness|withReal|withMode|withSharedMode|spawnReal)\s*\(|\bdetached\b|process\.execPath/;
const BG_FLAG_RE = /^(['"`])--bg\1$/;
const BG_FLAG_RE = /^(['"`])--bg\1$/;
const FOLDER_RE = /\b(?:mkdtemp|mkdtempSync|mkbank|mkrepo|mkput|prepBank|copyTree|tmp)\s*\(/;

const LITERAL_OR_COMMENT_RE = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;

/** @param {string | null} source test file text, null when the file is missing @returns {'process' | 'folder' | 'unit' | 'removed'} */
export function testKindOf(source) {
  if (source === null) return 'removed';
  const code = source.replace(LITERAL_OR_COMMENT_RE, lit => (BG_FLAG_RE.test(lit) ? 'spawn(' : '""'));
  if (PROCESS_RE.test(code)) return 'process';
  if (FOLDER_RE.test(code)) return 'folder';
  return 'unit';
}
