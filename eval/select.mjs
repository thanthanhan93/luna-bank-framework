// Pure question selection; dryOnly questions run only under --dry.
export const selectQuestions = (all, { only = null, dry = false } = {}) =>
  all.filter(q => (!only || only.includes(q.id)) && (dry || !q.dryOnly));
// Sorted unique basenames of protocol refs read: Read of a file under dir, or Bash cat|sed|head naming one.
export const refsRead = (toolCalls, dir) => {
  const re = new RegExp(`${dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/([^\\s'"]+)`, 'g'), out = new Set();
  for (const t of toolCalls || []) {
    if (t.name === 'Read' && (t.input?.file_path || '').startsWith(dir + '/')) out.add(t.input.file_path.split('/').pop());
    else if (t.name === 'Bash' && /\b(cat|sed|head)\b/.test(t.input?.command || '')) for (const m of (t.input.command).matchAll(re)) out.add(m[1].split('/').pop());
  }
  return [...out].sort();
};
