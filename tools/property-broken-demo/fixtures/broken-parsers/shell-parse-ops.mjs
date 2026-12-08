import { splitCommandSegments as realSplit, readFlag, hasFlag } from '../../../../bin/infra/shell-parse.mjs';

export function splitCommandSegments(cmd) {
  const res = realSplit(cmd);
  return {
    ...res,
    segments: res.segments.map(s => ({ ...s, op: '' })),
  };
}

export { readFlag, hasFlag };
