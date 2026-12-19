# Development process: human-directed, AI-assisted

FEHB Finder was built by one person working with AI coding tools. This page describes who did what, so the project can be judged accurately.

## Roles

**Project owner**
- Identified the problem: FEHB enrollees comparing plans and premium trends across separate OPM files
- Defined the requirements: ZIP-based search, multi-year premiums, benefits, effective cost, comparison, mobile support
- Directed development and decided priorities at each stage
- Questioned the data's accuracy, which led to a systematic audit against official sources
- Required independent validation: a separate parser, OPM's own tool, the brochures, and checks in a real browser
- Reviewed usability and prioritized improvements, including the responsive-design and accessibility fixes
- Approved deployments to the live site

**AI assistance** (including Anthropic's Claude Code and OpenAI tools)
- Did much of the coding: the data pipeline, validator, web app changes, audit scripts and tests
- Researched the official sources and analyzed discrepancies
- Ran the tests and browser checks
- Drafted documentation, including this repository's

## Timeline

| When | Milestone |
|---|---|
| Feb 2026 | First version: static site and a script that built `data.json` from OPM spreadsheets |
| Oct 2026 | 2027 plan-year data published for Open Season |
| Dec 2026 | Accuracy audit against official sources. Reproducible, checksummed pipeline. Cited corrections. Eligibility and partial-ZIP labels. |
| Dec 2026 | Release review, frontend usability review and a full responsive and accessibility review |
| Dec 2026 | Continuous deployment from GitHub to Netlify |
| Dec 19, 2026 | Multi-county availability fix, stronger source and override validation, non-deploying public-demo checks |

## Working practices that made AI assistance trustworthy

- **Don't let the code grade itself.** Expected values come from a separately written parser and from OPM's own published tool, not from the pipeline being tested.
- **Cite or don't change.** A value can differ from OPM's spreadsheet only with a quoted official source, and the build re-checks that the source still says what the correction assumes.
- **Test what the user sees.** The browser audit reads the numbers on the rendered page, not just the data file.
- **Preserve evidence.** The production data before the audit was kept byte-for-byte, so every correction can be traced from the old value to the new one.
- **Reviewed changes.** Since December 2026, changes are made on a branch and merged to the production branch only after review.
- **Say what isn't known.** Limitations, conflicts between official sources and unverifiable inputs are documented rather than hidden.

## What this repository is

A curated public snapshot of the project. Development continues in a private production repository, which also holds the raw input files and the complete audit evidence. This snapshot is refreshed by hand after significant releases, using an explicit list of files. See the [Repository guide](REPOSITORY_GUIDE.md) for how it differs from production.
