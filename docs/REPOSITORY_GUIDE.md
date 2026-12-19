# Repository guide

This repository is a curated public snapshot of FEHB Finder. Production development happens in a private repository, which also holds the raw input files and the full audit evidence. The snapshot is refreshed by hand after significant releases, from an explicit list of files.

## Production and this repository

| | Production (www.fehbfinder.com) | This repository |
|---|---|---|
| Web app (`fehb-compare/`) | Deployed on Netlify | Identical source |
| `data.json` | 43,055 ZIP codes | Demo extract: every plan record for 2024–2027, with geography for 27 sample ZIP codes (`meta.demo` lists them) |
| Data pipeline (`pipeline/`) | Full rebuild | Official-source-only public variant. The 27-ZIP demo can be rebuilt after retrieving the pinned public inputs; the private production pipeline cannot. |
| Geography inputs | OPM ZIP lists, Census 2020, and an older crosswalk of undocumented origin | The crosswalk and anything derived from it are excluded. The demo ZIP codes don't depend on it. |
| Hosting | Netlify, published automatically from the private production branch | None active. The demo runs locally; a manual-only GitHub Pages workflow is included but not enabled. |

## Folders

```
fehb-compare/      the website: index.html, style.css, app.js, data.json (demo extract)
pipeline/          build_data.py, validate.py, sources.json (official URLs + checksums),
                   overrides.json (cited corrections), provenance.py, inputs/ (OPM 2027 plan pages, brochure list), tests/
audit/             independent reference parser and its output, browser and UI check scripts,
                   evidence for the corrected values
demo/              check_demo.py (public demo validator), build_pages.py + pages/
                   (GitHub Pages build), check_pages.js (demo-feature checks)
.github/workflows/ validate-demo.yml: read-only CI; pages.yml: optional manual demo deployment (not enabled)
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

Check the demo data with the public demo validator and independent reference:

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

## Rebuilding the public demo from official inputs

Download the 20 OPM files and the Census relationship file to the paths in `pipeline/sources.json`. They are deliberately not committed. The four bundled inputs are independently checksum-pinned. The public builder uses no legacy crosswalk or raw production evidence; it writes only the fixed 27 ZIPs and all plan records. A missing or changed input stops the build. To compare a temporary build rather than overwriting the demo:

```bash
python pipeline/build_data.py --out demo-rebuilt.out.json
python pipeline/validate.py demo-rebuilt.out.json --reference audit/reference_puf.json --verify-sources
python -m pytest pipeline/tests -q -rs
```

## Checks and results in this repository

**December 19 refresh:** 25 test cases passed; 3 complete-rebuild tests skipped on a public-only checkout lacking the 21 external source files. The bundled input checks and all 8,280 independent values passed. All 27 ZIP results and states match the production data without the private crosswalk. See [follow-up](../audit/FOLLOWUP_2026-12-19.md). The read-only `validate-demo.yml` workflow runs the demo validator, pytest, local demo build and Chromium browser checks on pushes and pull requests, but does not deploy.

**Historical December 6 results**, against a local build of the GitHub Pages version served at `/fehb-finder/`:

| Check | Kind | Result |
|---|---|---|
| Pipeline tests (`pipeline/tests/`) | Test cases | 9 passed, 13 skipped on purpose. Each skipped test states its reason: it needs the full pipeline inputs or archived production data, which aren't included. In the original production audit, all 22 passed. |
| Demo data (`demo/check_demo.py`) | Validation | Passed. 8,280 premium and benefit values compared with the independent parser. The only tolerated message: 75 enrollment codes for 2027 are offered only outside the 27 demo ZIP codes. |
| Browser calculation audit (`browser_audit.js`) | Assertions | 36,608 checks, 0 failures, no console errors (production: 37,565) |
| Layout and accessibility (`ui_final_check.js`) | Assertions | 449 checks, 0 failures |
| Demo features (`demo/check_pages.js`) | Assertions | 30 checks on desktop and phone (notice, links, sample ZIP buttons, name, "not in this demo" hint), 0 failures |

## Optional GitHub Pages deployment (not active)

GitHub Pages is not enabled for this repository; the configuration is kept for possible future use. If it is enabled (Settings → Pages → Source: GitHub Actions), `.github/workflows/pages.yml` runs only when started by hand (**Actions → Deploy demo to GitHub Pages → Run workflow**). It runs `demo/check_demo.py`, then `demo/build_pages.py`, and publishes exactly six files: `index.html`, `style.css`, `app.js`, `data.json`, `demo.css` and `demo.js`. The build refuses to run unless `data.json` is the documented 27-ZIP demo extract. See [Architecture](ARCHITECTURE.md#deployment).
