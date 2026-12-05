// Bank UI markdown renderer and path linker. Used by: bin/feature/ui/views/files.mjs.
import { esc } from './api.mjs';

export const PATH_RE = /\b(?:rules|knowledge|work|skills|guards)\/[\w./-]*[\w]/g;

/**
 * @param {string} s
 * @param {Set<string>} [known]
 * @returns {string}
 */
export const linkPaths = (s, known) => s.replace(PATH_RE, (m) => (known?.has(m) ? `<a href="#${encodeURI(m)}">${m}</a>` : m));

/**
 * @param {string} s
 * @param {Set<string>} [known]
 * @returns {string}
 */
export const inline = (s, known) => linkPaths(esc(s), known)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target=_blank rel=noopener>$1</a>');

/**
 * @param {string} t
 * @param {Set<string>} [known]
 * @returns {string}
 */
export function render(t, known) {
  let out = '';
  /** @type {string | null} */
  let code = null;
  let list = false;
  const m = t.match(/^---(?:\r\n|\n)([\s\S]*?)(?:\r\n|\n)---(?:\r\n|\n)?/);
  if (m) {
    out += '<table class=fm>' + m[1].split('\n').map((l) => {
      const k = l.match(/^([\w-]+):\s*(.*)$/);
      return `<tr><td>${k ? esc(k[1]) : ''}</td><td>${inline(k ? k[2] : l, known)}</td></tr>`;
    }).join('') + '</table>';
    t = t.slice(m[0].length);
  }
  for (const l of t.split('\n')) {
    if (code !== null) {
      if (/^```/.test(l)) { out += `<pre>${esc(code)}</pre>`; code = null; } else code += l + '\n';
      continue;
    }
    const li = l.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/);
    const h = l.match(/^(#{1,6})\s+(.*)/);
    if (list && !li) { out += '</ul>'; list = false; }
    if (/^```/.test(l)) code = '';
    else if (li) {
      if (!list) { out += '<ul>'; list = true; }
      const txt = li[1];
      if (/^\[ \] /.test(txt)) {
        out += `<li class="td td-open"><span class=cb>☐</span><span class=tt>${inline(txt.slice(4), known)}</span></li>`;
      } else if (/^\[[xX]\] /.test(txt)) {
        out += `<li class="td td-done"><span class=cb>☑</span><span class=tt>${inline(txt.slice(4), known)}</span></li>`;
      } else {
        out += `<li>${inline(txt, known)}</li>`;
      }
    } else if (h) {
      const n = Math.min(h[1].length + 1, 6);
      out += `<h${n}>${inline(h[2], known)}</h${n}>`;
    } else if (l.trim()) out += `<p>${inline(l, known)}</p>`;
  }
  return out + (code !== null ? `<pre>${esc(code)}</pre>` : '') + (list ? '</ul>' : '');
}
