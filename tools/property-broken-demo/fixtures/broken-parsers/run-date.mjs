export * from '../../../../bin/entity/run.mjs';

const RUN_START_RE = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/;
export const runDate = run => {
  const m = RUN_START_RE.exec(run);
  return m ? new Date(Date.UTC(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6])) : null;
};
