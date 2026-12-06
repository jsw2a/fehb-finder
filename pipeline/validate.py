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

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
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
    if years != sorted(years) or len(years) < 2:
        errs.append(f'years must be sorted with at least 2 entries: {years}')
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
            if len(e) not in (2, 4) or (len(e) == 4 and e[2] != 'partial'):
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
        if not (0 <= i < n_sets):
            errs.append(f'ZIP {z}: plan set {i} out of range')
        st = data['zip_state'].get(z)
        if st not in STATES:
            errs.append(f'ZIP {z}: bad or missing state {st!r}')
    if set(data['zip_state']) - set(data['zip_index']):
        errs.append('zip_state has ZIPs that are not searchable')

    # provenance
    meta = data['meta']
    man = json.load(open(os.path.join(ROOT, 'pipeline', 'sources.json')))
    want = {(s['year'], s['kind']): s['sha256'] for s in man['opm_fehb_puf']}
    sf = meta.get('source_files', {})
    sf = sf.get('years', sf)  # the Oct 2026 production file nests years one level down
    for y, kinds in sf.items():
        for k, s in kinds.items():
            k = {'geography': 'service_area'}.get(k, k)  # older key name
            if want.get((int(y), k)) != s.get('sha256'):
                errs.append(f'meta.source_files {y} {k}: checksum does not match pipeline/sources.json')
    for y in years:
        for k in ('rates', 'plan_key', 'benefits'):
            if k not in sf.get(str(y), {}):
                errs.append(f'meta.source_files lacks {y} {k}')

    if reference:
        errs += compare_reference(data, reference)
    return errs


def compare_reference(data, ref):
    """Compare with the independent audit parser. Overrides are the only allowed difference."""
    errs = []
    allowed = {(o['enrollment_code'], o['field']) for o in data['meta'].get('overrides_applied', [])
               if o['type'] == 'benefit'}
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
                if (ec, f'{f}_{y}') in allowed:
                    continue
                if (mine_v is None) != (ref_v is None) or (mine_v is not None and abs(mine_v - ref_v) > 0.005):
                    errs.append(f'{ec} {y} {f}: {mine_v} vs reference {ref_v}')
    return errs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('data', nargs='?', default=os.path.join(ROOT, 'fehb-compare', 'data.json'))
    ap.add_argument('--reference')
    a = ap.parse_args()
    data = json.load(open(a.data))
    ref = json.load(open(a.reference)) if a.reference else None
    errs = validate(data, ref)
    for e in errs:
        print('ERROR:', e)
    if errs:
        print(f'{len(errs)} problem(s) found in {a.data}')
        sys.exit(1)
    print(f'OK: {a.data} passed all checks ({len(data["plans"])} plan records, {len(data["zip_index"])} ZIPs)'
          + (' and matches the independent reference' if ref else ''))


if __name__ == '__main__':
    main()
