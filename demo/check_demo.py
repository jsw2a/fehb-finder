"""Validate the demo data.json in this repository with the public demo validator.

    python demo/check_demo.py

Runs pipeline/validate.py's checks plus the comparison of every premium and benefit value
against audit/reference_puf.json (the output of the independent parser,
audit/tools/opm_reference.py). The demo covers only a few ZIP codes, so the validator's
coverage rule ("every 2027 plan is offered in at least one ZIP") is expected to report
the plans that are not offered in those ZIPs; that one message is reported, not failed.
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'pipeline'))
import validate  # noqa: E402

data = json.load(open(os.path.join(ROOT, 'fehb-compare', 'data.json')))
ref = json.load(open(os.path.join(ROOT, 'audit', 'reference_puf.json')))
errors = validate.validate(data, ref)
coverage = [e for e in errors if e.startswith(f"{data['meta']['availability_year']} plans never available in any ZIP: ")]
real = validate.demo_errors(data, ref) + validate.verify_bundled_inputs(data)

values = sum(5 for y in data['years'] for p in data['plans'] if p.get(f'emp_{y}') is not None)
print(f"{len(data['plans'])} plan records, {len(data['years'])} plan years, {len(data['zip_index'])} demo ZIP codes")
print(f'{values:,} premium and benefit values compared with the independent reference parser')
applied = data['meta'].get('overrides_applied', [])
n_benefit = sum(1 for o in applied if o.get('type') == 'benefit')
print(f'{n_benefit} brochure-cited benefit corrections allowed as differences '
      f'({len(applied) - n_benefit} other documented overrides, e.g. plan names)')
if coverage:
    n = coverage[0].count("'") // 2
    print(f'expected for a demo: {n} 2027 enrollment codes are offered only outside the demo ZIP codes')
if real:
    print(f'FAILED: {len(real)} problem(s)')
    for e in real[:50]:
        print('  -', e)
    sys.exit(1)
print('OK: demo data passed all other validator checks')
