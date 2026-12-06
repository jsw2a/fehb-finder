/*
 * Browser audit of FEHB Finder calculations.
 *
 * Loads the real site in headless Chromium, searches ZIP codes, switches
 * enrollment type / premium type / filters / sorting, opens detail panels and the
 * compare modal, reads what is actually rendered, and compares every number with
 * values computed here independently of app.js:
 *   - premiums, deductible, out-of-pocket max and HSA/HRA come from the independent
 *     OPM PUF parser output (audit/reference_puf.json) plus the documented
 *     brochure-based overrides (pipeline/overrides.json) - NOT from data.json;
 *   - the list of plans for a ZIP comes from data.json (geography is audited
 *     separately against OPM's comparison tool).
 *
 * Usage: node audit/tools/browser_audit.js <site-url> <data.json> <out.json> [screenshot-dir]
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const [siteUrl, dataPath, outPath, shotDir] = process.argv.slice(2);
const ROOT = path.resolve(__dirname, '..', '..');
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const ref = JSON.parse(fs.readFileSync(path.join(ROOT, 'audit', 'reference_puf.json'), 'utf8'));
const overrides = JSON.parse(fs.readFileSync(path.join(ROOT, 'pipeline', 'overrides.json'), 'utf8'));

const YEARS = data.years.slice(-3);
const LATEST = YEARS[YEARS.length - 1];
const ZIPS = ['22201', '20001', '10001', '02108', '15213', '30303', '60601', '77002', '80202', '98101',
  '99501', '96813', '00901', '00680', '59001', '04730', '33101', '22121', '92331', '87102',
  '76701', '89101', '44113', '92101', '84101', '09011', '96910'];
const ENROLLMENTS = ['Self', 'Self Plus One', 'Self & Family'];

// ---------- independent truth ----------
const ovr = {};
for (const o of overrides.benefits) for (const ec of o.codes) ovr[`${ec}|${o.field}_${o.year}`] = o.value;
function truth(ec, field, year) {
  const k = `${ec}|${field}_${year}`;
  if (k in ovr) return ovr[k];
  const r = (ref[String(year)] || {})[ec];
  if (!r || !r.in_rates) return null;
  const v = r[field];
  if (v == null && (field === 'ded' || field === 'hsa')) return 0;
  return v == null ? null : v;
}

// ---------- formatting identical to what a reader sees ----------
const money2 = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = n => '$' + Math.round(n).toLocaleString('en-US');
const pct = n => (n > 0 ? '+' : '') + n.toFixed(1) + '%';
const change = (a, b) => (a != null && b != null && a > 0) ? ((b - a) / a) * 100 : null;
const effCost = (ec) => { const e = truth(ec, 'emp', LATEST); return e == null ? null : e * 26 - (truth(ec, 'hsa', LATEST) || 0); };

function expectedPlans(zip, enrollment) {
  const set = data.plan_sets[data.zip_index[zip]];
  const pairs = new Set(set.map(e => e[0] + '|' + e[1]));
  return data.plans.filter(p => pairs.has(p.plan_code + '|' + p.option) && p.enrollment === enrollment);
}

function statsFor(plans, prem) {
  const ch = [];
  for (const p of plans) {
    const c = change(truth(p.enrollment_code, prem, YEARS[1]), truth(p.enrollment_code, prem, YEARS[2]));
    if (c != null) ch.push(c);
  }
  if (!ch.length) return { avg: '—', median: '—', dec: '0', inc: '0' };
  const s = ch.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  const med = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  return { avg: pct(ch.reduce((a, b) => a + b, 0) / ch.length), median: pct(med),
    dec: String(ch.filter(c => c < 0).length), inc: String(ch.filter(c => c > 0).length) };
}

function expectedRow(p, prem) {
  const ec = p.enrollment_code;
  const row = {};
  for (const y of YEARS) { const v = truth(ec, prem, y); row[String(y)] = v == null ? '—' : money2(v); }
  const c1 = change(truth(ec, prem, YEARS[1]), truth(ec, prem, YEARS[2]));
  const c2 = change(truth(ec, prem, YEARS[0]), truth(ec, prem, YEARS[2]));
  row['1-Yr Chg'] = c1 == null ? '—' : pct(c1);
  row[`${YEARS.length - 1}-Yr Chg`] = c2 == null ? '—' : pct(c2);
  const ecst = effCost(ec);
  row['Eff. Annual Cost'] = ecst == null ? '—' : money0(ecst);
  const d = truth(ec, 'ded', LATEST), o = truth(ec, 'oopm', LATEST), h = truth(ec, 'hsa', LATEST);
  row['Deductible'] = d == null ? '—' : money0(d);
  row['Out-of-Pocket Max'] = o == null ? '—' : money0(o);
  row['HSA/HRA'] = h != null && h > 0 ? money0(h) : '—';
  return row;
}

// ---------- page helpers ----------
async function readTable(page) {
  return page.evaluate(() => {
    // column label = the header's leading text node (tooltip / sub-label spans excluded)
    const heads = [...document.querySelectorAll('#tableHead th')].map(th => th.firstChild && th.firstChild.nodeType === 3 ? th.firstChild.textContent.trim() : '');
    return [...document.querySelectorAll('#tableBody tr.data-row')].map(tr => {
      const cells = [...tr.children];
      const out = { key: tr.dataset.planKey };
      cells.forEach((td, i) => { if (heads[i]) out[heads[i]] = td.textContent.trim(); });
      out._badges = [...tr.querySelectorAll('.badge-notice')].map(b => b.textContent.trim());
      return out;
    });
  });
}
const readStats = page => page.evaluate(() => ({
  avg: document.getElementById('statAvg').textContent.trim(),
  median: document.getElementById('statMedian').textContent.trim(),
  dec: document.getElementById('statDecreased').textContent.trim(),
  inc: document.getElementById('statIncreased').textContent.trim(),
  count: document.getElementById('planCount').textContent.trim(),
}));
const click = (page, sel) => page.$eval(sel, el => el.click());

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: shotDir ? 2 : 1 });
  const consoleErrors = [];
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', e => consoleErrors.push(String(e)));
  await page.goto(siteUrl, { waitUntil: 'networkidle' });
  if (shotDir) { fs.mkdirSync(shotDir, { recursive: true }); await page.screenshot({ path: path.join(shotDir, '01-landing.png') }); }

  const checks = { total: 0, failed: 0 };
  const failures = [];
  const fail = (ctx, what, expected, actual) => { checks.failed++; failures.push({ ...ctx, what, expected, actual }); };
  const eq = (ctx, what, expected, actual) => { checks.total++; if (expected !== actual) fail(ctx, what, expected, actual); };

  async function search(zip) {
    await page.fill('#zipInput', zip);
    await click(page, '#searchBtn');
    await page.waitForTimeout(150);
  }
  async function back() { await click(page, '#changeZipBtn'); await page.waitForTimeout(120); }

  // benefits columns on (persists across searches)
  await search(ZIPS[0]);
  await click(page, '#benefitsToggle');
  await back();

  for (const zip of ZIPS) {
    const inData = zip in data.zip_index;
    await search(zip);
    const err = await page.$eval('#zipError', e => e.textContent.trim());
    if (!inData) { eq({ zip }, 'not-found message', true, err.includes('not found')); continue; }
    for (const enr of ENROLLMENTS) {
      await click(page, `#enrollmentPills .pill[data-value="${enr}"]`);
      for (const prem of ['emp', 'total']) {
        await click(page, `#premiumToggle [data-value="${prem}"]`);
        await page.waitForTimeout(60);
        const ctx = { zip, enrollment: enr, premium: prem };
        const exp = expectedPlans(zip, enr);
        const rows = await readTable(page);
        const st = await readStats(page);
        eq(ctx, 'plan count text', `${exp.length} plans available`, st.count);
        const expKeys = exp.map(p => `${p.plan_code}|${p.option}|${p.enrollment}`).sort();
        eq(ctx, 'plan list', JSON.stringify(expKeys), JSON.stringify(rows.map(r => r.key).sort()));
        const es = statsFor(exp, prem);
        for (const k of ['avg', 'median', 'dec', 'inc']) eq(ctx, 'stat ' + k, es[k], st[k]);
        // default order: effective annual cost ascending, plans without a cost last
        const costs = rows.map(r => r['Eff. Annual Cost']).map(t => t === '—' ? Infinity : Number(t.replace(/[$,]/g, '')));
        eq(ctx, 'sorted by eff. annual cost', true, costs.every((c, i) => i === 0 || costs[i - 1] <= c));
        const byKey = Object.fromEntries(exp.map(p => [`${p.plan_code}|${p.option}|${p.enrollment}`, p]));
        for (const r of rows) {
          const p = byKey[r.key];
          if (!p) continue;
          const want = expectedRow(p, prem);
          for (const [col, v] of Object.entries(want)) {
            if (col in r) eq({ ...ctx, code: p.enrollment_code }, col, v, r[col]);
            else eq({ ...ctx, code: p.enrollment_code }, 'column present: ' + col, true, false);
          }
        }
      }
    }
    await click(page, '#premiumToggle [data-value="emp"]');
    await click(page, '#enrollmentPills .pill[data-value="Self"]');
    if (shotDir && zip === '22201') await page.screenshot({ path: path.join(shotDir, '02-results-22201-self-benefits.png'), fullPage: false });
    await back();
  }

  // ---------- filters update the count and the statistics ----------
  await search('22201');
  const self22201 = expectedPlans('22201', 'Self');
  for (const [group, value, pred] of [
    ['planTypePills', 'HDHP', p => p.plan_type === 'HDHP'],
    ['planTypePills', 'CDHP', p => p.plan_type === 'CDHP'],
    ['planStructurePills', 'HMO', p => p.plan_structure === 'HMO'],
  ]) {
    await click(page, `#${group} .pill[data-value="${value}"]`);
    const subset = self22201.filter(pred);
    const st = await readStats(page);
    const ctx = { zip: '22201', filter: value };
    eq(ctx, 'filtered count', `${subset.length} of ${self22201.length} plans shown`, st.count);
    const es = statsFor(subset, 'emp');
    for (const k of ['avg', 'median', 'dec', 'inc']) eq(ctx, 'filtered stat ' + k, es[k], st[k]);
    await click(page, `#${group} .pill[data-value="All"]`);
  }
  await page.fill('#planFilter', 'kaiser');
  await page.dispatchEvent('#planFilter', 'input');
  await page.waitForTimeout(200);
  {
    const subset = self22201.filter(p => (p.plan_name + p.plan_code + p.option + p.plan_structure).toLowerCase().includes('kaiser'));
    const rows = await readTable(page);
    eq({ zip: '22201', filter: 'name kaiser' }, 'name filter rows', subset.length, rows.length);
  }
  await page.fill('#planFilter', '');
  await page.dispatchEvent('#planFilter', 'input');

  // ---------- sorting ----------
  for (const [label, dir] of [[String(LATEST), 'asc'], [String(LATEST), 'desc'], ['1-Yr Chg', 'asc']]) {
    await page.evaluate(l => {
      const th = [...document.querySelectorAll('#tableHead th')].find(t => t.firstChild && t.firstChild.nodeType === 3 && t.firstChild.textContent.trim() === l);
      th.click();
    }, label);
    const vals = (await readTable(page)).map(r => r[label]).filter(t => t !== '—').map(t => Number(t.replace(/[$,%+]/g, '')));
    const ok = vals.every((v, i) => i === 0 || (dir === 'asc' ? vals[i - 1] <= v : vals[i - 1] >= v));
    eq({ zip: '22201', sort: label + ' ' + dir }, 'sorted', true, ok);
  }

  // ---------- detail panel ----------
  const rows22201 = await readTable(page);
  const firstKey = rows22201[0].key;
  await page.evaluate(k => document.querySelector(`#tableBody tr.data-row[data-plan-key="${CSS.escape(k)}"] .plan-name-cell`).click(), firstKey);
  await page.waitForTimeout(250);
  const detail = await page.evaluate(() => {
    const d = document.querySelector('.detail-panel-inner');
    if (!d) return null;
    const rows = [...d.querySelectorAll('.detail-cost-row')].map(r => [r.querySelector('.detail-cost-label')?.textContent.trim(), r.querySelector('.detail-cost-value')?.textContent.trim()]);
    const a = d.querySelector('.detail-brochure a');
    return { rows, brochureHref: a ? a.href : null, brochureText: a ? a.textContent.trim() : d.querySelector('.detail-brochure')?.textContent.trim() };
  });
  {
    const p = self22201.find(x => `${x.plan_code}|${x.option}|${x.enrollment}` === firstKey);
    const ec = p.enrollment_code;
    const emp = truth(ec, 'emp', LATEST), hsa = truth(ec, 'hsa', LATEST) || 0;
    const m = Object.fromEntries(detail.rows);
    const ctx = { zip: '22201', detail: ec };
    eq(ctx, 'detail biweekly', money2(emp), m[`Biweekly Premium (${LATEST})`]);
    eq(ctx, 'detail x26', money0(emp * 26), m['× 26 pay periods']);
    if (hsa > 0) eq(ctx, 'detail HSA', '−' + money0(hsa), m['− HSA/HRA Passthrough']);
    eq(ctx, 'detail eff cost', money0(emp * 26 - hsa), m['Eff. Annual Cost']);
    eq(ctx, 'detail brochure link', p.brochure_url || null, detail.brochureHref);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, '03-detail-panel.png') });
  }

  // ---------- compare modal (first three rows) ----------
  await click(page, '#changeZipBtn'); await page.waitForTimeout(120);
  await search('22201');
  const keys = (await readTable(page)).slice(0, 3).map(r => r.key);
  for (const k of keys) await page.evaluate(k => document.querySelector(`#tableBody tr.data-row[data-plan-key="${CSS.escape(k)}"] .td-compare input`).click(), k);
  await click(page, '#compareBarBtn');
  await page.waitForTimeout(300);
  const cmp = await page.evaluate(() => {
    const t = document.querySelector('#compareModalBody table');
    // value cells only (the row label is a <th>); the figure is the cell's first text node, before the "Lowest" tag
    const foot = [...t.querySelectorAll('tfoot td.compare-td-value')].map(td => ({ text: td.firstChild.textContent.trim(),
      best: td.classList.contains('best-value') && !!td.querySelector('.compare-lowest') }));
    return { foot };
  });
  {
    const ps = keys.map(k => self22201.find(x => `${x.plan_code}|${x.option}|${x.enrollment}` === k));
    const costs = ps.map(p => effCost(p.enrollment_code));
    const min = Math.min(...costs);
    ps.forEach((p, i) => {
      eq({ compare: p.enrollment_code }, 'compare eff cost', money0(costs[i]), cmp.foot[i].text);
      eq({ compare: p.enrollment_code }, 'compare best-value highlight', costs[i] === min, cmp.foot[i].best);
    });
    if (shotDir) await page.screenshot({ path: path.join(shotDir, '04-compare-modal.png') });
  }
  await click(page, '#compareModalClose');
  // Changing enrollment type clears the selection: the compare bar must disappear too.
  await click(page, '#enrollmentPills .pill[data-value="Self Plus One"]');
  await page.waitForTimeout(100);
  eq({ zip: '22201' }, 'compare bar hidden after selection is cleared', false,
    await page.$eval('#compareBar', el => el.classList.contains('visible')));
  await click(page, '#enrollmentPills .pill[data-value="Self"]');

  // ---------- notices (partial ZIP / restricted plans) ----------
  const partialZip = Object.keys(data.zip_index).find(z => data.plan_sets[data.zip_index[z]].some(e => e[2] === 'partial'));
  const notice = { partialZip: partialZip || null };
  if (partialZip) {
    await back(); await search(partialZip);
    const rows = await readTable(page);
    const partialPairs = new Set(data.plan_sets[data.zip_index[partialZip]].filter(e => e[2] === 'partial').map(e => e[0] + '|' + e[1]));
    for (const r of rows) {
      const isPartial = partialPairs.has(r.key.split('|').slice(0, 2).join('|'));
      eq({ zip: partialZip, code: r.key }, '"Part of ZIP" badge', isPartial, r._badges.includes('Part of ZIP'));
    }
    if (shotDir) {
      const k = rows.find(r => r._badges.includes('Part of ZIP'));
      if (k) {
        await page.evaluate(key => {
          const tr = document.querySelector(`#tableBody tr.data-row[data-plan-key="${CSS.escape(key)}"]`);
          tr.querySelector('.plan-name-cell').click();
        }, k.key);
        await page.waitForTimeout(300);
        await page.evaluate(key => document.querySelector(`#tableBody tr.data-row[data-plan-key="${CSS.escape(key)}"]`).scrollIntoView({ block: 'center' }), k.key);
        await page.waitForTimeout(200);
      }
      await page.screenshot({ path: path.join(shotDir, '05-partial-zip-' + partialZip + '.png') });
    }
  }
  {
    await back(); await search('22201');
    const rows = await readTable(page);
    for (const r of rows) {
      const restricted = ['40', '43'].includes(r.key.split('|')[0]);
      // OPM lists plans 40 and 43 as "open only to specific groups": they must be labelled.
      eq({ zip: '22201', code: r.key }, '"Restricted" badge', restricted, r._badges.includes('Restricted'));
    }
    const rk = rows.find(r => r.key.startsWith('43|'));
    if (shotDir && rk) {
      await page.evaluate(key => document.querySelector(`#tableBody tr.data-row[data-plan-key="${CSS.escape(key)}"] .plan-name-cell`).click(), rk.key);
      await page.waitForTimeout(300);
      await page.evaluate(key => document.querySelector(`#tableBody tr.data-row[data-plan-key="${CSS.escape(key)}"]`).scrollIntoView({ block: 'start' }), rk.key);
      await page.evaluate(() => window.scrollBy(0, -150));
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(shotDir, '06-restricted-plan-note.png') });
    }
  }

  await browser.close();
  const summary = { site: siteUrl, data: dataPath, zips_checked: ZIPS.length, checks: checks.total, failed: checks.failed, consoleErrors };
  fs.writeFileSync(outPath, JSON.stringify({ summary, failures }, null, 1));
  console.log(JSON.stringify(summary, null, 1));
  const byWhat = {};
  for (const f of failures) byWhat[f.what] = (byWhat[f.what] || 0) + 1;
  console.log('failures by check:', JSON.stringify(byWhat));
})().catch(e => { console.error(e); process.exit(1); });
