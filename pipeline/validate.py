"""Validate a FEHB Finder data.json before it is published.

Usage (from the repository root):
    python pipeline/validate.py [path/to/data.json] [--reference audit/reference_puf.json]

Exits with status 1 and lists every problem found. With --reference, also compares
every premium and benefit value with the independent audit parser's output
(audit/tools/opm_reference.py), allowing only the documented overrides.
"""
import argparse
import json
import os
import re
import sys

from provenance import DEMO_ZIPS, OPM_KINDS, catalog, metadata, sha256, verify_files

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PIPE = os.path.join(ROOT, 'pipeline')
ENROLL = {'Self', 'Self Plus One', 'Self & Family'}
PLAN_TYPES = {'Traditional', 'HDHP', 'CDHP'}
STRUCTURES = {'PPO', 'HMO', 'HMO/POS', 'EPO', 'FFS', 'POS'}
STATES = {'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS',
          'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC',
          'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
          'AS', 'GU', 'MP', 'PW', 'PR', 'VI', 'FM', 'MH', 'AE', 'AA', 'AP'}


def validate(data, reference=None):
    errs = []
    years = data.get('years') or []
    if years != sorted(set(years)) or len(years) < 2:
        return [f'years must be sorted with at least 2 entries: {years}']
    target = data['meta'].get('availability_year')
    if target != max(years):
        errs.append(f'meta.availability_year {target} != latest year {max(years)}')

    plans = data['plans']
    by_code = {}
    for p in plans:
        ec = p['enrollment_code']
        if ec in by_code:
            errs.append(f'duplicate enrollment code {ec}')
        by_code[ec] = p
        if not ec.startswith(p['plan_code']) or len(ec) != len(p['plan_code']) + 1:
            errs.append(f'{ec}: enrollment code does not extend plan code {p["plan_code"]}')
        if p['enrollment'] not in ENROLL:
            errs.append(f'{ec}: bad enrollment {p["enrollment"]!r}')
        if p['plan_type'] not in PLAN_TYPES:
            errs.append(f'{ec}: bad plan_type {p["plan_type"]!r}')
        if p['plan_structure'] not in STRUCTURES:
            errs.append(f'{ec}: bad plan_structure {p["plan_structure"]!r}')
        if not p['plan_name'] or not p['option']:
            errs.append(f'{ec}: empty plan name or option')
        has_any = False
        for y in years:
            emp, tot = p.get(f'emp_{y}'), p.get(f'total_{y}')
            if (emp is None) != (tot is None):
                errs.append(f'{ec} {y}: employee and total premium must both be present or both missing')
            if emp is None:
                for f in ('ded', 'oopm', 'hsa'):
                    if p.get(f'{f}_{y}') is not None:
                        errs.append(f'{ec} {y}: has {f} but no premium')
                continue
            has_any = True
            if not (0 < emp <= tot):
                errs.append(f'{ec} {y}: premiums out of range emp={emp} total={tot}')
            if round(emp, 2) != emp or round(tot, 2) != tot:
                errs.append(f'{ec} {y}: premium has more than 2 decimals')
            for f in ('ded', 'hsa'):
                v = p.get(f'{f}_{y}')
                if not isinstance(v, (int, float)) or v < 0:
                    errs.append(f'{ec} {y}: {f} must be a number >= 0, got {v!r}')
            o, d = p.get(f'oopm_{y}'), p.get(f'ded_{y}')
            if o is not None and (o <= 0 or (isinstance(d, (int, float)) and o < d)):
                errs.append(f'{ec} {y}: out-of-pocket max {o} must be > 0 and >= deductible {d}')
            if p['plan_type'] == 'Traditional' and p.get(f'hsa_{y}'):
                pass  # some traditional plans fund an HRA; allowed
        if not has_any:
            errs.append(f'{ec}: no premium in any year')
        # brochure rules (only plans offered in the target year are ever displayed)
        if p.get(f'emp_{target}') is None:
            if p.get('brochure_year') == target:
                errs.append(f'{ec}: not offered in {target} but claims a {target} brochure')
        elif p.get('brochure_url'):
            if p.get('brochure_status') != 'verified' or p.get('brochure_year') != target:
                errs.append(f'{ec}: brochure link shown without a verified {target} brochure')
            if not re.match(rf'^https://www\.opm\.gov/.*/{target}/brochures/[0-9]{{2}}-[0-9]{{3}}\.pdf$', p['brochure_url']):
                errs.append(f'{ec}: unexpected brochure URL {p["brochure_url"]}')
            if not p['brochure_url'].endswith(p['brochure'] + '.pdf'):
                errs.append(f'{ec}: brochure URL does not match brochure number {p["brochure"]}')
        elif p.get(f'emp_{target}') is not None:
            errs.append(f'{ec}: {target} plan without a verified brochure link')

    # one record per enrollment type for each displayed (plan_code, option)
    pair_records = {}
    for p in plans:
        pair_records.setdefault((p['plan_code'], p['option']), []).append(p)
    shown_codes = set()
    for i, s in enumerate(data['plan_sets']):
        seen = set()
        for e in s:
            if len(e) not in (2, 4) or (len(e) == 4 and (e[2] != 'partial' or not isinstance(e[3], str) or not e[3].strip())):
                errs.append(f'plan_set {i}: malformed entry {e}')
                continue
            key = (e[0], e[1])
            if key in seen:
                errs.append(f'plan_set {i}: {key} listed twice')
            seen.add(key)
            recs = pair_records.get(key, [])
            cur = [r for r in recs if r.get(f'emp_{target}') is not None]
            if len(recs) != len(cur):
                errs.append(f'plan_set {i}: {key} would also show records with no {target} premium')
            if sorted(r['enrollment'] for r in cur) != sorted(ENROLL):
                errs.append(f'plan_set {i}: {key} does not have exactly one record per enrollment type')
            shown_codes |= {r['enrollment_code'] for r in cur}
    target_codes = {ec for ec, p in by_code.items() if p.get(f'emp_{target}') is not None}
    if target_codes - shown_codes:
        errs.append(f'{target} plans never available in any ZIP: {sorted(target_codes - shown_codes)}')

    # ZIPs
    n_sets = len(data['plan_sets'])
    for z, i in data['zip_index'].items():
        if not re.fullmatch(r'\d{5}', z):
            errs.append(f'bad ZIP {z!r}')
        if type(i) is not int or not (0 <= i < n_sets):
            errs.append(f'ZIP {z}: plan set {i} out of range')
        st = data['zip_state'].get(z)
        if st not in STATES:
            errs.append(f'ZIP {z}: bad or missing state {st!r}')
    if set(data['zip_state']) - set(data['zip_index']):
        errs.append('zip_state has ZIPs that are not searchable')

    # The only expected coverage gap is outside this fixed, curated demo.
    demo = data['meta'].get('demo', {})
    if demo.get('zips') != list(DEMO_ZIPS) or set(data['zip_index']) != set(DEMO_ZIPS):
        errs.append('expected exactly the documented 27 demo ZIP codes')
    if set(data['zip_state']) != set(DEMO_ZIPS):
        errs.append('demo ZIP state coverage does not match the documented ZIPs')
    if set(data['zip_index'].values()) != set(range(n_sets)):
        errs.append('demo contains unused plan sets')

    # Provenance is checked against the repository manifest, not self-reported metadata.
    meta = data['meta']
    man = json.load(open(os.path.join(PIPE, 'sources.json')))
    files, problems = catalog(man, years, target)
    errs += problems
    want = {(s['year'], s['kind']): s for s in man['opm_fehb_puf']}
    sf = meta.get('source_files', {})
    sf = sf.get('years', sf)  # the archived October 2026 data nests years one level down
    for y in years:
        for k in OPM_KINDS:
            s = want.get((y, k))
            expected = {kk: s[kk] for kk in ('path', 'url', 'date_in_filename', 'accessed', 'sha256')} if s else None
            if sf.get(str(y), {}).get(k) != expected or expected is None:
                errs.append(f'meta.source_files {y} {k}: missing or does not match pipeline/sources.json')
    if meta.get('geography_sources') != metadata(files['geo']):
        errs.append('meta.geography_sources does not match pipeline/sources.json')
    if meta.get('pipeline_inputs') != metadata(files['inputs']):
        errs.append('meta.pipeline_inputs does not match pipeline/sources.json')

    approved, problems = approved_benefits(years)
    errs += problems
    expected_metadata = {k: {'type': 'benefit', 'enrollment_code': k[0], 'field': k[1],
                             'from': o['puf_value'], 'to': o['value'], 'source': o['source']}
                         for k, o in approved.items()}
    recorded = {}
    for o in meta.get('overrides_applied', []):
        if o.get('type') != 'benefit':
            continue
        key = (o.get('enrollment_code'), o.get('field'))
        if key in recorded:
            errs.append(f'duplicate recorded benefit override {key}')
        recorded[key] = o
    for k in expected_metadata.keys() | recorded.keys():
        if recorded.get(k) != expected_metadata.get(k):
            errs.append(f'benefit override metadata {k} differs from approved overrides.json')
    for (ec, field), o in approved.items():
        p = by_code.get(ec)
        if p is None or p.get(field) != o['value']:
            errs.append(f'{ec} {field}: expected approved override value {o["value"]}')
    if reference is not None:
        errs += compare_reference(data, reference, approved)
    return errs


def demo_errors(data, reference=None):
    """Only the lack of nationwide coverage is expected for this fixed demo."""
    target = data['meta']['availability_year']
    return [e for e in validate(data, reference)
            if not e.startswith(f'{target} plans never available in any ZIP: ')]


def verify_bundled_inputs(data):
    manifest = json.load(open(os.path.join(PIPE, 'sources.json')))
    groups, errors = catalog(manifest, data['years'], data['meta']['availability_year'])
    return errors + verify_files(ROOT, PIPE, {'inputs': groups['inputs']})


def approved_benefits(years):
    """The checked-in override specification, never data.json metadata, authorizes exceptions."""
    overrides = json.load(open(os.path.join(PIPE, 'overrides.json')))
    approved, errs = {}, []
    for o in overrides['benefits']:
        if o['year'] not in years:
            continue
        if o['field'] not in ('ded', 'oopm', 'hsa') or not o.get('source') or not o.get('quote'):
            errs.append(f'invalid approved benefit override: {o}')
            continue
        for ec in o['codes']:
            key = (ec, f"{o['field']}_{o['year']}")
            if key in approved:
                errs.append(f'duplicate approved benefit override {key}')
            approved[key] = o
    return approved, errs


def compare_reference(data, ref, approved=None):
    """Compare every value, including both sides of each authorized override."""
    errs = []
    if approved is None:
        approved, errs = approved_benefits(data['years'])
    by_code = {p['enrollment_code']: p for p in data['plans']}
    for y in data['years']:
        r_y = ref.get(str(y), {})
        codes = {ec for ec, r in r_y.items() if r.get('in_rates')}
        mine = {ec for ec, p in by_code.items() if p.get(f'emp_{y}') is not None}
        if codes != mine:
            errs.append(f'{y}: plan list differs from reference: missing {sorted(codes - mine)}, '
                        f'extra {sorted(mine - codes)}')
        for ec in codes & mine:
            p, r = by_code[ec], r_y[ec]
            for f in ('emp', 'total'):
                if abs(p[f'{f}_{y}'] - r[f]) > 0.005:
                    errs.append(f'{ec} {y} {f}: {p[f"{f}_{y}"]} vs reference {r[f]}')
            for f in ('ded', 'oopm', 'hsa'):
                mine_v, ref_v = p[f'{f}_{y}'], r.get(f)
                if ref_v is None and f in ('ded', 'hsa'):
                    ref_v = 0.0  # documented rule: blank deductible / HSA means $0
                o = approved.get((ec, f'{f}_{y}'))
                if o is not None:
                    if ref_v != o['puf_value']:
                        errs.append(f'{ec} {y} {f}: approved override expects PUF {o["puf_value"]}, reference is {ref_v}')
                    ref_v = o['value']
                if (mine_v is None) != (ref_v is None) or (mine_v is not None and abs(mine_v - ref_v) > 0.005):
                    errs.append(f'{ec} {y} {f}: {mine_v} vs reference {ref_v}')
    return errs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('data', nargs='?', default=os.path.join(ROOT, 'fehb-compare', 'data.json'))
    ap.add_argument('--reference')
    ap.add_argument('--verify-sources', action='store_true',
                    help='verify every committed input and require the pinned independent reference')
    a = ap.parse_args()
    data = json.load(open(a.data))
    ref = json.load(open(a.reference)) if a.reference else None
    errs = demo_errors(data, ref) + verify_bundled_inputs(data)
    if a.verify_sources:
        manifest = json.load(open(os.path.join(PIPE, 'sources.json')))
        files, errors = catalog(manifest, data['years'], data['meta']['availability_year'])
        errs += errors + verify_files(ROOT, PIPE, files)
        reference_entry = files['inputs'].get('reference')
        if not a.reference or not reference_entry or sha256(a.reference) != reference_entry['sha256']:
            errs.append('--verify-sources requires the pinned independent reference file')
    for e in errs:
        print('ERROR:', e)
    if errs:
        print(f'{len(errs)} problem(s) found in {a.data}')
        sys.exit(1)
    print(f'OK: {a.data} passed all checks ({len(data["plans"])} plan records, {len(data["zip_index"])} ZIPs)'
          + (' and matches the independent reference' if ref else ''))


if __name__ == '__main__':
    main()
