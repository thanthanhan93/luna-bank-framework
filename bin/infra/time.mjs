// Local date formatting helpers. Zero dependencies.
// The one date shape (one owner per invariant): every validator imports this regex.
export const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const z = n => String(n).padStart(2, '0');
export function today(d = new Date()) {
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
// Local `MM-DD` and `HH:MM`.
export const day = d => `${z(d.getMonth() + 1)}-${z(d.getDate())}`;
export const clock = d => `${z(d.getHours())}:${z(d.getMinutes())}`;
// Elapsed ms as text: `<m>m` under 60 min, `<h>h<mm>` under a day, `<d>d`; negative gives `0m`.
export const ageText = ms => { const m = Math.max(0, Math.round(ms / 6e4)); return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h${z(m % 60)}` : `${Math.floor(m / 1440)}d`; };

// Session folder of bank work/<p>/docs/: `<YYYY-MM-DD>-<slug>`, slug [a-z0-9-]+. The one owner of that name shape: sessionDir builds it (null when invalid), isSessionDir tests it.
export const isSessionDir = d => DATE_RE.test(d.slice(0, 10)) && /^-[a-z0-9-]+$/.test(d.slice(10));
export const sessionDir = (date, slug) => isSessionDir(`${date}-${slug}`) ? `${date}-${slug}` : null;
