# audit/

Independent checks used to validate FEHB Finder's data and website. The complete December 2026 audit report and its raw evidence (OPM tool snapshots, before-and-after screenshots, archived production files) are kept in the private production repository. The results are summarized in [docs/DATA_AND_VALIDATION.md](../docs/DATA_AND_VALIDATION.md).

| File | Purpose | Runs here? |
|---|---|---|
| `FOLLOWUP_2026-12-19.md` | Public summary of the December 19 geography and validation follow-up | Documentation |
| `reference_puf.json` | Output of `tools/opm_reference.py`: every premium and benefit value for 2024–2027, parsed straight from OPM's spreadsheets | Data file, used by the validator and the browser audit |
| `evidence_value_corrections.md` | The 39 corrected 2027 values, each with its old value, new value and official source | Documentation |
| `tools/opm_reference.py` | Independent parser of the OPM spreadsheets, written separately from `pipeline/` | Needs the OPM files listed in `pipeline/sources.json` |
| `tools/browser_audit.js` | Drives the site in Chromium and recomputes every rendered number from `reference_puf.json` | **Yes**, against the demo (see the [Repository guide](../docs/REPOSITORY_GUIDE.md#running-it)) |
| `tools/ui_final_check.js`, `tools/ui_layout_check.js` | Layout, keyboard, focus and contrast checks at several screen sizes | **Yes**, against the demo: `node audit/tools/ui_final_check.js http://localhost:8000/ audit-output` |
| `tools/opm_tool_fetch.py`, `tools/opm_tool_extract.py`, `tools/compare_tool.py` | Query OPM's Plan Comparison Tool for a list of ZIP codes (politely, one request per second) and compare the results with `data.json` | Needs network access to opm.gov |
| `tools/opm_state_pages.py` | Reads OPM's 2027 state plan pages (option labels, restricted plans, brochure links) | Needs network access to opm.gov |
| `tools/verify_brochures.py`, `tools/brochure_summary_check.py`, `tools/brochure_link_check.py` | Verify brochure PDFs by content, cross-check benefit amounts, and check the links the site shows | Need the brochure PDFs or network access |
