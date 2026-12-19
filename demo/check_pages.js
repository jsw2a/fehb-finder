// Checks the demonstration features added by demo/build_pages.py: notice, links, sample ZIP
// buttons, FEHB Finder name and the hint for ZIP codes outside the demo.
// Usage: python3 demo/build_pages.py --out _site/fehb-finder
//        python3 -m http.server 8000 --directory _site   (then, in another terminal)
//        node demo/check_pages.js http://localhost:8000/fehb-finder/ _site-shots
const { chromium } = require('playwright');
const [base, out] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(); const res = [];
  const ok = (name, cond, extra) => res.push((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : ''));
  for (const [vp, w, h] of [['desktop', 1440, 900], ['phone', 390, 844]]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: vp === 'phone' });
    const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    const failed = []; p.on('requestfailed', r => failed.push(r.url()));
    await p.goto(base); await p.waitForSelector('.demo-banner'); await p.waitForTimeout(800);
    ok(`${vp}: page title`, (await p.title()).startsWith('FEHB Finder'), await p.title());
    ok(`${vp}: landing title`, (await p.textContent('.landing-title')).trim() === 'FEHB Finder');
    ok(`${vp}: notice says 27 sample ZIP codes`, /27 sample ZIP codes/.test(await p.textContent('.demo-banner')));
    ok(`${vp}: link to full site`, await p.$eval('.demo-cta', a => a.href) === 'https://www.fehbfinder.com/');
    ok(`${vp}: link to repository`, await p.$eval('.demo-src', a => a.href) === 'https://github.com/jsw2a/fehb-finder');
    ok(`${vp}: canonical points to full site`, await p.$eval('link[rel=canonical]', l => l.href) === 'https://www.fehbfinder.com/');
    const visibleChips = await p.$$eval('.demo-zips > .demo-zip', bs => bs.filter(x => x.offsetParent).length);
    ok(`${vp}: featured sample buttons visible`, visibleChips >= 4, visibleChips);
    await p.screenshot({ path: `${out}/${vp}-landing.png` });
    await p.locator('.demo-zips > .demo-zip[data-zip="22201"]').click();
    await p.waitForSelector('#tableBody tr.data-row'); await p.waitForTimeout(400);
    ok(`${vp}: sample button opens results`, /22201/.test(await p.textContent('#zipBadge')) && /35 plans/.test(await p.textContent('#planCount')));
    ok(`${vp}: results header says FEHB Finder`, (await p.textContent('.header-title')).trim() === 'FEHB Finder');
    await p.screenshot({ path: `${out}/${vp}-results.png` });
    await p.locator('.demo-more summary').click();
    await p.locator('.demo-more-list .demo-zip[data-zip="08087"]').click();
    await p.waitForTimeout(600);
    ok(`${vp}: full list switches ZIP from the results page`, /08087/.test(await p.textContent('#zipBadge')));
    ok(`${vp}: "Part of ZIP" badge shown for 08087`, (await p.locator('text=Part of ZIP').count()) > 0);
    for (const option of ['Basic', 'High']) {
      const badge = p.locator(`#tableBody tr[data-plan-key="JR|${option}|Self"] .badge-notice`).filter({hasText: 'Part of ZIP'});
      ok(`${vp}: JR ${option} partial in Ocean County`, await badge.count() === 1 && (await badge.getAttribute('title')).includes('Ocean County'));
    }
    await p.goto('about:blank'); await p.goto(base + '#05601'); await p.waitForTimeout(1000);
    let err = await p.textContent('#zipError');
    let hintShown = await p.$eval('.demo-notfound', e => !e.hidden);
    ok(`${vp}: ZIP outside the demo (from link) shows the full-site hint`, /not found/.test(err) && hintShown, err);
    await p.goto('about:blank'); await p.goto(base); await p.waitForSelector('#zipInput');
    await p.fill('#zipInput', '12345'); await p.click('#searchBtn'); await p.waitForTimeout(400);
    err = await p.textContent('#zipError'); hintShown = await p.$eval('.demo-notfound', e => !e.hidden);
    ok(`${vp}: ZIP outside the demo (typed) shows the full-site hint`, /not found/.test(err) && hintShown, err);
    await p.fill('#zipInput', '20001'); await p.click('#searchBtn'); await p.waitForTimeout(400);
    ok(`${vp}: hint hides again after a valid search`, await p.$eval('.demo-notfound', e => e.hidden));
    if (vp === 'phone') await p.screenshot({ path: `${out}/${vp}-notfound.png` });
    ok(`${vp}: no console errors or failed requests`, errs.length === 0 && failed.length === 0, { errs, failed });
    await p.close();
  }
  console.log(res.join('\n'));
  console.log(res.filter(r => r.startsWith('FAIL')).length + ' failed of ' + res.length);
  await b.close();
  if (res.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.error(e); process.exit(1); });
