# FEHB Finder

Compare Federal Employees Health Benefits (FEHB) plans and premium changes by ZIP code.

**Live application:** [www.fehbfinder.com](https://www.fehbfinder.com/) (43,055 searchable ZIP codes)<br>
**Local demo:** a 27-ZIP demonstration runs from this repository with one command (see [Run the demo locally](#run-the-demo-locally))

![FEHB Finder results for ZIP code 22201 (Arlington, VA): 35 plans with three years of premiums, year-over-year changes and benefits](docs/images/results-desktop.png)

## The problem

Each Open Season, FEHB enrollees choose among dozens of plans. The U.S. Office of Personnel Management (OPM) publishes premiums, benefits and service areas as separate spreadsheets for each plan year. Seeing which plans serve a ZIP code, what they will cost, and how their premiums have changed means piecing those files together by hand. FEHB Finder joins four years of official data into one searchable page, and labels the data that is uncertain instead of hiding it.

## Features

- ZIP-code search across 43,055 ZIP codes on the live site, including Puerto Rico, Guam, the U.S. Virgin Islands and military APO/FPO addresses
- Three years of biweekly premiums with 1- and 2-year changes, for Self, Self Plus One and Self & Family
- Deductible, out-of-pocket maximum and HSA/HRA contribution for each plan
- Effective annual cost: biweekly employee premium × 26 − HSA/HRA contribution
- Plan details with a link to the verified 2027 brochure, and side-by-side comparison of up to three plans
- *Part of ZIP* and *Restricted* labels for plans that cover only part of a ZIP code or are open only to specific groups
- Responsive, keyboard-accessible layout from 1920 px desktops to 320 px phones

## Verified results

From the production site's December 6, 2026 accuracy audit and December 19 follow-up:

- **Reproducible data.** The site is built from 20 official OPM files (2024–2027), each pinned by SHA-256 checksum. The build stops if any pinned file changes or is missing.
- **Premiums match OPM exactly.** All 3,312 premium values for 2024–2027 matched OPM's published files.
- **Benefit errors found and corrected.** 39 of 1,062 values for 2027 (3.7 %) were wrong, mostly last year's values that had never been updated. Each correction is listed with its official source.
- **Errors in the official data, resolved with citations.** In 13 values, OPM's spreadsheet conflicts with the plan's brochure. The site uses the brochure and quotes it. The build stops if OPM later changes those values.
- **Independent verification.** Every premium and benefit value is compared with a separately written parser of the OPM files. 37,565 automated browser assertions recompute the numbers on the page from that reference (0 failures). All 53 official 2027 brochures were verified by content, and the original 22 automated test cases passed. The December 19 production validation also passed, including a full rebuild comparison.
- **Geography corrected.** 1,565 ZIP codes that previously could not be searched were added, and 325 military ZIP codes no longer show local HMOs. The December 19 follow-up corrected 2,844 previously unqualified ZIP/plan-option entries across 855 ZIP codes and removed 41 unsupported partial options. In total, 1,362 ZIP codes now show at least one *Part of ZIP* option.

The public demo was refreshed on December 19; all 27 ZIP results match the live site using only OPM and Census inputs.

Details: [December 19 follow-up](audit/FOLLOWUP_2026-12-19.md) · [Data sources and validation](docs/DATA_AND_VALIDATION.md) · [Corrected values and sources](audit/evidence_value_corrections.md)

## How it works

| | |
|---|---|
| Data pipeline | Python, pandas, openpyxl. Builds one `data.json` from checksummed official files, applies cited corrections and validates the result. |
| Web app | HTML, CSS and vanilla JavaScript. No framework and no server: filtering and calculations run in the browser. |
| Verification | pytest test cases; an independent Python parser; Playwright browser assertions in Chromium |
| Hosting | Netlify, for the live application. A manual-only GitHub Pages workflow for the demo is included but not activated; a separate read-only workflow validates the demo. |

```mermaid
flowchart LR
  OPM["OPM FEHB files 2024–2027<br/>plan pages · brochures"] --> B
  CEN["Census 2020<br/>ZIP–county file"] --> B
  LEG["Older ZIP–county crosswalk<br/>production only · origin undocumented<br/>not in this repository"] -.-> B
  OV["overrides.json<br/>cited corrections"] --> B
  B["build_data.py<br/>validate.py"] --> D[("data.json")]
  D --> P["www.fehbfinder.com<br/>Netlify · 43,055 ZIP codes"]
  D -->|"27-ZIP demo extract<br/>same results without the crosswalk"| G["Local demo<br/>Pages workflow prepared, not active"]
```

The dashed line is a fallback that only the production site uses, when official sources cannot place a ZIP code (8,404 county fallbacks and 21 state-only cases identified by the December 19 audit). The demo does not depend on it. See [Architecture](docs/ARCHITECTURE.md).

## Screenshots

| Plan details | Comparing three plans | Phone |
|---|---|---|
| ![Expanded plan details: benefits by year, effective-cost calculation and brochure link](docs/images/plan-details.png) | ![Side-by-side comparison of three plans](docs/images/compare-plans.png) | ![Results on a 390 px phone screen](docs/images/mobile-results.png) |

*From the demo build, December 2026. The app code is the same as the live site's.*

## How this was built

FEHB Finder was built through human-directed, AI-assisted development.

- **Project owner (jsw2a):** identified the problem, defined the requirements, directed development and set priorities, questioned the data's accuracy, required independent validation against official sources, reviewed usability and approved deployments.
- **AI assistance:** AI tools, mainly Anthropic's Claude Code, did much of the coding, research, data analysis, testing and documentation, under that direction and review.

The safeguards came out of that collaboration: pinned sources, an independent parser, cited corrections, and browser tests that check what users actually see. See [Development process](docs/DEVELOPMENT_PROCESS.md).

## Run the demo locally

Requires Python 3.9 or later.

```bash
python -m http.server 8000 --directory fehb-compare
```

Then open http://localhost:8000/#22201. To run the tests and validation, or to build the optional GitHub Pages version (prepared but not published), see the [Repository guide](docs/REPOSITORY_GUIDE.md).

## Documentation

- [Architecture](docs/ARCHITECTURE.md): data pipeline, `data.json` format, web app, deployment
- [Data sources and validation](docs/DATA_AND_VALIDATION.md): sources, validation layers, audit findings, testing
- [Development process](docs/DEVELOPMENT_PROCESS.md): roles, timeline, working practices
- [Repository guide](docs/REPOSITORY_GUIDE.md): what is included, how it differs from production, how to run the checks
- [audit/](audit/README.md): the independent verification tools

## Limitations

- This repository is a curated snapshot. Its `data.json` covers every plan record but only 27 sample ZIP codes. The demo can be rebuilt after downloading and verifying the documented public inputs. The full production dataset cannot be rebuilt from this repository (see [NOTICE](NOTICE.md)).
- Effective annual cost leaves out deductibles, copays and coinsurance.
- In ZIP codes that span counties, some plans depend on the street address. They are labeled *Part of ZIP*.
- Geography was checked against OPM's Plan Comparison Tool for a sample of 274 ZIP codes, not all 43,055.
- Replacing the production crosswalk of undocumented origin with a documented public source is planned.

## Disclaimer and license

FEHB Finder is an independent, unofficial project. It is not affiliated with or endorsed by OPM or any health plan, and it is not insurance or financial advice. Each plan's official brochure governs benefits and coverage.

The original source code and documentation are released under the [MIT License](LICENSE). Data from OPM and the U.S. Census Bureau, brochure excerpts and third-party names are not covered by that license; see [NOTICE](NOTICE.md).
