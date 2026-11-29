// Verifies generated audit dashboard HTML against the source report JSON. Used by: tools/audit-dashboard.mjs, tools/audit-dashboard.test.mjs.
import { today } from '../../bin/infra/time.mjs';
import { isoWeek, plain, formatVal, fmtUnitVal, buildMeasureViews } from './collect.mjs';

const decodeAttr = s => s.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');

function parseMeasureCells(html) {
  const openRe = /<div\s+([^>]*\bdata-measure-id="[^"]+"[^>]*)>/g;
  const matches = [...html.matchAll(openRe)];
  return matches.map((m, idx) => {
    const start = m.index + m[0].length;
    const end = idx + 1 < matches.length ? matches[idx + 1].index : html.length;
    const body = html.slice(start, end);
    const attrs = {};
    for (const a of m[1].matchAll(/\b(data-[a-z-]+)="([^"]*)"/g)) attrs[a[1]] = decodeAttr(a[2]);
    const shownValRaw = body.match(/<span class="v" data-shown-val>([^<]*)<\/span>/)?.[1];
    const shownVal = shownValRaw !== undefined ? decodeAttr(shownValRaw) : null;
    const shownNRaw = body.match(/<span data-shown-n>(\d+)<\/span>/)?.[1];
    const shownN = shownNRaw !== undefined ? Number(shownNRaw) : null;
    return { attrs, shownVal, shownN };
  });
}

export function verifyHtml(html, reportData, { now = Date.now() } = {}) {
  const cells = parseMeasureCells(html);
  const errors = [];
  const results = reportData?.results ?? [];
  const byKey = new Map(results.map(r => [`${r.id}|${r.period}`, r]));
  const expectedViews = new Map(buildMeasureViews(reportData ?? { results: [] }, now).map(v => [v.id, v]));
  const curDate = new Date(now);
  const curMonth = today(curDate).slice(0, 7);
  const curWeek = isoWeek(curDate);
  const windowsChecked = new Set();
  const seenIds = new Set();
  const checked = [];

  for (const cell of cells) {
    const c = cell.attrs;
    const id = c['data-measure-id'];
    if (seenIds.has(id)) errors.push(`${id}: duplicate measure in HTML`);
    seenIds.add(id);

    const expView = expectedViews.get(id);
    if (!expView) {
      errors.push(`${id}: missing from report views`);
      continue;
    }
    if (c['data-skipped'] === 'true') {
      if (!expView.skipped) errors.push(`${id}: marked skipped in HTML but present in report`);
      continue;
    }
    if (expView.skipped) {
      errors.push(`${id}: skipped in report but not marked skipped in HTML`);
      continue;
    }
    if (c['data-empty'] === 'true') {
      if (!expView.empty) errors.push(`${id}: marked empty in HTML but has rows in report`);
      if (cell.shownVal !== '-') errors.push(`${id}: empty measure displayed value mismatch (shown=${cell.shownVal}, expected=-)`);
      if (cell.shownN !== 0) errors.push(`${id}: empty measure displayed n mismatch (shown=${cell.shownN}, expected=0)`);
      continue;
    }
    if (expView.empty) {
      errors.push(`${id}: empty in report but not marked empty in HTML`);
      continue;
    }

    const rawId = c['data-raw-id'];
    const rawPeriod = c['data-raw-period'];
    const rawVal = c['data-raw-value'];
    const rawN = Number(c['data-raw-n']);
    const expected = byKey.get(`${rawId}|${rawPeriod}`);
    if (!expected) {
      errors.push(`${id}: missing report row (${rawId}, ${rawPeriod})`);
      continue;
    }
    const expVal = expected.value === null ? 'null' : String(expected.value);
    if (rawVal !== expVal) errors.push(`${id}: value mismatch (html=${rawVal}, report=${expVal})`);
    if (rawN !== expected.n) errors.push(`${id}: n mismatch (html=${rawN}, report=${expected.n})`);

    const expShownVal = plain(expView.meta.tab === 'overview' && expView.meta.section === 'kpi'
      ? fmtUnitVal(expView.display.value, expView.meta)
      : formatVal(expView.display.value, expView.meta));
    if (cell.shownVal !== expShownVal) {
      errors.push(`${id}: displayed value mismatch (shown=${cell.shownVal}, expected=${expShownVal})`);
    }
    if (cell.shownN !== expView.display.n) {
      errors.push(`${id}: displayed n mismatch (shown=${cell.shownN}, expected=${expView.display.n})`);
    }

    try {
      const series = JSON.parse(c['data-latest-series'] || '[]');
      for (const s of series) {
        const hit = byKey.get(`${s.id}|${s.period}`);
        if (!hit || hit.value !== s.value || hit.n !== s.n) {
          errors.push(`${id}: series entry mismatch for ${s.id}|${s.period}`);
        }
      }
    } catch {
      errors.push(`${id}: invalid data-latest-series JSON`);
    }

    const ended = (c['data-ended-periods'] || '').split(',').filter(Boolean);
    if (ended.some(p => p === curWeek || p === curMonth || p === 'all' || p.startsWith('days-') || p.startsWith('last-'))) {
      errors.push(`${id}: ended periods include non-ended period`);
    }

    windowsChecked.add(c['data-window-type']);
    checked.push({ id, windowType: c['data-window-type'], rawId, rawPeriod, rawVal, rawN, shownVal: cell.shownVal, shownN: cell.shownN });
  }

  for (const id of expectedViews.keys()) {
    if (!seenIds.has(id)) errors.push(`${id}: missing from HTML`);
  }

  return { ok: errors.length === 0, checked, windowsChecked: [...windowsChecked], errors };
}
