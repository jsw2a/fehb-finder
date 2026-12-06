# FEHB Finder

**Compare federal employee health plans and premium changes by ZIP code.**

### ▶ Live site: **[www.fehbfinder.com](https://www.fehbfinder.com/)** (every U.S. ZIP code)
### ▶ Interactive demo: **[jsw2a.github.io/fehb-finder](https://jsw2a.github.io/fehb-finder/)** (27 sample ZIP codes, built from this repository)

FEHB Finder helps people enrolled in the Federal Employees Health Benefits (FEHB) Program answer a practical Open Season question: *which plans can I get where I live, what will they cost me, and how have their premiums changed?* Enter a ZIP code to see every available plan side by side, with three years of premiums, deductibles, out-of-pocket maximums, HSA/HRA contributions and an effective annual cost.

![FEHB Finder results for ZIP 22201 (Arlington, VA): 35 plans with three years of premiums, year-over-year changes and benefits](docs/images/results-desktop.png)

> **Unofficial.** FEHB Finder is an independent project. It is not affiliated with or endorsed by the U.S. Office of Personnel Management (OPM) or any health plan. Each plan's official brochure governs benefits and coverage.

---

## Why it exists

OPM publishes FEHB premiums, benefits and service areas as separate spreadsheets for each plan year. Seeing **how a plan's premium has changed over several years**, or which plans serve a ZIP code that crosses county lines, means piecing those files together yourself. FEHB Finder joins four years of official files into one fast, searchable page, and shows where the data is uncertain instead of hiding it.

## Features

- **ZIP-code search** across 43,055 ZIP codes, including Puerto Rico, Guam, the U.S. Virgin Islands and military APO/FPO addresses
- **Three years of premiums** with 1- and 2-year changes, for Self, Self Plus One and Self & Family, as employee cost or total premium
- **Benefits at a glance**: deductible, out-of-pocket maximum and HSA/HRA contribution
- **Effective annual cost** = biweekly employee premium × 26 − HSA/HRA contribution, with a clear note on what it leaves out
- **Plan details** with the calculation spelled out and a link to the **verified 2027 brochure**
- **Side-by-side comparison** of up to three plans
- **Honest labels**: a *Part of ZIP* badge when a plan covers only some of a multi-county ZIP, and a *Restricted* badge for plans open only to specific groups
- **Filters and sorting** by plan type (Traditional, HDHP, CDHP), network structure and name
- **Responsive and keyboard-accessible**, from 1920 px desktops down to 320 px phones

| Plan details | Compare up to three plans | Phone |
|---|---|---|
| ![Expanded plan details: benefits by year, effective-cost calculation, membership note and brochure link](docs/images/plan-details.png) | ![Side-by-side comparison of three plans](docs/images/compare-plans.png) | ![Results on a 390 px phone screen](docs/images/mobile-results.png) |

*Screenshots of the demonstration build, December 2026. Its app code is identical to the live site's. The live site's header still shows the project's original working title, "FEHB Premium Tracker".*

## Project highlights

Production figures from the project's December 2026 accuracy audit and release checks. What runs in this repository is listed under [What's in this repository](#whats-in-this-repository).

| | |
|---|---|
| Official source files, each pinned by SHA-256 checksum | **20** OPM Public Use Files (2024–2027) |
| 2027 enrollment codes, all premiums matched to OPM to the cent | **354** codes, **708** premium values |
| Benefit values corrected during the audit | **39** of 1,062 (3.7 %), across 6 carriers |
| Conflicts found between OPM's spreadsheet and the official plan brochure | **13** values, resolved from the brochure and cited |
| Official 2027 brochures verified by content, not just by link | **53** of 53 |
| Automated browser checks of every rendered number | **37,565** checks, 0 failures |
| Layout and accessibility checks at 9 screen sizes | **449** checks, 0 failures |
| Pipeline test cases | **22**, all passing |

## How it works

```mermaid
flowchart LR
  subgraph Sources["Official sources (checksummed)"]
    PUF["OPM FEHB Public Use Files<br/>rates · plan key · benefits · service area<br/>2024–2027"]
    PAGES["OPM 2027 plan pages<br/>and brochures"]
    CENSUS["Census 2020<br/>ZIP–county file"]
  end
  OV["overrides.json<br/>cited corrections"]
  BUILD["pipeline/build_data.py<br/>Python · pandas"]
  VAL["pipeline/validate.py<br/>+ independent parser"]
  DATA[("data.json")]
  APP["Static web app<br/>HTML · CSS · vanilla JS"]
  NET["Netlify<br/>www.fehbfinder.com"]
  PUF --> BUILD
  PAGES --> BUILD
  CENSUS --> BUILD
  OV --> BUILD
  BUILD --> DATA --> VAL
  DATA --> APP --> NET
```

1. **Build.** A Python pipeline reads the official OPM spreadsheets, refuses to run if any file's checksum has changed, joins plans across years by enrollment code, and maps each ZIP code to the plans offered in its county or counties.
2. **Correct, with citations.** Where OPM's spreadsheet disagrees with the plan's official brochure, the brochure wins, and each correction in `pipeline/overrides.json` quotes its source. If OPM later fixes its file, the build stops and asks for the correction to be removed.
3. **Validate.** Before anything is published, a validator checks structure, missing-value rules, brochure links and source checksums, and compares every premium and benefit value with a **separately written parser** of the same OPM files.
4. **Serve.** The website is plain HTML, CSS and JavaScript with no framework and no server. It loads one JSON file and does all filtering and calculation in the browser.

More detail: [Architecture](docs/ARCHITECTURE.md) · [Data sources and validation](docs/DATA_AND_VALIDATION.md)

## Data accuracy work

The site's first version was built in early 2026. In December 2026 the project went through a systematic accuracy audit against official OPM sources: the spreadsheets, OPM's online Plan Comparison Tool, OPM's state plan pages and all 53 plan brochures. The data pipeline was then rebuilt to be reproducible. Key findings:

- **Premiums were right; some benefits were not.** All 2024–2027 premiums matched OPM. But 39 of the 2027 deductible, out-of-pocket and HSA/HRA values were wrong, mostly last year's values that had never been updated. Six wrong HSA/HRA amounts also inflated the effective annual cost by $467 to $1,500 a year. All are fixed and listed with their sources in [`audit/evidence_value_corrections.md`](audit/evidence_value_corrections.md).
- **The official data has errors too.** For 13 values, OPM's spreadsheet (and OPM's own comparison tool, which uses it) disagrees with the plan brochure. One plan's HSA deposit is listed as a monthly amount where every other plan lists an annual one. The site uses the brochure value and cites it.
- **Geography gaps were closed.** 325 military APO/FPO ZIP codes had been showing local New York, San Francisco or Miami HMOs. 137 Miami-Dade ZIP codes were missing four Aetna options. 1,565 real ZIP codes, including 68 in Puerto Rico, couldn't be searched.
- **Plans with eligibility limits are now labeled.** OPM's plan pages list two nationwide plans as open only to specific groups (Foreign Service, Panama Canal area), but the site didn't flag them, and OPM's comparison tool doesn't either. They now carry a *Restricted* badge with the brochure's eligibility text.
- **The browser calculations were already correct.** The browser audit found no calculation errors in the app, plus one small interface bug, which was fixed.

## Testing and quality checks

These are three different kinds of evidence:

| Kind | What it is | Where |
|---|---|---|
| **Test cases** | 22 pytest tests of the pipeline: parsing rules, missing-value rules, a full rebuild that must match the published data exactly, known corrections, military ZIPs, a check against saved OPM tool results, and safety tests proving the build stops on a changed source file | [`pipeline/tests/`](pipeline/tests/) |
| **Validation assertions** | Rules every `data.json` must pass before publishing, plus a value-by-value comparison with an independently written parser of the OPM files | [`pipeline/validate.py`](pipeline/validate.py), [`audit/tools/opm_reference.py`](audit/tools/opm_reference.py) |
| **Browser checks** | Playwright scripts drive the real site in Chromium. They read every rendered number and recompute it from the independent reference, not from the app's own data. Layout, keyboard-access and contrast checks run at 9 screen sizes. | [`audit/tools/browser_audit.js`](audit/tools/browser_audit.js), [`audit/tools/ui_final_check.js`](audit/tools/ui_final_check.js) |

**Responsive design and accessibility.** A December 2026 review covered 9 screen sizes from 1920 px to 320 px, including short screens, a landscape phone and 200 % zoom. It fixed seven issues: unequal comparison columns, a comparison window taller than short screens, plan details cut off on phones, sorting and plan details unreachable by keyboard, text below 4.5:1 contrast, hidden panels holding keyboard focus, and table styles leaking into nested tables.

**Continuous deployment.** Every merge to the production branch is published automatically by Netlify. There is no build step on the server: the reviewed and validated files are exactly what goes live. The public demo is deployed to GitHub Pages only when its workflow is run by hand.

## What's in this repository

This is a curated public snapshot. Production development happens in a private repository, which also holds the raw input files and the full audit evidence.

| | Live site and production repository | This repository |
|---|---|---|
| Web app (`fehb-compare/`) | Deployed | **Identical source** |
| `data.json` | 43,055 ZIP codes | **Demo extract:** every plan record (2024–2027), with geography for 27 sample ZIP codes |
| Data pipeline (`pipeline/`) | Full rebuild | **Full source code.** A rebuild needs inputs not included here (see [NOTICE](NOTICE.md)). |
| Hosting | Netlify, from the private repository | **GitHub Pages demo**, built by `demo/build_pages.py`. It adds a demo notice, sample ZIP buttons and the FEHB Finder name; the app code is unchanged. |
| Pipeline tests (test cases) | 22 passed | **9 passed, 13 skipped on purpose**, each with a stated reason (they need the full inputs) |
| Browser calculation audit (assertions) | 37,565 checks, 0 failures | Against the GitHub Pages demo build: 36,608 checks, 0 failures (Dec 2026) |
| Layout and accessibility checks (assertions) | 449 checks, 0 failures | Against the GitHub Pages demo build: 449 checks, 0 failures (Dec 2026) |
| Demo-feature checks (assertions) | Not applicable | 30 checks of the notice, links, sample ZIP buttons and branding, desktop and phone: 0 failures |

```
fehb-compare/     the website: index.html, style.css, app.js, data.json (demo extract)
pipeline/         build_data.py, validate.py, sources.json (official URLs + checksums),
                  overrides.json (cited corrections), inputs/ (OPM 2027 plan pages, brochure list), tests/
audit/            independent reference parser and its output, browser and UI check scripts,
                  evidence for the corrected values
demo/             check_demo.py (production validator on the demo data), build_pages.py + pages/
                  (GitHub Pages demo), check_pages.js (demo-feature checks)
.github/workflows pages.yml: deploys the demo to GitHub Pages, only when run by hand
docs/             architecture, data and validation, development process, screenshots
```

## Explore the code

Requires Python 3.9+. The browser checks also need Node.js 18+.

```bash
pip install -r requirements.txt
```

Run the website locally with the demo data, then open http://localhost:8000/#22201 (other demo ZIP codes include 20001, 10001, 60601, 98101, 96813 and 08087):

```bash
python -m http.server 8000 --directory fehb-compare
```

Check the demo data with the production validator and the independent reference:

```bash
python demo/check_demo.py
```

Run the pipeline tests:

```bash
python -m pytest pipeline/tests -q
```

Build the GitHub Pages version (demo notice and sample ZIP buttons) and serve it at the same sub-path GitHub uses, then open http://localhost:8001/fehb-finder/:

```bash
python demo/build_pages.py --out _site/fehb-finder
```

```bash
python -m http.server 8001 --directory _site
```

Optionally, run the browser calculation audit against the local site (with the server above still running):

```bash
npm install --no-save playwright && npx playwright install chromium
```

```bash
node audit/tools/browser_audit.js http://localhost:8000/ fehb-compare/data.json browser_audit.out.json
```

Good places to start reading: `pipeline/build_data.py` (`build_geography` handles ZIP codes that span several counties), `pipeline/validate.py`, `audit/tools/opm_reference.py` (the independent parser) and `fehb-compare/app.js`.

## How this was built

FEHB Finder is an example of **human-directed, AI-assisted product development**.

- **Project owner:** identified the problem, defined the requirements, directed development, questioned the data's accuracy, required independent validation against official sources, reviewed usability, prioritized improvements and approved deployments.
- **AI assistance:** AI tools, mainly Anthropic's Claude Code, did much of the coding, research, data analysis, testing and documentation, working under that direction and review.

The safeguards in this repository came out of that collaboration: pinned sources, a separate reference parser, cited corrections, and tests that recompute what users actually see. They exist so the results can be checked without trusting either the author or the AI. More in [docs/DEVELOPMENT_PROCESS.md](docs/DEVELOPMENT_PROCESS.md).

## Known limitations

- **Not official, not advice.** Always confirm with the plan brochure and the carrier before enrolling.
- **Effective annual cost isn't total health care spending.** It leaves out deductibles, copays and coinsurance.
- **ZIP codes aren't addresses.** In 665 ZIP codes that span counties, some plans depend on the street address. The site flags these as *Part of ZIP* rather than guessing.
- **Geography was spot-checked, not proven.** 274 of 43,055 ZIP codes were compared with OPM's Plan Comparison Tool. Where OPM's spreadsheet and its tool disagree (4 ZIP codes), the site follows the spreadsheet.
- **PO-box and other non-residential ZIP codes.** For about 8,900 ZIP codes the Census file doesn't cover, the live site uses an older ZIP-to-county crosswalk whose original source couldn't be documented. It isn't included here. Replacing it with a documented public source is planned.
- **Plan years.** Data covers 2024–2027 and the site shows the latest three years. Rates are for active non-Postal employees, biweekly.

## License

The original source code and documentation are released under the [MIT License](LICENSE). Data from OPM and the U.S. Census Bureau, brochure excerpts and third-party names aren't covered by that license; see [NOTICE.md](NOTICE.md).
