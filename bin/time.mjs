// Local date formatting helpers. Zero dependencies.
// The one date shape (one owner per invariant): every validator imports this regex.
export const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export function today(d = new Date()) {
  const z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
