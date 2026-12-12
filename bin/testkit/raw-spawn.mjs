// Finds a raw spawn or fork call or import in test source (comments and string or template literals skipped); spawnSync and execFileSync pass. Used by: bin/testkit/proc.test.mjs. Kept out of the *.test.mjs files because the guard scans those and this file's regexes hold quote characters.
const LITERAL_OR_COMMENT_RE = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;
const RAW_CALL_RE = /\b(?:spawn|fork)\s*\(/;
const RAW_IMPORT_RE = /^\s*import\b[^;]*\b(?:spawn|fork)\b|\b(?:spawn|fork)\b[^;\n]*=\s*(?:await\s+)?(?:import|require)\s*\(/;

/** @param {string} text @returns {number[]} 1-based lines with a raw spawn or fork call or import */
export const rawSpawnLines = text => {
  const code = text.replace(LITERAL_OR_COMMENT_RE, s => s.replace(/[^\n]/g, ' '));
  return code.split('\n').flatMap((l, i) => (RAW_CALL_RE.test(l) || RAW_IMPORT_RE.test(l) ? [i + 1] : []));
};
