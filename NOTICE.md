# Notice: data, third-party material and license scope

## What the MIT License covers

The [MIT License](LICENSE) applies only to material the project author has the right to license: the original source code and documentation written for FEHB Finder. That means the HTML, CSS and JavaScript in `fehb-compare/`, the code in `pipeline/` and `demo/` (including the GitHub Pages build, its CSS and JavaScript, and `.github/workflows/`), the scripts in `audit/tools/`, and the text and screenshots in `docs/` and this repository's Markdown files.

Some of the code was written with AI assistance under the author's direction and review (see [docs/DEVELOPMENT_PROCESS.md](docs/DEVELOPMENT_PROCESS.md)).

## What it does not cover

| Material | Where | Source and status |
|---|---|---|
| FEHB premiums, benefits, plan names, enrollment codes and service areas | `fehb-compare/data.json`, `audit/reference_puf.json`, `pipeline/inputs/`, `pipeline/sources.json` | Derived from the U.S. Office of Personnel Management's [FEHB Public Use Files](https://www.opm.gov/healthcare-insurance/healthcare/transparency-in-healthcare/public-use-files/) and OPM's 2027 plan information pages. These are U.S. federal government works, generally not subject to copyright in the United States (17 U.S.C. § 105). They are provided here as published facts, with no additional restrictions from this project. |
| ZIP-code-to-county relationships behind the demo geography | `fehb-compare/data.json` (27 demo ZIP codes) | Derived from the U.S. Census Bureau's [2020 ZCTA to County Relationship File](https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta520_county20_natl.txt), a public-domain federal work, combined with OPM's service-area file. |
| Short excerpts from FEHB plan brochures | `pipeline/overrides.json`, `audit/evidence_value_corrections.md`, and brochure links in `data.json` | Brochures are published by OPM and written by the participating health plans. Brief quotations are included only to cite the source of a factual correction, each with a link to the official PDF. No brochure files are included. |
| Health plan, carrier and agency names | throughout | Used only to identify plans. No affiliation or endorsement is implied. |
| Web fonts (DM Sans, IBM Plex Sans) | loaded at runtime by `fehb-compare/index.html` | Served by Google Fonts under the SIL Open Font License. Not stored in this repository. |
| Python and Node.js libraries (pandas, openpyxl, pytest, Playwright) | installed separately | Each under its own license. Not stored in this repository. |

## Inputs not included

The production data pipeline also uses:

- **OPM's original spreadsheets.** Not stored here, to keep the repository small. Each file's official URL and SHA-256 checksum are listed in `pipeline/sources.json`, so they can be downloaded and verified.
- **The Census relationship file.** Not stored here. The URL and checksum are in `pipeline/sources.json`.
- **An older ZIP-to-county crosswalk** used for PO-box and other ZIP codes the Census file doesn't cover. Its original source and redistribution terms couldn't be documented, so neither the file nor any mapping that depends on it is included in this repository. Every demo ZIP code was checked to give identical results without it.

The public builder deliberately uses only official OPM and Census sources and produces the fixed 27-ZIP demo after the documented public files are downloaded and checksum-verified. The full production dataset cannot be rebuilt from this repository. The private crosswalk, related production-only exceptions and raw audit snapshots are not included.

## Disclaimer

FEHB Finder is an independent, unofficial project. It is not affiliated with or endorsed by OPM, the U.S. Census Bureau or any health plan. Information is provided "as is" for comparison only and is not insurance, financial or legal advice. Each plan's official brochure governs benefits and coverage.
