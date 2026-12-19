# Architecture

FEHB Finder has two parts: an **offline data pipeline** (Python) that turns official OPM spreadsheets into a single `data.json`, and a **static web app** (HTML, CSS, vanilla JavaScript) that loads that file and does everything else in the browser. There is no application server, database or framework.

```mermaid
flowchart TB
  subgraph Offline["Offline: run when OPM publishes new files"]
    direction LR
    S["sources.json<br/>URL + SHA-256 for every input"] --> B
    I["OPM spreadsheets 2024–2027<br/>Census ZIP–county file<br/>OPM plan pages · brochure list"] --> B
    L["Older ZIP–county crosswalk<br/>production only · origin undocumented<br/>not in this repository"] -.-> B
    O["overrides.json<br/>cited corrections"] --> B
    B["build_data.py"] --> D[("data.json")]
    D --> V["validate.py"]
    R["opm_reference.py<br/>separate parser"] --> V
    D --> T["pytest · browser audit"]
  end
  subgraph Prod["Production: private repository"]
    direction LR
    G["Production branch"] --> N["Netlify<br/>publishes fehb-compare/ as-is"] --> U["www.fehbfinder.com<br/>43,055 ZIP codes"]
  end
  subgraph Demo["Demo: this repository"]
    direction LR
    X["Demo data.json<br/>all plans · 27 ZIP codes"] --> P["build_pages.py<br/>local or manual GitHub Actions run"] --> W["Optional GitHub Pages site<br/>prepared, not active"]
  end
  D --> G
  D -->|"official-only 27-ZIP build"| X
```

The public builder uses the documented OPM and Census inputs and directly generates the 27-ZIP demo. The dashed arrow represents a production-only fallback; it is not used by the public builder. All 27 demo ZIP results were verified against the December 19 production data.

## Data pipeline (`pipeline/`)

| Step | What happens | Code |
|---|---|---|
| Load sources | Every input is listed in `sources.json` with its official URL and SHA-256 checksum. The build stops if a file is missing or its checksum differs. | `load_sources` |
| Plans | Rates, plan key and benefits files are joined on the **enrollment code** (plan code + 1 character), which is stable across files and years. Premiums are biweekly, for active non-Postal employees. | `build_plans` |
| Missing values | Blank deductible or HSA/HRA → $0 (as OPM's tool shows "None"). Blank out-of-pocket maximum → `null`, shown as "—". Premiums are never filled in. | `benefit_value`, `parse_amount` |
| Labels and links | Option labels come from OPM's 2027 plan pages. Brochure links only point to official 2027 PDFs whose content was verified. | `build_plans` |
| Corrections | `overrides.json` entries, each quoting an official brochure or page, are applied and recorded in `meta.overrides_applied`. If the OPM value an override expects has changed, the build stops. | `build_plans` |
| Geography | Every plausible Census/OPM county must be served for county/state plans to be offered unqualified. Other supported plans are marked `partial` with county names. Nationwide and explicit OPM ZIP-list matches stay unqualified. The representative county determines only the display state. | `build_geography` |
| De-duplicate | ZIP codes with identical plan lists share one `plan_sets` entry, which keeps the file small (43,055 ZIPs → 832 plan sets on the live site; 27 demo ZIPs → 23 sets). | `build_geography` |

### Geography: production and demo

`candidate_counties` uses all Census ZCTA counties with positive land overlap (all overlaps when none has land), united with every valid county in OPM's direct ZIP lists. For each ZIP, county/state coverage is intersected across all candidates; additional supported options are labeled `partial` with their covered counties. Nationwide and direct OPM ZIP listings are ZIP-level matches, not address-level guarantees.

The Census file describes ZIP Code Tabulation Areas, which leave out many PO-box-only and other non-residential ZIP codes. The older crosswalk's original source and redistribution terms couldn't be documented, so:

- **Production (www.fehbfinder.com, 43,055 ZIP codes):** the crosswalk is a fallback only when official sources cannot place a ZIP, apart from narrowly documented corroborated cases. The December 19 review identified 8,404 county fallbacks and 21 state-only cases. Replacing it with a documented public source is planned.
- **This repository and the demo:** the crosswalk, production-only exception evidence, and mappings dependent on them are excluded. The public builder produces the 27 demo ZIPs from official sources alone. Every result and display state was checked against the updated production data.

`validate.py` runs on any `data.json` before it is published. It checks structure, enrollment types, plan types, missing-value rules, brochure links, ZIP and state formats, and source metadata. The demo check verifies all bundled input checksums. Full source verification requires downloading the external official files. With `--reference`, it also compares every premium and benefit value with `audit/reference_puf.json`. That file is produced by `audit/tools/opm_reference.py`, a parser written separately from the pipeline so the pipeline isn't graded by its own code. Only the documented overrides may differ.

## data.json

```json
{
  "plans": [{
    "enrollment_code": "104", "plan_code": "10", "option": "Standard",
    "enrollment": "Self | Self Plus One | Self & Family",
    "plan_name": "...", "plan_type": "Traditional | HDHP | CDHP",
    "plan_structure": "PPO | HMO | HMO/POS | EPO",
    "brochure": "71-005", "brochure_url": "https://www.opm.gov/.../2027/brochures/71-005.pdf",
    "eligibility_note": "...", "eligibility_restricted": false,
    "emp_2027": 123.45, "total_2027": 456.78,
    "ded_2027": 500, "oopm_2027": 6000, "hsa_2027": 0
  }],
  "plan_sets": [[["10", "Standard"], ["JC", "Basic", "partial", "Ulster County"]]],
  "zip_index": {"22201": 0},
  "zip_state": {"22201": "VA"},
  "years": [2024, 2025, 2026, 2027],
  "meta": {"source_files": {}, "overrides_applied": [], "missing_value_rules": {}}
}
```

`null` means "no value": the plan wasn't offered that year, or OPM published no out-of-pocket maximum. The `data.json` in this repository is a demo extract. `meta.demo` lists its ZIP codes.

## Web app (`fehb-compare/`)

A single-page app in one JavaScript file (`app.js`, about 1,600 lines) with no dependencies:

- **Search:** `doSearch` looks the ZIP up in `zip_index`, then shows the plan set for the chosen enrollment type. A ZIP in the URL hash (`#22201`) opens results directly.
- **Table:** `applyFilters` → `sortPlans` → `renderTableHead` / `renderTableBody`. Columns adapt to the screen width and the benefits toggle. The default sort is effective annual cost, ascending.
- **Calculations:** year-over-year change, the summary statistics (average, median, number of increases and decreases) and `getEffectiveAnnualCost` (biweekly premium × 26 − HSA/HRA) all run in the browser.
- **Details and comparison:** `buildDetailPanel` shows the calculation step by step, eligibility notes and the verified brochure link. `buildCompareTable` compares up to three plans and highlights the lowest values.
- **Accessibility:** buttons carry `aria-pressed` and `aria-expanded`, rows and sorting work from the keyboard, the comparison dialog traps focus and returns it on close (`trapCompareFocus`), and text meets 4.5:1 contrast.

## Deployment

The production repository's main branch is connected to Netlify. Every update to that branch publishes the `fehb-compare/` folder exactly as committed. The Netlify build command validates the committed data against pinned inputs; it does not regenerate the dataset. Raw data, audit evidence and tools stay outside `fehb-compare/` and are never served.

This public repository is a curated snapshot. It isn't connected to Netlify and has no active deployment. The 27-ZIP demonstration runs locally (see the [Repository guide](REPOSITORY_GUIDE.md#running-it)). A **GitHub Pages configuration** for it is included for possible future use but is not enabled:

- `.github/workflows/pages.yml` runs only when started by hand (Actions → *Deploy demo to GitHub Pages* → *Run workflow*).
- It first runs `demo/check_demo.py`, then `demo/build_pages.py`. The separate `validate-demo.yml` workflow checks pull requests and pushes without deploying.
- `build_pages.py` refuses to build unless `data.json` is the documented demo extract. It publishes exactly six files: the app's `index.html`, `style.css`, `app.js` and `data.json`, plus `demo.css` and `demo.js`.
- In the published copy of `index.html` it marks the page title as a demo, adds a notice with the demo's coverage, sample ZIP buttons and links to the full site and this repository, and sets the full site as the canonical page. The app's JavaScript and CSS are not modified.
- All paths are relative (`./app.js`, `./data.json`), so the site works under the `/fehb-finder/` sub-path.
