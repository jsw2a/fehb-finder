# Data sources and validation

## Principles

1. **Official FEHB sources only.** OPM's Public Use Files, OPM's plan information pages and the official plan brochures. Postal Service (PSHB) and dental/vision (FEDVIP) files are never used.
2. **Pinned inputs.** Every file is listed in [`pipeline/sources.json`](../pipeline/sources.json) with its SHA-256 checksum and, for external files, official URL and access date. The build refuses to run if anything differs.
3. **No invented values.** Missing data is never replaced with estimates or prior-year values. A blank out-of-pocket maximum is shown as "—".
4. **Every correction is cited.** A correction goes in [`pipeline/overrides.json`](../pipeline/overrides.json) only with an official URL and a quote, and it is listed in `data.json` (`meta.overrides_applied`).
5. **Independent checks.** Values are compared with a separately written parser, with OPM's own comparison tool and with the brochures, not only with the pipeline's own output.

## Sources

| Source | Used for | Years |
|---|---|---|
| OPM FEHB Public Use Files: rates, plan key, plan benefits, service area / ZIP codes, payroll rates (20 files) | Premiums, plan type and structure, deductible, out-of-pocket maximum, HSA/HRA, where plans are offered | 2024–2027 |
| OPM 2027 state plan information pages (56 states and territories) | Option labels, plans "open only to specific groups", brochure links | 2027 |
| Official 2027 plan brochures (53 PDFs) | Verifying links, eligibility notes, and correcting values where OPM's spreadsheet conflicts with the brochure | 2027 |
| U.S. Census Bureau 2020 ZCTA–county relationship file | Which county or counties each ZIP code falls in | 2020 |
| Older ZIP-to-county crosswalk, origin undocumented | **Production only.** Fallback where official sources cannot place a ZIP; 8,404 county fallbacks and 21 state-only cases identified December 19 (see [Architecture](ARCHITECTURE.md#geography-production-and-demo)) | Not in this repository |

OPM revised its 2027 plan benefits file on December 2, 2026. The pipeline uses that revision.

## Validation layers (December 6 historical audit)

| Layer | Checks | Result (Dec 2026, production) |
|---|---|---|
| Build safeguards (`build_data.py`) | Checksums of every input. Overrides refuse to apply if the OPM value they correct has changed. Unknown county codes stop the build. | Enforced on every build |
| Validator (`validate.py`) | Structure, enrollment types, missing-value rules, verified brochure links, ZIP and state formats, source checksums, and every premium and benefit value against the independent parser | Passes; it also flags the known errors in the October 2026 data |
| Pipeline tests (`pipeline/tests/`) | 22 test cases, including a full rebuild that must equal the published `data.json` and a comparison with saved OPM comparison-tool results | 22 passed |
| OPM Plan Comparison Tool | 274 ZIP codes queried for all three enrollment types (247 usable) | Every 2027 enrollment code appears; remaining differences explained below |
| Brochure verification | Cover year, RI number, carrier name and every enrollment code checked inside each PDF; benefit amounts cross-checked option by option, with leads reviewed by hand | 53 of 53 verified (3 needed a manual carrier-name check) |
| Browser calculation audit (`browser_audit.js`) | 27 ZIP codes × 3 enrollment types × 2 premium views. Every rendered premium, change, benefit, effective cost, statistic, sort order, filter, detail panel and comparison is recomputed from the independent reference. | 37,565 checks, 0 failures, no console errors |
| Layout and accessibility (`ui_final_check.js`) | 9 screen sizes, keyboard access, focus handling, contrast, comparison layout | 449 checks, 0 failures |

## Three kinds of evidence

| Kind | What it is | Where |
|---|---|---|
| **Test cases** | 22 pytest functions with known expected results: parsing and missing-value rules, a full rebuild that must equal the published `data.json`, known corrections, military ZIP codes, a check against saved OPM tool results, and safety tests proving the build stops when a source file changes | [`pipeline/tests/`](../pipeline/tests/) |
| **Validation assertions** | Rules every `data.json` must pass before publishing, plus a value-by-value comparison with an independently written parser of the OPM files | [`pipeline/validate.py`](../pipeline/validate.py), [`audit/tools/opm_reference.py`](../audit/tools/opm_reference.py) |
| **Browser assertions** | Playwright scripts drive the real site in Chromium, read every rendered number and recompute it from the independent reference, not from the app's own data. Layout, keyboard and contrast checks run at 9 screen sizes. | [`audit/tools/browser_audit.js`](../audit/tools/browser_audit.js), [`audit/tools/ui_final_check.js`](../audit/tools/ui_final_check.js) |

The browser figures (37,565 and 449) count individual assertions, not separate test cases. Results for the public demo, where some test cases are skipped because their inputs aren't included, are in the [Repository guide](REPOSITORY_GUIDE.md#checks-and-results-in-this-repository).

## What the December 6 audit found and fixed

| Area | Finding | Resolution |
|---|---|---|
| 2024–2027 premiums | All 3,312 premium values matched OPM exactly | Verified |
| 2027 benefits | 39 of 1,062 deductible, out-of-pocket and HSA/HRA values were wrong, across 6 carriers. 30 of them equaled the plan's 2026 value. Six wrong HSA/HRA amounts inflated the effective annual cost by $467 to $1,500 a year. | Rebuilt from the current OPM file. Full list in [`audit/evidence_value_corrections.md`](../audit/evidence_value_corrections.md). |
| OPM spreadsheet vs brochure | 13 values conflict (OPM's comparison tool shows the spreadsheet values too): Baylor Scott & White Standard out-of-pocket maximum (6), Medical Mutual of Ohio Basic Self (1), TakeCare HDHP HSA listed monthly instead of annually (6, 2026–2027) | Brochure value used, quoted in `overrides.json` |
| Plan names | UPMC plans listed under product labels without the carrier name | Carrier name from OPM's plan key and brochure |
| Eligibility | The Foreign Service and Panama Canal Area plans (6 enrollment codes) weren't flagged as restricted, and 9 membership notes were missing (for example APWU's $35 associate membership) | *Restricted* badge and notes quoted from the brochures |
| Military ZIP codes | 325 APO/FPO ZIP codes showed local NYC, San Francisco or Miami HMOs | Nationwide plans only (OPM's tool returns no local plans for these) |
| Missing plans | 137 Miami-Dade ZIP codes were missing 4 Aetna options | Fixed by the new ZIP-to-county method |
| Unsearchable ZIP codes | 1,565 real ZIP codes, including 68 in Puerto Rico | Added from the Census file |
| Brochure links | No 2027 brochure links were shown | All 354 codes link to their verified 2027 brochure |
| Browser calculations | No calculation errors found in the app | Verified by 37,565 assertions |
| Interface | A stale "3 plans selected" bar after changing filters | One-line fix |

## Responsive design and accessibility review

A December 2026 review covered 9 screen sizes from 1920 px to 320 px, including short screens, a landscape phone and 200 % zoom. It fixed seven issues: unequal comparison columns, a comparison window taller than short screens, plan details cut off on phones, sorting and plan details unreachable by keyboard, text below 4.5:1 contrast, hidden panels holding keyboard focus, and table styles leaking into nested tables. The final check runs 449 assertions with 0 failures.

## Known differences between official sources

- **Brochure vs spreadsheet:** the 13 values above. If OPM corrects its file, the build stops so the override can be removed.
- **Service-area spreadsheet vs comparison tool:** in 4 ZIP codes (92331, 93558, 93619, 98605), OPM's spreadsheet lists plans that OPM's tool omits. The site follows the spreadsheet.
- **ZIP codes OPM's tool can't place:** for some ZIP codes the tool returns nothing, or only nationwide plans. These can't be used to check local availability.

## December 19 follow-up

- Availability now requires every plausible official county to be served before a county/state plan appears unqualified. For 855 ZIPs, 2,844 options previously shown unqualified now carry a partial-coverage warning; 41 unsupported partial options were removed across 14 ZIPs.
- All 486 records and 43,055 ZIP codes remain unchanged in production (plan values and ZIP state labels preserved). 1,362 ZIP codes now have a partial option (previously 665).
- Source checks cover the bundled overrides, plan pages, brochure registry, and independent reference. The validator rejects altered override metadata and checks the PUF value as well as the approved replacement.
- Production CI and Netlify validation passed before the updated site was verified. The public demo uses only OPM and Census sources. See [the follow-up report](../audit/FOLLOWUP_2026-12-19.md).

## Limitations

- Geography was checked on a sample of 274 ZIP codes, not all 43,055.
- In 1,362 ZIP codes, some plans depend on the street address. They are marked *Part of ZIP*, not resolved.
- The live site retains a legacy fallback of undocumented origin when official sources cannot place a ZIP. It isn't included in this repository, and the demo doesn't depend on it. Replacing it with a documented public source is planned.
- Brochure cross-checks matched 243 enrollment codes to their exact option section. The other 111 were matched only loosely and rely on the spreadsheet and OPM's tool.
- Effective annual cost excludes deductibles, copays and coinsurance.
