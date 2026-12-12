// Test kind entity: the four kinds of a test file and the classifier that names one from the file text. Used by: bin/feature/audit/collect/test-run-week.mjs, bin/feature/audit/measure/*-tests-per-week.mjs and bin/feature/ui/core/audit-catalog.mjs.
export const TEST_KINDS = ['process', 'folder', 'unit', 'removed'];
export const TEST_KIND_LABELS = /** @type {Record<string, string>} */ ({ process: 'Real process', folder: 'Fake folder', unit: 'Unit', removed: 'File removed' });

const PROCESS_RE = /\b(?:spawn|spawnSync|fork)\s*\(|--bg\b|\bdetached\b|process\.execPath/;
const FOLDER_RE = /\b(?:mkdtemp|mkdtempSync|mkbank|mkrepo|mkput|prepBank|copyTree|tmp)\s*\(/;

/** @param {string | null} source test file text, null when the file is missing @returns {'process' | 'folder' | 'unit' | 'removed'} */
export function testKindOf(source) {
  if (source === null) return 'removed';
  if (PROCESS_RE.test(source)) return 'process';
  if (FOLDER_RE.test(source)) return 'folder';
  return 'unit';
}
