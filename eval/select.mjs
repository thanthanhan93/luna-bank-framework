// Pure question selection; dryOnly questions run only under --dry.
export const selectQuestions = (all, { only = null, dry = false } = {}) =>
  all.filter(q => (!only || only.includes(q.id)) && (dry || !q.dryOnly));
