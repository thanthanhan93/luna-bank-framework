// Suite manifest for search ranking eval. Used by: eval/run.mjs.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const readQueries = (file) => readFileSync(join(dir, file), 'utf8')
  .split('\n').map((l) => l.trim()).filter(Boolean)
  .map((l, i) => ({ id: `${file}:${i + 1}`, file, ...JSON.parse(l) }));

export const name = 'search';
export const method = 'eval/suites/search/search.mjs';
export const cli = null;
export const owns = [
  'bin/feature/bank/search.mjs',
  'bin/entity/index.mjs',
  'bin/infra/db.mjs',
];
export const cases = [
  ...readQueries('search-queries.jsonl'),
  ...readQueries('search-queries-entity.jsonl'),
  ...readQueries('search-queries-holdout.jsonl'),
  ...readQueries('search-queries-xlang.jsonl'),
];
