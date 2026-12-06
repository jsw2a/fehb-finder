// UI layout checks for FEHB Finder (Dec 2026 frontend review).
// Usage: node audit/tools/ui_layout_check.js <site-url> <out-dir> [widths, default 1440,390]
// Serve fehb-compare/ first (e.g. python3 -m http.server 8771 --directory fehb-compare).
// Measures header/body column alignment, page-level horizontal overflow, detail-row colspans,
// rows hidden under headers, comparison-modal gap/overlap/badge contrast/numeric alignment,
// keyboard focus (open, Tab trap, Escape, focus return), sort fallback when benefit columns hide,
// and badges for restricted / partial-ZIP plans; saves screenshots and results.json.
// Visual QA: node qa.js <baseUrl> <outDir> [widths comma] 
const { chromium } = require('playwright');
const fs = require('fs');
const [base, outDir, widthsArg] = process.argv.slice(2);
const widths = (widthsArg || '1440,390').split(',').map(Number);
fs.mkdirSync(outDir, { recursive: true });
const TRIO = [['34','HDHP'],['47','CDHP'],['N6','CDHP']];

function contrast(fg, bg) {
  const lum = c => { const [r,g,b] = c.map(v => { v/=255; return v<=0.03928? v/12.92 : Math.pow((v+0.055)/1.055,2.4); }); return 0.2126*r+0.7152*g+0.0722*b; };
  const a = lum(fg), b = lum(bg); return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
}

async function open(page, zip) {
  await page.goto('about:blank'); await page.goto(base + '#' + zip);
  await page.waitForSelector('#tableBody tr.data-row');
}
async function select(page, pairs, enr='Self') {
  for (const [c,o] of pairs) {
    await page.locator(`tr.data-row[data-plan-key="${c}|${o}|${enr}"]`).evaluate(e => e.scrollIntoView({ block: 'center' }));
    await page.locator(`tr.data-row[data-plan-key="${c}|${o}|${enr}"] .td-compare input`).evaluate(e => e.click());
  }
}
const measureTable = (page) => page.evaluate(() => {
  const ths = [...document.querySelectorAll('#tableHead th')].filter(e => e.offsetParent);
  const row = document.querySelector('#tableBody tr.data-row');
  const tds = [...row.children].filter(e => e.offsetParent);
  const mis = [];
  ths.forEach((th, i) => { const a = th.getBoundingClientRect(), b = tds[i] && tds[i].getBoundingClientRect();
    if (!b || Math.abs(a.left-b.left) > 1 || Math.abs(a.width-b.width) > 1) mis.push([th.textContent.trim().slice(0,20), Math.round(a.left), b && Math.round(b.left)]); });
  const de = document.documentElement;
  const detail = document.querySelector('#tableBody tr.detail-row td');
  return { headCells: ths.length, rowCells: tds.length, misaligned: mis, detailColspan: detail && detail.colSpan,
    totalCols: row.children.length, pageOverflowX: de.scrollWidth - de.clientWidth,
    wrapOverflowX: (w => w.scrollWidth - w.clientWidth)(document.getElementById('tableWrap')) };
});
const measureModal = (page) => page.evaluate((contrastSrc) => {
  const contrast = (0, eval)("(" + contrastSrc + ")");
  const rgb = s => (s.match(/[\d.]+/g)||[]).slice(0,4).map(Number);
  const body = document.getElementById('compareModalBody');
  const head = document.querySelector('.compare-modal-header').getBoundingClientRect();
  const thead = body.querySelector('thead').getBoundingClientRect();
  const firstRow = body.querySelector('tbody tr').getBoundingClientRect();
  const firstLabel = body.querySelector('tbody tr:not(.compare-section-row) .compare-td-label');
  const r = firstLabel.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + 5, r.top + r.height/2);
  const badges = [...body.querySelectorAll('thead .plan-type-badge, thead .plan-structure-badge, .compare-td-value .plan-type-badge, .compare-td-value .plan-structure-badge')].map(b => {
    const cs = getComputedStyle(b); let bg = rgb(cs.backgroundColor), el = b;
    while (bg.length === 4 && bg[3] === 0 && el.parentElement) { el = el.parentElement; bg = rgb(getComputedStyle(el).backgroundColor); }
    return { text: b.textContent, ratio: +contrast(rgb(cs.color).slice(0,3), bg.slice(0,3)).toFixed(2) };
  });
  const align = sel => [...body.querySelectorAll(sel)].map(td => getComputedStyle(td).textAlign);
  const de = document.documentElement;
  return {
    gapBelowTitle: Math.round(thead.top - head.bottom), theadPosition: getComputedStyle(body.querySelector('thead')).position,
    firstRowHiddenUnderHeader: thead.bottom > firstRow.top + 1, firstRowLabel: firstLabel.textContent, firstRowHitIsItself: firstLabel.contains(hit),
    rowLabels: [...body.querySelectorAll('tbody .compare-td-label, tfoot .compare-td-label')].map(t => t.textContent),
    badges, bodyAlign: [...new Set(align('tbody td.compare-td-value'))], footAlign: [...new Set(align('tfoot td.compare-td-value'))],
    links: [...body.querySelectorAll('a')].map(a => ({ href: a.href, target: a.target, rel: a.rel })),
    modalOverflowX: body.scrollWidth - body.clientWidth, pageOverflowX: de.scrollWidth - de.clientWidth,
    focus: document.activeElement && (document.activeElement.id || document.activeElement.className),
  };
}, contrast.toString());

(async () => {
  const b = await chromium.launch(); const results = {};
  for (const w of widths) {
    const ctx = await b.newContext({ viewport: { width: w, height: w < 600 ? 844 : 900 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage(); const errs = [];
    page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type()==='error' && errs.push(m.text()));
    const R = results[w] = {};
    await open(page, '22201');
    await page.click('.row-hint-dismiss').catch(()=>{});
    R.hidden = await measureTable(page);
    R.firstRowCovered = await page.evaluate(() => { const row = document.querySelector('#tableBody tr.data-row'); const r = row.getBoundingClientRect();
      const th = document.querySelector('#planTable thead').getBoundingClientRect(); return { theadBottom: Math.round(th.bottom), firstRowTop: Math.round(r.top), covered: th.bottom > r.top + 1,
      blankAboveHead: Math.round(th.top - document.getElementById('tableWrap').getBoundingClientRect().top) }; });
    await page.screenshot({ path: `${outDir}/${w}-table-benefits-hidden.png` });
    await page.locator('#benefitsToggle').evaluate(e => e.click()); await page.waitForTimeout(200);
    R.shown = await measureTable(page);
    await page.screenshot({ path: `${outDir}/${w}-table-benefits-shown.png` });
    // expanded detail with brochure link
    const row34 = page.locator('tr.data-row[data-plan-key="34|HDHP|Self"]');
    await row34.evaluate(e => e.scrollIntoView({ block: 'center' }));
    R.stickyCoversRowAtTop = await row34.evaluate(e => { e.scrollIntoView({ block: 'start' }); const r = e.getBoundingClientRect();
      const hit = document.elementFromPoint(Math.max(r.left, 0) + 20, r.top + 4); return !e.contains(hit); });
    await row34.evaluate(e => e.scrollIntoView({ block: 'center' }));
    R.stickyGeom = await page.evaluate(() => ({ header: document.querySelector('.results-header').getBoundingClientRect().height,
      theadTop: getComputedStyle(document.querySelector('#planTable thead')).top }));
    await row34.locator('.plan-name-cell').evaluate(e => e.click()); await page.waitForTimeout(450);
    const det = page.locator('tr.detail-row[data-detail-for="34|HDHP|Self"]');
    await det.screenshot({ path: `${outDir}/${w}-expanded-detail.png` });
    R.detailLink = await det.locator('a').first().evaluate(a => ({ href: a.href, target: a.target, rel: a.rel, visible: a.getBoundingClientRect().width > 0 }));
    R.shownExpanded = await measureTable(page);
    // toggle back to hidden with an expanded row
    await page.locator('#benefitsToggle').evaluate(e => e.click()); await page.waitForTimeout(200);
    R.hiddenAfterToggle = await measureTable(page);
    R.expandedKept = await page.evaluate(() => !!document.querySelector('.detail-panel.open'));
    // compare modal
    await select(page, TRIO);
    await page.locator('#compareBarBtn').evaluate(e => e.click()); await page.waitForTimeout(300);
    R.modal3 = await measureModal(page);
    await page.locator('.compare-modal').screenshot({ path: `${outDir}/${w}-compare-3.png` });
    // keyboard: Tab cycles inside the dialog
    const tabbed = [];
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); tabbed.push(await page.evaluate(() => { const a = document.activeElement; return document.getElementById('compareOverlay').contains(a); })); }
    R.tabStaysInDialog = tabbed.every(Boolean);
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    R.escapeClosed = await page.evaluate(() => !document.getElementById('compareOverlay').classList.contains('open'));
    R.focusAfterClose = await page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.tagName));
    // two-plan compare
    await page.locator('#compareBarClear').evaluate(e => e.click());
    await select(page, [['34','HDHP'],['47','CDHP']]);
    await page.locator('#compareBarBtn').evaluate(e => e.click()); await page.waitForTimeout(300);
    R.modal2 = await measureModal(page);
    await page.locator('.compare-modal').screenshot({ path: `${outDir}/${w}-compare-2.png` });
    await page.keyboard.press('Escape');
    // long names + restricted badge
    await page.locator('#compareBarClear').evaluate(e => e.click());
    await select(page, [['10','Standard'],['E3','High'],['40','High']]);
    await page.locator('#compareBarBtn').evaluate(e => e.click()); await page.waitForTimeout(300);
    R.modalLong = await measureModal(page);
    await page.locator('.compare-modal').screenshot({ path: `${outDir}/${w}-compare-long-restricted.png` });
    await page.keyboard.press('Escape');
    await page.locator('#compareBarClear').evaluate(e => e.click());
    // sort by a benefit column, then hide benefits
    await page.locator('#benefitsToggle').evaluate(e => e.click());
    await page.locator('#tableHead th[data-col="7"]').evaluate(e => e.click());
    const sortedBefore = await page.evaluate(() => document.querySelector('#tableHead th.sorted').textContent.trim());
    await page.locator('#benefitsToggle').evaluate(e => e.click());
    R.sortAfterHidingSortedColumn = { before: sortedBefore, after: await page.evaluate(() => { const t = document.querySelector('#tableHead th.sorted'); return t ? t.textContent.trim().slice(0, 18) : null; }),
      firstPlan: await page.evaluate(() => document.querySelector('#tableBody tr.data-row').dataset.planKey) };
    // matrix: enrollment types x premium view x benefits
    R.matrix = [];
    for (const enr of ['Self', 'Self Plus One', 'Self & Family']) {
      await page.locator(`#enrollmentPills [data-value="${enr}"]`).evaluate(e => e.click());
      for (const view of ['emp', 'total']) {
        await page.locator(`#premiumToggle [data-value="${view}"]`).evaluate(e => e.click());
        for (const ben of [false, true]) {
          const on = await page.evaluate(() => document.getElementById('benefitsToggle').getAttribute('aria-pressed') === 'true');
          if (on !== ben) await page.locator('#benefitsToggle').evaluate(e => e.click());
          const m = await measureTable(page);
          R.matrix.push({ enr, view, ben, misaligned: m.misaligned.length, pageOverflowX: m.pageOverflowX, colspanOk: m.detailColspan === m.totalCols,
            firstRowCovered: await page.evaluate(() => { const r = document.querySelector('#tableBody tr.data-row').getBoundingClientRect(); return document.querySelector('#planTable thead').getBoundingClientRect().bottom > r.top + 1; }) });
        }
      }
    }
    // partial-ZIP badge
    await open(page, '08087');
    R.partial = await page.evaluate(() => [...document.querySelectorAll('.badge-notice')].map(b => b.textContent));
    await page.locator('#enrollmentPills [data-value="Self"]').evaluate(e => e.click());
    await page.locator('tr.data-row[data-plan-key="P3|Basic|Self"]').evaluate(e => e.scrollIntoView({ block: 'center' }));
    await page.locator('tr.data-row[data-plan-key="P3|Basic|Self"]').screenshot({ path: `${outDir}/${w}-partial-badge-row.png` });
    R.errors = errs; await ctx.close();
  }
  fs.writeFileSync(`${outDir}/results.json`, JSON.stringify(results, null, 1));
  console.log(JSON.stringify(results, null, 1)); await b.close();
})();
