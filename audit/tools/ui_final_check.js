// Final frontend quality checks for FEHB Finder (Dec 2026, final frontend review).
// Usage: node audit/tools/ui_final_check.js <site-url> <out-dir>
// Serve fehb-compare/ first (e.g. python3 -m http.server 8771 --directory fehb-compare).
//
// DOM measurements (not screenshots) at 1920 / 1440 / 1024 / 768 / 390 / 320 px wide, a short desktop
// window, a landscape phone and a 200 % zoom equivalent. Writes <out-dir>/final_checks.json and a
// screenshot per comparison. Each check is { name, pass, detail }; the script exits 1 if any fails.
//
// Comparison modal: equal plan-column widths (±1 px) whatever the plan names, a constant label column,
// headers aligned with their values (same left edge, width and text alignment), no clipped cells,
// modal inside the window with Close visible, sticky plan-name row (scrolled down) and row labels
// (scrolled sideways), "Lowest" labels where expected and never "Best", focus/Tab/Escape.
// Results table: no page-level sideways scroll, header/body alignment, detail panel inside the
// visible part of the table and not cut off, collapsed panels not focusable, keyboard sorting and
// expanding, whole-cell compare checkbox, contrast of small header text and badges.
// States: 0 / 1 / 2 / many results, Clear filters, enrollment and ZIP changes reset the comparison,
// Total Premium labels, compare bar with 1 plan, pressed states, partial-ZIP and restricted badges.
const { chromium } = require('playwright');
const fs = require('fs');
const [base, outDir] = process.argv.slice(2);
if (!base || !outDir) { console.error('usage: node ui_final_check.js <site-url> <out-dir>'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });

const VIEWPORTS = [
  ['1920', 1920, 1080], ['1440', 1440, 900], ['1024', 1024, 768], ['768', 768, 1024],
  ['390', 390, 844], ['320', 320, 568],
  ['short-1366x600', 1366, 600], ['landscape-844x390', 844, 390], ['zoom200-720x450', 720, 450],
];
// Shortest (SAMBA, 5 characters) and longest (BCBS Standard Option, 63) plan names in data.json
const COMPARISONS = {
  'short-vs-long': [['44', 'High'], ['10', 'Standard']],
  'three-longest': [['10', 'Standard'], ['13', 'FEP Blue Focus'], ['11', 'Basic']],
  'mixed-3': [['10', 'Standard'], ['13', 'FEP Blue Focus'], ['44', 'High']],
};
const checks = [];
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail }); if (!pass) console.log('FAIL', name, JSON.stringify(detail)); };

// ---- in-page helpers (stringified into the page) ----
const PAGE_HELPERS = `
window.__rgba = s => { const m = (s || '').match(/[\\d.]+/g) || [0,0,0,0]; return [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]]; };
window.__over = (top, under) => { const a = top[3]; return [0,1,2].map(i => top[i]*a + under[i]*(1-a)).concat([1]); };
window.__bgOf = el => { const layers = []; let e = el;
  while (e) { const c = __rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) { layers.push(c); if (c[3] >= 1) break; } e = e.parentElement; }
  let col = [255,255,255,1]; for (let i = layers.length - 1; i >= 0; i--) col = __over(layers[i], col); return col; };
window.__lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); }; return 0.2126*f(c[0]) + 0.7152*f(c[1]) + 0.0722*f(c[2]); };
window.__contrast = el => { const bg = __bgOf(el); let fg = __rgba(getComputedStyle(el).color);
  let op = 1; for (let e = el; e; e = e.parentElement) op *= +getComputedStyle(e).opacity;
  fg = __over([fg[0], fg[1], fg[2], fg[3]*op], bg); const a = __lum(fg), b = __lum(bg);
  return +((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)).toFixed(2); };
// Visible text below 4.5:1 (skips hidden/transparent elements and aria-hidden decorations)
window.__lowContrast = root => { const out = {};
  for (const el of root.querySelectorAll('*')) {
    if (!el.getClientRects().length || el.closest('[aria-hidden="true"], .change-zip-label-sep')) continue;
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    let vis = getComputedStyle(el).visibility !== 'hidden', op = 1;
    for (let e = el; e; e = e.parentElement) op *= +getComputedStyle(e).opacity;
    if (!vis || op < 0.05) continue;
    const c = __contrast(el); if (c < 4.5) { const k = (typeof el.className === 'string' && el.className) || el.tagName; out[k] = { contrast: c, text: el.textContent.trim().slice(0, 30) }; } }
  return out; };
window.__clipped = root => [...root.querySelectorAll('th, td')].filter(e => e.scrollWidth > e.clientWidth + 1)
  .map(e => e.textContent.trim().slice(0, 40));
`;

async function newPage(browser, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', e => page.errs.push(e.message));
  page.on('console', m => m.type() === 'error' && page.errs.push(m.text()));
  await page.addInitScript(PAGE_HELPERS);
  return page;
}
async function open(page, zip) {
  await page.goto('about:blank'); await page.goto(base + '#' + zip);
  await page.waitForSelector('#tableBody tr.data-row', { timeout: 15000 });
  await page.waitForTimeout(150);
}
async function select(page, pairs, enr = 'Self') {
  for (const [c, o] of pairs) {
    await page.locator(`tr.data-row[data-plan-key="${c}|${o}|${enr}"] .td-compare input`)
      .evaluate(e => { e.scrollIntoView({ block: 'center' }); e.click(); });
  }
}
const clear = page => page.locator('#compareBarClear').evaluate(e => e.click());
const tableAlign = page => page.evaluate(() => {
  const ths = [...document.querySelectorAll('#tableHead th')].filter(e => e.offsetParent);
  const tds = [...document.querySelector('#tableBody tr.data-row').children].filter(e => e.offsetParent);
  const bad = ths.filter((th, i) => { const a = th.getBoundingClientRect(), b = tds[i] && tds[i].getBoundingClientRect();
    return !b || Math.abs(a.left - b.left) > 1 || Math.abs(a.width - b.width) > 1; }).map(t => t.textContent.trim().slice(0, 20));
  const de = document.documentElement;
  return { misaligned: bad, cells: [ths.length, tds.length], pageOverflowX: de.scrollWidth - de.clientWidth };
});

async function modalChecks(page, vp, label, pairs) {
  await select(page, pairs);
  await page.locator('#compareBarBtn').evaluate(e => e.click());
  await page.waitForTimeout(300);
  const m = await page.evaluate(n => {
    const body = document.getElementById('compareModalBody');
    const t = body.querySelector('table'); const modal = document.querySelector('.compare-modal');
    const ths = [...t.querySelectorAll('thead th')];
    const rowCells = [...t.querySelector('tbody tr:not(.compare-section-row)').children];
    const footCells = [...t.querySelector('tfoot tr').children];
    const r = e => e.getBoundingClientRect();
    const planW = ths.slice(1).map(th => r(th).width);
    const close = document.getElementById('compareModalClose'); const cr = r(close);
    const hit = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
    const de = document.documentElement; const mr = r(modal);
    return {
      n: ths.length - 1, expectedN: n, tableLayout: getComputedStyle(t).tableLayout,
      labelW: Math.round(r(ths[0]).width), planW: planW.map(Math.round),
      planSpread: Math.max(...planW) - Math.min(...planW),
      columnMismatch: ths.map((th, i) => [r(th).left - r(rowCells[i]).left, r(th).width - r(rowCells[i]).width,
        r(th).left - r(footCells[i]).left]).filter(d => d.some(x => Math.abs(x) > 1)),
      alignMismatch: ths.slice(1).filter((th, i) => getComputedStyle(th).textAlign !== getComputedStyle(rowCells[i + 1]).textAlign).length,
      clipped: __clipped(t),
      modalInWindow: mr.top >= -0.5 && mr.bottom <= innerHeight + 0.5 && mr.left >= -0.5 && mr.right <= innerWidth + 0.5,
      closeVisible: cr.top >= 0 && cr.bottom <= innerHeight && close.contains(hit),
      pageOverflowX: de.scrollWidth - de.clientWidth,
      overflowX: body.scrollWidth - body.clientWidth, overflowY: body.scrollHeight - body.clientHeight,
      lowest: [...t.querySelectorAll('.compare-lowest')].map(e => e.textContent),
      bestText: /\bbest\b/i.test(modal.textContent),
      lowestContrast: [...t.querySelectorAll('.compare-lowest')].map(__contrast),
      headerContrast: [...t.querySelectorAll('.compare-th-plan-name, .compare-th-option, thead .badge-notice')].map(__contrast),
      noteContrast: __contrast(body.querySelector('.compare-note')),
      focusOnOpen: document.activeElement === close,
      sub: document.getElementById('compareModalSub').textContent,
    };
  }, pairs.length);
  const tag = `modal ${vp} ${label}`;
  check(`${tag}: fixed layout, ${pairs.length} plan columns`, m.tableLayout === 'fixed' && m.n === pairs.length, { layout: m.tableLayout, n: m.n });
  check(`${tag}: plan columns equal width (±1px)`, m.planSpread <= 1, { planW: m.planW, labelW: m.labelW });
  check(`${tag}: headers aligned with their values`, m.columnMismatch.length === 0 && m.alignMismatch === 0, m.columnMismatch);
  check(`${tag}: no clipped cells`, m.clipped.length === 0, m.clipped);
  check(`${tag}: modal inside the window, Close visible and clickable`, m.modalInWindow && m.closeVisible, m);
  check(`${tag}: no page-level sideways scroll`, m.pageOverflowX === 0, m.pageOverflowX);
  check(`${tag}: "Lowest" labels, no "Best"`, !m.bestText && m.lowest.every(x => x === 'Lowest') && m.lowest.length >= 1, m.lowest);
  check(`${tag}: contrast >= 4.5 (Lowest, header text, notes)`, [...m.lowestContrast, ...m.headerContrast, m.noteContrast].every(c => c >= 4.5),
    { lowest: m.lowestContrast, header: m.headerContrast, note: m.noteContrast });
  check(`${tag}: focus on Close when opened`, m.focusOnOpen, null);
  check(`${tag}: subtitle names ZIP, enrollment and plan year`, /ZIP \d{5}.*Self enrollment.*\d{4} plan year/.test(m.sub), m.sub);
  await page.screenshot({ path: `${outDir}/modal-${vp}-${label}.png` });

  // Scrolled down: plan names stay at the top of the scroll area; the last row can be reached
  if (m.overflowY > 0) {
    const s = await page.evaluate(() => {
      const body = document.getElementById('compareModalBody'); body.scrollTop = body.scrollHeight;
      const th = body.querySelector('thead th:nth-child(2)').getBoundingClientRect(); const br = body.getBoundingClientRect();
      const foot = body.querySelector('tfoot td').getBoundingClientRect();
      return { theadTopOffset: Math.round(th.top - br.top), footVisible: foot.bottom <= br.bottom + 1 && foot.top >= th.bottom - 1 };
    });
    check(`${tag}: scrolled down, plan-name row stays on top; last row reachable`, Math.abs(s.theadTopOffset) <= 1 && s.footVisible, s);
    await page.screenshot({ path: `${outDir}/modal-${vp}-${label}-scrolled-down.png` });
    await page.evaluate(() => { document.getElementById('compareModalBody').scrollTop = 0; });
  }
  // Scrolled sideways: row labels stay at the left edge, on top of the values
  if (m.overflowX > 0) {
    const s = await page.evaluate(() => {
      const body = document.getElementById('compareModalBody'); body.scrollLeft = body.scrollWidth;
      const lab = body.querySelector('tbody tr:not(.compare-section-row) .compare-td-label'); const r = lab.getBoundingClientRect();
      const corner = body.querySelector('thead th').getBoundingClientRect(); const br = body.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + 8, r.top + r.height / 2);
      return { labelLeftOffset: Math.round(r.left - br.left), cornerLeftOffset: Math.round(corner.left - br.left), labelOnTop: lab.contains(hit) };
    });
    check(`${tag}: scrolled sideways, row labels stay visible`, Math.abs(s.labelLeftOffset) <= 1 && Math.abs(s.cornerLeftOffset) <= 1 && s.labelOnTop, s);
    await page.screenshot({ path: `${outDir}/modal-${vp}-${label}-scrolled-right.png` });
    await page.evaluate(() => { document.getElementById('compareModalBody').scrollLeft = 0; });
  }
  // Keyboard: Tab stays in the dialog, Escape closes, focus returns to Compare
  let inside = true;
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); inside = inside && await page.evaluate(() => document.getElementById('compareOverlay').contains(document.activeElement)); }
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  const after = await page.evaluate(() => ({ open: document.getElementById('compareOverlay').classList.contains('open'), focus: document.activeElement.id }));
  check(`${tag}: Tab stays inside, Escape closes, focus returns`, inside && !after.open && after.focus === 'compareBarBtn', after);
  await clear(page);
  return m;
}

async function resultsChecks(page, vp) {
  await open(page, '22201');
  const a = await tableAlign(page);
  check(`results ${vp}: no page-level sideways scroll`, a.pageOverflowX === 0, a.pageOverflowX);
  check(`results ${vp}: header and body columns aligned`, a.misaligned.length === 0 && a.cells[0] === a.cells[1], a);
  // Expand the first row from the keyboard
  await page.locator('#tableBody .row-expand-btn').first().focus();
  await page.keyboard.press('Enter'); await page.waitForTimeout(450);
  const d = await page.evaluate(() => {
    const btn = document.querySelector('#tableBody .row-expand-btn');
    const panel = document.getElementById(btn.getAttribute('aria-controls'));
    const wrap = document.getElementById('tableWrap').getBoundingClientRect(); const pr = panel.getBoundingClientRect();
    const vals = [...panel.querySelectorAll('.detail-cost-value, .detail-mini-table td, .detail-mini-table th, .detail-brochure a')];
    const outside = vals.filter(v => { const r = v.getBoundingClientRect(); return r.width && (r.right > wrap.right + 1 || r.left < wrap.left - 1); }).map(v => v.textContent.trim().slice(0, 20));
    const hiddenFocusable = [...document.querySelectorAll('#tableBody .detail-panel:not(.open) a')].filter(x => getComputedStyle(x).visibility !== 'hidden').length;
    return { expanded: btn.getAttribute('aria-expanded'), open: panel.classList.contains('open'), focusKept: document.activeElement === btn,
      cutOff: panel.scrollHeight - panel.clientHeight, outside, hiddenFocusable,
      miniHeadContrast: [...panel.querySelectorAll('.detail-mini-table th')].map(__contrast),
      yearSubContrast: [...document.querySelectorAll('#tableHead .th-year-sub')].filter(e => e.offsetParent).map(__contrast) };
  });
  check(`results ${vp}: Enter on the row button expands it (aria-expanded, focus kept)`, d.expanded === 'true' && d.open && d.focusKept, d);
  check(`results ${vp}: detail panel inside the visible table, nothing cut off`, d.outside.length === 0 && d.cutOff <= 1, { outside: d.outside, cutOff: d.cutOff });
  check(`results ${vp}: collapsed detail panels hold no focusable links`, d.hiddenFocusable === 0, d.hiddenFocusable);
  check(`results ${vp}: contrast >= 4.5 (Benefits-by-Year header, year sub-labels)`, [...d.miniHeadContrast, ...d.yearSubContrast].every(c => c >= 4.5),
    { mini: d.miniHeadContrast, yearSub: d.yearSubContrast });
  await page.screenshot({ path: `${outDir}/results-${vp}-expanded.png` });
  // Every plan's detail panel fits (notes, long names, restricted plans), measured open
  const fit = await page.evaluate(() => [...document.querySelectorAll('#tableBody .detail-panel')].map(p => {
    p.classList.add('open'); p.style.transition = 'none'; const over = p.scrollHeight - p.clientHeight;
    p.classList.remove('open'); p.style.transition = ''; return over; }).filter(x => x > 1));
  check(`results ${vp}: every plan's detail panel fits when open`, fit.length === 0, fit);
  // Keyboard sorting on the 2027 column
  const sorted = await page.evaluate(() => { const th = [...document.querySelectorAll('#tableHead th[data-col]')].find(t => /^2027/.test(t.textContent.trim()));
    th.focus(); return th.dataset.col; });
  await page.keyboard.press('Enter');
  const s1 = await page.evaluate(c => { const th = document.querySelector(`#tableHead th[data-col="${c}"]`);
    return { sort: th.getAttribute('aria-sort'), focused: document.activeElement === th }; }, sorted);
  await page.keyboard.press(' ');
  const s2 = await page.evaluate(c => document.querySelector(`#tableHead th[data-col="${c}"]`).getAttribute('aria-sort'), sorted);
  check(`results ${vp}: Enter/Space sort a column (aria-sort, focus kept)`, s1.sort === 'ascending' && s1.focused && s2 === 'descending', { s1, s2 });
  // Whole cell toggles the compare checkbox
  const tap = await page.evaluate(() => { const td = document.querySelector('#tableBody tr.data-row .td-compare'); td.scrollIntoView({ block: 'center' });
    const r = td.getBoundingClientRect(); td.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + 2, clientY: r.top + 2 }));
    return document.querySelector('#tableBody tr.data-row .td-compare input').checked; });
  check(`results ${vp}: clicking the checkbox cell selects the plan`, tap, tap);
  await clear(page);
}

(async () => {
  const browser = await chromium.launch();
  const summary = {};
  for (const [vp, w, h] of VIEWPORTS) {
    const page = await newPage(browser, w, h);
    await resultsChecks(page, vp);
    await open(page, '22201');
    summary[vp] = {};
    for (const [label, pairs] of Object.entries(COMPARISONS)) {
      const m = await modalChecks(page, vp, label, pairs);
      summary[vp][label] = { labelW: m.labelW, planW: m.planW, overflowX: m.overflowX, overflowY: m.overflowY };
    }
    // Label column the same width for 2 and 3 plans
    const lw = Object.values(summary[vp]).map(x => x.labelW);
    check(`modal ${vp}: label column constant`, Math.max(...lw) - Math.min(...lw) <= 1, lw);
    check(`${vp}: no script errors`, page.errs.length === 0, page.errs);
    await page.context().close();
  }

  // ---- States and interactions (1440 and 390) ----
  for (const [vp, w, h] of [['1440', 1440, 900], ['390', 390, 844]]) {
    const page = await newPage(browser, w, h);
    await open(page, '22201');
    const total = await page.locator('#tableBody tr.data-row').count();
    const fill = async v => { await page.fill('#planFilter', v); await page.waitForTimeout(250); };
    const st = () => page.evaluate(() => ({ rows: document.querySelectorAll('#tableBody tr.data-row').length,
      empty: getComputedStyle(document.getElementById('noResults')).display !== 'none', count: document.getElementById('planCount').textContent,
      statClass: document.getElementById('statAvg').className, pageOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    await fill('zzzz'); const zero = await st();
    check(`states ${vp}: 0 results shows the empty state, neutral stats`, zero.rows === 0 && zero.empty && /^0 of \d+ plans shown$/.test(zero.count) && zero.statClass === 'stat-value' && zero.pageOverflowX === 0, zero);
    await page.screenshot({ path: `${outDir}/state-${vp}-0-results.png` });
    await page.locator('#clearFiltersBtn').evaluate(e => e.click()); await page.waitForTimeout(200);
    const cleared = await st();
    check(`states ${vp}: Clear filters restores every plan`, cleared.rows === total && !cleared.empty && await page.inputValue('#planFilter') === '', cleared);
    await fill('MHBP'); const one = await st(); const a1 = await tableAlign(page);
    check(`states ${vp}: 1 result laid out`, one.rows === 1 && a1.misaligned.length === 0 && a1.pageOverflowX === 0, { one, a1 });
    await page.screenshot({ path: `${outDir}/state-${vp}-1-result.png` });
    await fill('SAMBA'); const two = await st(); const a2 = await tableAlign(page);
    check(`states ${vp}: 2 results laid out`, two.rows === 2 && a2.misaligned.length === 0 && a2.pageOverflowX === 0, { two, a2 });
    await fill(''); check(`states ${vp}: many results (${total})`, (await st()).rows === total && total > 20, total);

    // Contrast of all visible text: landing page, results with benefits and an expanded row, comparison
    {
      const low = {};
      await page.goto('about:blank'); await page.goto(base); await page.waitForTimeout(300);
      Object.assign(low, await page.evaluate(() => __lowContrast(document.body)));
      await open(page, '08087');
      await page.locator('#benefitsToggle').evaluate(e => e.click());
      await page.locator('#tableBody .row-expand-btn').first().evaluate(e => e.click()); await page.waitForTimeout(450);
      Object.assign(low, await page.evaluate(() => __lowContrast(document.body)));
      await select(page, [['P3', 'Basic'], ['10', 'Standard']]);
      await page.locator('#compareBarBtn').evaluate(e => e.click()); await page.waitForTimeout(250);
      Object.assign(low, await page.evaluate(() => __lowContrast(document.getElementById('compareOverlay'))));
      await page.keyboard.press('Escape'); await clear(page);
      await page.locator('#benefitsToggle').evaluate(e => e.click());
      check(`states ${vp}: all visible text >= 4.5:1 (landing, results, details, comparison)`, Object.keys(low).length === 0, low);
      await open(page, '22201');
    }
    // Keyboard focus is visible everywhere: ring >= 2px with >= 3:1 contrast against what is behind it
    {
      await select(page, [['44', 'High'], ['10', 'Standard']]);
      await page.locator('#tableBody .row-expand-btn').first().evaluate(e => e.click()); await page.waitForTimeout(450);
      await page.keyboard.press('Tab');   // keyboard modality, so :focus-visible applies to .focus()
      const sels = ['#changeZipBtn', '#enrollmentPills .pill', '#premiumToggle .toggle-btn', '#benefitsToggle', '#tableHead th[data-col]',
        '#tableHead .th-tooltip-icon', '#tableBody .row-expand-btn', '#tableBody .td-compare input', '#tableBody .detail-panel.open a',
        '#compareBarBtn', '#compareBarClear'];
      // read after 300 ms: some buttons animate their outline (transition: all)
      const ring = async list => page.evaluate(async list => { const out = []; for (const sel of list) {
        const el = [...document.querySelectorAll(sel)].find(e => e.getClientRects().length); if (!el) { out.push([sel, 'missing']); continue; }
        el.focus(); await new Promise(r => setTimeout(r, 300)); const cs = getComputedStyle(el); const off = parseFloat(cs.outlineOffset) || 0;
        const behind = __bgOf(off < 0 ? el : el.parentElement); const oc = __rgba(cs.outlineColor);
        const a = __lum(oc), b = __lum(behind); const c = +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2);
        out.push([sel, cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2 ? c : 0]);
      } return out; }, list);
      const res = await ring(sels);
      await page.locator('#compareBarBtn').evaluate(e => e.click()); await page.waitForTimeout(250);
      await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
      res.push(...await ring(['#compareModalClose', '.compare-td-link a']));
      await page.keyboard.press('Escape'); await clear(page);
      check(`states ${vp}: visible keyboard focus ring (>= 3:1) on every control`, res.every(r => typeof r[1] === 'number' && r[1] >= 3), res);
      await open(page, '22201');
    }
    // Compare bar with one plan: visible, Compare disabled; hidden bar is inert
    const inert0 = await page.evaluate(() => document.getElementById('compareBar').hasAttribute('inert'));
    await select(page, [['44', 'High']]);
    const bar1 = await page.evaluate(() => ({ visible: document.getElementById('compareBar').classList.contains('visible'), inert: document.getElementById('compareBar').hasAttribute('inert'),
      disabled: document.getElementById('compareBarBtn').disabled, text: document.getElementById('compareBarCount').textContent }));
    check(`states ${vp}: compare bar from 1 plan (Compare disabled); hidden bar inert`, inert0 && bar1.visible && !bar1.inert && bar1.disabled && bar1.text === '1 of 3 selected', { inert0, bar1 });
    // The bar never covers the footer text when scrolled to the bottom
    const cover = await page.evaluate(async () => { window.scrollTo(0, document.documentElement.scrollHeight); await new Promise(r => setTimeout(r, 400));
      const bar = document.getElementById('compareBar').getBoundingClientRect(); const ps = [...document.querySelectorAll('.site-footer p')].map(p => p.getBoundingClientRect());
      return ps.some(p => p.bottom > bar.top && p.top < bar.bottom); });
    check(`states ${vp}: compare bar does not cover the footer`, !cover, cover);
    // Changing enrollment clears the comparison
    await select(page, [['10', 'Standard']]);
    await page.locator('#enrollmentPills [data-value="Self Plus One"]').evaluate(e => e.click());
    const enr = await page.evaluate(() => ({ checked: document.querySelectorAll('#tableBody .td-compare input:checked').length, bar: document.getElementById('compareBar').classList.contains('visible'),
      pressed: [...document.querySelectorAll('#enrollmentPills .pill')].map(b => b.getAttribute('aria-pressed') + ':' + b.classList.contains('active')) }));
    check(`states ${vp}: changing enrollment clears the comparison; pressed state follows`, enr.checked === 0 && !enr.bar && enr.pressed.join() === 'false:false,true:true,false:false', enr);
    // Total Premium: labels change; comparison note explains it shows the employee share
    await page.locator('#premiumToggle [data-value="total"]').evaluate(e => e.click());
    await select(page, [['44', 'High'], ['10', 'Standard']], 'Self Plus One');
    await page.locator('#compareBarBtn').evaluate(e => e.click()); await page.waitForTimeout(250);
    const tot = await page.evaluate(() => ({ sub: [...document.querySelectorAll('#tableHead .th-year-sub')].map(e => e.textContent),
      note: document.querySelector('.compare-note').textContent, section: document.querySelector('.compare-section-label').textContent,
      sub2: document.getElementById('compareModalSub').textContent }));
    check(`states ${vp}: Total Premium view labelled; comparison says it shows the employee share`,
      tot.sub.every(s => /^Total/.test(s)) && /always shows the employee share/.test(tot.note) && /Employee/.test(tot.section) && /Self Plus One enrollment/.test(tot.sub2), tot);
    await page.screenshot({ path: `${outDir}/state-${vp}-total-compare.png` });
    await page.keyboard.press('Escape');
    // Changing ZIP clears the comparison, the expanded row and the name filter
    await page.locator('#tableBody tr.data-row .row-expand-btn').first().evaluate(e => e.click());
    await fill('Aetna');
    await page.locator('#changeZipBtn').evaluate(e => e.click()); await page.waitForTimeout(200);
    await page.fill('#zipInput', '20001'); await page.locator('#searchBtn').evaluate(e => e.click());
    await page.waitForSelector('#tableBody tr.data-row'); await page.waitForTimeout(200);
    const zip = await page.evaluate(() => ({ badge: document.getElementById('zipBadge').textContent, checked: document.querySelectorAll('#tableBody .td-compare input:checked').length,
      open: document.querySelectorAll('.detail-panel.open').length, filter: document.getElementById('planFilter').value,
      bar: document.getElementById('compareBar').classList.contains('visible') }));
    check(`states ${vp}: new ZIP clears comparison, expanded row and name filter`, /20001/.test(zip.badge) && zip.checked === 0 && zip.open === 0 && zip.filter === '' && !zip.bar, zip);
    // Matrix: enrollment x premium view x benefits
    const bad = [];
    for (const enrl of ['Self', 'Self Plus One', 'Self & Family']) {
      await page.locator(`#enrollmentPills [data-value="${enrl}"]`).evaluate(e => e.click());
      for (const view of ['emp', 'total']) {
        await page.locator(`#premiumToggle [data-value="${view}"]`).evaluate(e => e.click());
        for (const ben of [false, true]) {
          if ((await page.getAttribute('#benefitsToggle', 'aria-pressed') === 'true') !== ben) await page.locator('#benefitsToggle').evaluate(e => e.click());
          const t = await tableAlign(page);
          if (t.misaligned.length || t.pageOverflowX) bad.push({ enrl, view, ben, t });
        }
      }
    }
    check(`states ${vp}: 12-case matrix aligned, no page sideways scroll`, bad.length === 0, bad);
    // Partial-ZIP and restricted badges: readable in the table and the comparison header
    await open(page, '08087');
    await select(page, [['P3', 'Basic'], ['10', 'Standard']]);
    await page.locator('#compareBarBtn').evaluate(e => e.click()); await page.waitForTimeout(250);
    const notice = await page.evaluate(() => ({ table: [...document.querySelectorAll('#tableBody .badge-notice')].map(b => [b.textContent, __contrast(b)]),
      modal: [...document.querySelectorAll('.compare-table .badge-notice')].map(b => [b.textContent, __contrast(b)]) }));
    check(`states ${vp}: Part of ZIP / Restricted badges readable (>= 4.5)`, notice.modal.length > 0 && [...notice.table, ...notice.modal].every(x => x[1] >= 4.5),
      { modal: notice.modal, tableKinds: [...new Set(notice.table.map(x => x[0]))], minTable: Math.min(...notice.table.map(x => x[1])) });
    await page.screenshot({ path: `${outDir}/state-${vp}-partial-compare.png` });
    check(`states ${vp}: no script errors`, page.errs.length === 0, page.errs);
    await page.context().close();
  }
  await browser.close();
  const failed = checks.filter(c => !c.pass);
  fs.writeFileSync(`${outDir}/final_checks.json`, JSON.stringify({ total: checks.length, failed: failed.length, summary, checks }, null, 1));
  console.log(`${checks.length} checks, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
