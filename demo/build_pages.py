"""Build the GitHub Pages demonstration site from fehb-compare/.

    python3 demo/build_pages.py --out _site

The web app's source in fehb-compare/ is not changed. This script copies its four files into
--out and, in the copy of index.html only:
  * uses the FEHB Finder name (the production page still shows its original working title);
  * adds a demonstration notice: limited coverage, sample ZIP codes to try, and links to the
    full site and the source repository (demo/pages/demo.css and demo.js);
  * points search engines to the full site as the canonical page.

It refuses to build unless fehb-compare/data.json is the documented demo extract, so the full
production dataset can never be published here by mistake. Only these files are written:
index.html, style.css, app.js, data.json, demo.css, demo.js.
"""
import argparse
import html
import json
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, 'fehb-compare')
PAGES = os.path.join(ROOT, 'demo', 'pages')
FULL_SITE = 'https://www.fehbfinder.com/'
REPO = 'https://github.com/jsw2a/fehb-finder'

# Place names for the demo ZIP codes (state is checked against data.json).
PLACES = {
    '22201': ('Arlington', 'VA'), '20001': ('Washington', 'DC'), '10001': ('New York', 'NY'),
    '02108': ('Boston', 'MA'), '15213': ('Pittsburgh', 'PA'), '30303': ('Atlanta', 'GA'),
    '60601': ('Chicago', 'IL'), '77002': ('Houston', 'TX'), '80202': ('Denver', 'CO'),
    '98101': ('Seattle', 'WA'), '99501': ('Anchorage', 'AK'), '96813': ('Honolulu', 'HI'),
    '00901': ('San Juan', 'PR'), '00680': ('Mayagüez', 'PR'), '59001': ('Absarokee', 'MT'),
    '04730': ('Houlton', 'ME'), '33101': ('Miami', 'FL'), '22121': ('Mount Vernon', 'VA'),
    '92331': ('Fontana', 'CA'), '87102': ('Albuquerque', 'NM'), '76701': ('Waco', 'TX'),
    '89101': ('Las Vegas', 'NV'), '44113': ('Cleveland', 'OH'), '92101': ('San Diego', 'CA'),
    '84101': ('Salt Lake City', 'UT'), '96910': ('Hagåtña', 'GU'), '08087': ('Tuckerton', 'NJ'),
}
FEATURED = ['22201', '20001', '10001', '60601', '98101', '96813', '00901', '08087']
NOTES = {'08087': 'shows a “Part of ZIP” plan'}

# Exact text replaced in the copy of index.html (each must occur exactly as often as stated).
REPLACE = [
    ('<title>FEHB Premium Tracker — Compare Federal Health Insurance Premiums</title>',
     '<title>FEHB Finder (demo) — Compare Federal Health Plans and Premiums</title>', 1),
    ('<h1 class="landing-title">FEHB Premium Tracker</h1>', '<h1 class="landing-title">FEHB Finder</h1>', 1),
    ('<h1 class="header-title">FEHB Premium Tracker</h1>', '<h1 class="header-title">FEHB Finder</h1>', 1),
    ('<div class="landing-badge">FEHB PREMIUM DATA</div>', '<div class="landing-badge">DEMONSTRATION · 27 SAMPLE ZIP CODES</div>', 1),
    ('<p class="landing-hint">Enter your 5-digit ZIP code to see plans available in your area.</p>',
     '<p class="landing-hint">This demo covers 27 sample ZIP codes. Pick one above or type it in. '
     'The full site at <a href="' + FULL_SITE + '">www.fehbfinder.com</a> covers 43,055 ZIP codes.</p>', 1),
]


def chip(z, data_state):
    city, st = PLACES[z]
    if data_state != st:
        sys.exit(f'place name for {z} says {st} but data.json says {data_state}')
    label = f'{city}, {st}'
    extra = f' — {NOTES[z]}' if z in NOTES else ''
    return (f'<button type="button" class="demo-zip" data-zip="{z}" title="{html.escape(label + extra)}">'
            f'<span class="demo-zip-code">{z}</span> {html.escape(label)}</button>')


def banner(zips, states):
    featured = ''.join(chip(z, states[z]) for z in FEATURED)
    rest = ''.join(chip(z, states[z]) for z in zips)  # the full list, so phones can reach all of them
    return f'''
  <aside class="demo-banner" role="note" aria-label="About this demonstration">
    <div class="demo-banner-inner">
      <p class="demo-banner-text"><strong>Demo:</strong> this copy of FEHB Finder includes every 2024–2027 plan
        record but only <strong>{len(zips)} sample ZIP codes</strong>.
        <a class="demo-cta" href="{FULL_SITE}">Search 43,055 ZIP codes at www.fehbfinder.com&nbsp;→</a>
        <a class="demo-src" href="{REPO}">Source code on GitHub</a></p>
      <div class="demo-zips"><span class="demo-try">Try:</span>{featured}
        <details class="demo-more"><summary>All {len(zips)} sample ZIP codes</summary><div class="demo-more-list">{rest}</div></details>
      </div>
    </div>
  </aside>
'''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    out = os.path.abspath(ap.parse_args().out)
    if os.path.exists(out) and os.listdir(out):
        sys.exit(f'refusing: {out} exists and is not empty')

    data = json.load(open(os.path.join(APP, 'data.json')))
    demo = (data.get('meta', {}).get('demo') or {}).get('zips')
    if not demo or set(demo) != set(data['zip_index']) or set(demo) != set(data['zip_state']):
        sys.exit('refusing: fehb-compare/data.json is not the documented demo extract')
    if set(demo) != set(PLACES):
        sys.exit(f'demo ZIP codes and PLACES differ: {sorted(set(demo) ^ set(PLACES))}')

    page = open(os.path.join(APP, 'index.html'), encoding='utf-8').read()
    for old, new, n in REPLACE:
        if page.count(old) != n:
            sys.exit(f'index.html changed; expected {n}x: {old[:60]}...')
        page = page.replace(old, new)
    head_add = ('  <meta name="description" content="Demonstration of FEHB Finder: compare FEHB health plans and '
                'premium changes by ZIP code. Full site: www.fehbfinder.com">\n'
                f'  <link rel="canonical" href="{FULL_SITE}">\n'
                '  <link rel="stylesheet" href="./demo.css">\n</head>')
    body_add = '<a href="#planTable" class="skip-link">Skip to results</a>\n' + banner(demo, data['zip_state'])
    for old, new in (('</head>', head_add), ('<a href="#planTable" class="skip-link">Skip to results</a>', body_add),
                     ('<script src="./app.js"></script>', '<script src="./app.js"></script>\n  <script src="./demo.js"></script>')):
        if page.count(old) != 1:
            sys.exit(f'index.html changed; expected once: {old[:60]}')
        page = page.replace(old, new)
    page = page.replace('<body>', '<body class="demo-site">', 1)

    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, 'index.html'), 'w', encoding='utf-8') as f:
        f.write(page)
    for name in ('style.css', 'app.js', 'data.json'):
        shutil.copy2(os.path.join(APP, name), os.path.join(out, name))
    for name in ('demo.css', 'demo.js'):
        shutil.copy2(os.path.join(PAGES, name), os.path.join(out, name))
    print(f'built demo site in {out}: {sorted(os.listdir(out))}')


if __name__ == '__main__':
    main()
