// `files modified:` / `files read:` sections of the stub, with byte caps. Pure leaf (imports nothing from bin/); only importer: bin/stub.mjs.
export const FILES_CAP = 4096, READ_MAX = 15; // CAP = both sections together, UTF-8 bytes; `files modified:` has priority, `files read:` takes the rest

const bytes = s => Buffer.byteLength(s);

// Heading + entry lines; if over `budget` bytes keep the first h and last t lines and drop the middle behind `- (+k omitted)`.
// Always keeps the first and last entry; starts from (h, t) and drops one middle entry at a time from the larger side.
function section(heading, lines, budget, h, t) {
  const n = lines.length;
  if (!n) return '';
  const render = () => {
    const k = n - h - t;
    return `${heading}\n${[...lines.slice(0, h), ...(k > 0 ? [`- (+${k} omitted)`] : []), ...lines.slice(n - t)].join('\n')}\n`;
  };
  let out = render();
  while (bytes(out) > budget && h + t > (n > 1 ? 2 : 1)) {
    if (h > t) h--; else t--;
    out = render();
  }
  return out;
}

// modified: [{ path, t, L, sub, intent? }] (t/L null for sub entries); read: paths; snip(s, n) redacts and clips.
export function renderFiles(modified, read, snip) {
  const uniq = [...new Set(read)].map(p => `- ${snip(p, 200)}`);
  const n = uniq.length;
  const over = n > READ_MAX;
  const readH = over ? 8 : Math.ceil(n / 2), readT = over ? READ_MAX - 8 : Math.floor(n / 2);
  const mods = modified.map(m => m.sub
    ? `- ${snip(m.path, 200)} (sub)`
    : `- ${snip(m.path, 200)} t${m.t} L${m.L}${m.intent ? ` | intent: ${snip(m.intent, 160)}` : ''}`);
  // Modified goes first with everything but the smallest read section (first + last entry) as budget; reads take what modified left.
  const floor = bytes(section('files read:', uniq, 0, readH, readT));
  const modOut = section('files modified:', mods, FILES_CAP - floor, Math.ceil(mods.length / 2), Math.floor(mods.length / 2));
  return modOut + section('files read:', uniq, FILES_CAP - bytes(modOut), readH, readT);
}
