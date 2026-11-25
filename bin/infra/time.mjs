// Local date formatting helpers. Zero dependencies.
export const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const z = n => String(n).padStart(2, '0');
export function today(d = new Date()) {
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
export const day = d => `${z(d.getMonth() + 1)}-${z(d.getDate())}`;
export const clock = d => `${z(d.getHours())}:${z(d.getMinutes())}`;
export const ageText = ms => { const m = Math.max(0, Math.round(ms / 6e4)); return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h${z(m % 60)}` : `${Math.floor(m / 1440)}d`; };

export const isSessionDir = d => DATE_RE.test(d.slice(0, 10)) && /^-[a-z0-9-]+$/.test(d.slice(10));
