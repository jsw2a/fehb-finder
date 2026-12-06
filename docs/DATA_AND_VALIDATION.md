# Data sources and validation

## Principles

1. **Official FEHB sources only.** OPM's Public Use Files, OPM's plan information pages and the official plan brochures. Postal Service (PSHB) and dental/vision (FEDVIP) files are never used.
2. **Pinned inputs.** Every file is listed in [`pipeline/sources.json`](../pipeline/sources.json) with its official URL, the date in its file name, the date it was downloaded, and its SHA-256 checksum. The build refuses to run if anything differs.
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

OPM revised its 2027 plan benefits file on December 2, 2026. The pipeline uses that revision.

## Validation layers

| Layer | Checks | Result (Dec 2026, production) |
|---|---|---|
| Build safeguards (`build_data.py`) | Checksums of every input. Overrides refuse to apply if the OPM value they correct has changed. Unknown county codes stop the build. | Enforced on every build |
| Validator (`validate.py`) | Structure, enrollment types, missing-value rules, verified brochure links, ZIP and state formats, source checksums, and every premium and benefit value against the independent parser | Passes; it also flags the known errors in the October 2026 data |
| Pipeline tests (`pipeline/tests/`) | 22 test cases, including a full rebuild that must equal the published `data.json` and a comparison with saved OPM comparison-tool results | 22 passed |
| OPM Plan Comparison Tool | 274 ZIP codes queried for all three enrollment types (247 usable) | Every 2027 enrollment code appears; remaining differences explained below |
| Brochure verification | Cover year, RI number, carrier name and every enrollment code checked inside each PDF; benefit amounts cross-checked option by option, with leads reviewed by hand | 53 of 53 verified (3 needed a manual carrier-name check) |
| Browser calculation audit (`browser_audit.js`) | 27 ZIP codes × 3 enrollment types × 2 premium views. Every rendered premium, change, benefit, effective cost, statistic, sort order, filter, detail panel and comparison is recomputed from the independent reference. | 37,565 checks, 0 failures, no console errors |
| Layout and accessibility (`ui_final_check.js`) | 9 screen sizes, keyboard access, focus handling, contrast, comparison layout | 449 checks, 0 failures |

*Test cases* are fixed pytest functions with known expected results. *Validation assertions* are rules the validator and browser scripts apply to every value they see. The browser figure counts assertions, not separate test cases.

## What the audit found and fixed

| Area | Finding | Resolution |
|---|---|---|
| 2024–2027 premiums | All 3,312 premium values matched OPM exactly | Verified |
| 2027 benefits | 39 of 1,062 deductible, out-of-pocket and HSA/HRA values were wrong, across 6 carriers. 30 of them equaled the plan's 2026 value. | Rebuilt from the current OPM file. Full list in [`audit/evidence_value_corrections.md`](../audit/evidence_value_corrections.md). |
| OPM spreadsheet vs brochure | 13 values conflict: Baylor Scott & White Standard out-of-pocket maximum (6), Medical Mutual of Ohio Basic Self (1), TakeCare HDHP HSA listed monthly instead of annually (6, 2026–2027) | Brochure value used, quoted in `overrides.json` |
| Plan names | UPMC plans listed under product labels without the carrier name | Carrier name from OPM's plan key and brochure |
| Eligibility | The Foreign Service and Panama Canal Area plans (6 enrollment codes) weren't flagged as restricted, and 9 membership notes were missing (for example APWU's $35 associate membership) | *Restricted* badge and notes quoted from the brochures |
| Military ZIP codes | 325 APO/FPO ZIP codes showed local NYC, San Francisco or Miami HMOs | Nationwide plans only (OPM's tool returns no local plans for these) |
| Missing plans | 137 Miami-Dade ZIP codes were missing 4 Aetna options | Fixed by the new ZIP-to-county method |
| Unsearchable ZIP codes | 1,565 real ZIP codes, including 68 in Puerto Rico | Added from the Census file |
| Brochure links | No 2027 brochure links were shown | All 354 codes link to their verified 2027 brochure |
| Interface | A stale "3 plans selected" bar after changing filters | One-line fix |

## Known differences between official sources

- **Brochure vs spreadsheet:** the 13 values above. If OPM corrects its file, the build stops so the override can be removed.
- **Service-area spreadsheet vs comparison tool:** in 4 ZIP codes (92331, 93558, 93619, 98605), OPM's spreadsheet lists plans that OPM's tool omits. The site follows the spreadsheet.
- **ZIP codes OPM's tool can't place:** for some ZIP codes the tool returns nothing, or only nationwide plans. These can't be used to check local availability.

## Limitations

- Geography was checked on a sample of 274 ZIP codes, not all 43,055.
- In 665 ZIP codes that span counties, some plans depend on the street address. They are marked *Part of ZIP*, not resolved.
- For about 8,900 PO-box and other non-residential ZIP codes the Census file doesn't cover, the live site uses an older crosswalk whose source couldn't be documented. It isn't included in this repository, and replacing it with a documented public source is planned.
- Brochure cross-checks matched 243 enrollment codes to their exact option section. The other 111 were matched only loosely and rely on the spreadsheet and OPM's tool.
- Effective annual cost excludes deductibles, copays and coinsurance.
