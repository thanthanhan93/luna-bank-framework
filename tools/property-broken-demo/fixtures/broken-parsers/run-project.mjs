export * from '../../../../bin/entity/run.mjs';
import { RUN_RE } from '../../../../bin/entity/run.mjs';

export const runProject = run => (RUN_RE.test(run) ? run.slice(15).replace(/-\d+$/, '') : '');
