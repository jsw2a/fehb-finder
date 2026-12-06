# Repository guide

This repository is a curated public snapshot of FEHB Finder. Production development happens in a private repository, which also holds the raw input files and the full audit evidence. The snapshot is refreshed by hand after significant releases, from an explicit list of files.

## Production and this repository

| | Production (www.fehbfinder.com) | This repository |
|---|---|---|
| Web app (`fehb-compare/`) | Deployed on Netlify | Identical source |
| `data.json` | 43,055 ZIP codes | Demo extract: every plan record for 2024–2027, with geography for 27 sample ZIP codes (`meta.demo` lists them) |
| Data pipeline (`pipeline/`) | Full rebuild | Full source code. A rebuild needs inputs that aren't included (see [NOTICE](../NOTICE.md)). |
| Geography inputs | OPM ZIP lists, Census 2020, and an older crosswalk of undocumented origin | The crosswalk and anything derived from it are excluded. The demo ZIP codes don't depend on it. |
| Hosting | Netlify, published automatically from the private production branch | None active. The demo runs locally; a manual-only GitHub Pages workflow is included but not enabled. |

**Name:** the project is called FEHB Finder. The app source in `fehb-compare/index.html` is kept identical to production, where the page header still shows the earlier working title, "FEHB Premium Tracker". The GitHub Pages build displays the FEHB Finder name.

## Folders

```
fehb-compare/      the website: index.html, style.css, app.js, data.json (demo extract)
pipeline/          build_data.py, validate.py, sources.json (official URLs + checksums),
                   overrides.json (cited corrections), inputs/ (OPM 2027 plan pages, brochure list), tests/
audit/             independent reference parser and its output, browser and UI check scripts,
                   evidence for the corrected values
demo/              check_demo.py (production validator on the demo data), build_pages.py + pages/
                   (GitHub Pages build), check_pages.js (demo-feature checks)
.github/workflows/ pages.yml: optional GitHub Pages deployment of the demo, manual only (not enabled)
docs/              architecture, data and validation, development process, this guide, screenshots
```

Good places to start reading: `pipeline/build_data.py` (`build_geography` handles ZIP codes that span several counties), `pipeline/validate.py`, `audit/tools/opm_reference.py` (the independent parser) and `fehb-compare/app.js`.

## Running it

Requires Python 3.9 or later. The browser checks also need Node.js 18 or later.

```bash
pip install -r requirements.txt
```

Serve the website with the demo data, then open http://localhost:8000/#22201. Other demo ZIP codes include 20001, 10001, 60601, 98101, 96813 and 08087.

```bash
python -m http.server 8000 --directory fehb-compare
```

Check the demo data with the production validator and the independent reference:

```bash
python demo/check_demo.py
```

Run the pipeline tests:

```bash
python -m pytest pipeline/tests -q -rs
```

Build the GitHub Pages version and serve it at the same sub-path GitHub uses, then open http://localhost:8001/fehb-finder/:

```bash
python demo/build_pages.py --out _site/fehb-finder
```

```bash
python -m http.server 8001 --directory _site
```

Browser checks (with the servers above still running):

```bash
npm install --no-save playwright && npx playwright install chromium
```

```bash
node audit/tools/browser_audit.js http://localhost:8001/fehb-finder/ fehb-compare/data.json browser_audit.out.json
```

```bash
node audit/tools/ui_final_check.js http://localhost:8001/fehb-finder/ audit-output
```

```bash
node demo/check_pages.js http://localhost:8001/fehb-finder/ audit-output
```

## Checks and results in this repository

December 2026, against a local build of the GitHub Pages version served at `/fehb-finder/`:

| Check | Kind | Result |
|---|---|---|
| Pipeline tests (`pipeline/tests/`) | Test cases | 9 passed, 13 skipped on purpose. Each skipped test states its reason: it needs the full pipeline inputs or archived production data, which aren't included. In production, all 22 pass. |
| Demo data (`demo/check_demo.py`) | Validation | Passed. 8,280 premium and benefit values compared with the independent parser. The only tolerated message: 75 enrollment codes for 2027 are offered only outside the 27 demo ZIP codes. |
| Browser calculation audit (`browser_audit.js`) | Assertions | 36,608 checks, 0 failures, no console errors (production: 37,565) |
| Layout and accessibility (`ui_final_check.js`) | Assertions | 449 checks, 0 failures |
| Demo features (`demo/check_pages.js`) | Assertions | 30 checks on desktop and phone (notice, links, sample ZIP buttons, name, "not in this demo" hint), 0 failures |

## Optional GitHub Pages deployment (not active)

GitHub Pages is not enabled for this repository; the configuration is kept for possible future use. If it is enabled (Settings → Pages → Source: GitHub Actions), `.github/workflows/pages.yml` runs only when started by hand (**Actions → Deploy demo to GitHub Pages → Run workflow**). It runs `demo/check_demo.py`, then `demo/build_pages.py`, and publishes exactly six files: `index.html`, `style.css`, `app.js`, `data.json`, `demo.css` and `demo.js`. The build refuses to run unless `data.json` is the documented 27-ZIP demo extract. See [Architecture](ARCHITECTURE.md#deployment).
